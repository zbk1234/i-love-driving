import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { SPECS, PAINTS, buildVehicle, brakeLightZ } from './vehicles.js';

const KINDS = ['sedan', 'suv', 'van', 'bus', 'truck', 'hatchback', 'wagon', 'coupe', 'pickup'];
const EPS = 1e-5;
const SIZES = { position: 3, normal: 3, uv: 2, aColor: 3, aEmis: 1, aData: 1 };

function digest(g) {
  const hash = createHash('sha256');
  for (const name of Object.keys(SIZES)) hash.update(Buffer.from(g.attributes[name].array.buffer));
  return hash.digest('hex');
}

function selected(g, predicate) {
  const { position: p, normal: n, aColor: c, aEmis: e, aData: d } = g.attributes;
  const points = [];
  for (let i = 0; i < p.count; i++) {
    const v = { x: p.getX(i), y: p.getY(i), z: p.getZ(i), nx: n.getX(i), ny: n.getY(i), nz: n.getZ(i),
      r: c.getX(i), g: c.getY(i), b: c.getZ(i), emission: e.getX(i), data: d.getX(i) };
    if (predicate(v)) points.push(new Vector3(v.x, v.y, v.z));
  }
  return points;
}

function bounds(points) {
  assert.ok(points.length > 0, 'expected geometry was not generated');
  return new Box3().setFromPoints(points);
}

function near(actual, expected, message, tolerance = EPS) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} versus ${expected}`);
}

function painted(v, paint) {
  return v.data === 0 && v.emission === 0 && Math.abs(v.r - paint[0]) < EPS
    && Math.abs(v.g - paint[1]) < EPS && Math.abs(v.b - paint[2]) < EPS;
}

function cast(g, origin, direction) {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const mesh = new Mesh(g, material);
  mesh.updateMatrixWorld();
  const hits = new Raycaster(origin, direction).intersectObject(mesh);
  material.dispose();
  return hits;
}

test('nine complete, dimensioned specs preserve the paint palette and legacy API', () => {
  assert.deepEqual(Object.keys(SPECS), KINDS);
  assert.equal(PAINTS.length, 12);
  assert.ok(PAINTS.every(paint => paint.length === 3 && paint.every(v => v >= 0 && v <= 1)));
  for (const s of Object.values(SPECS)) {
    assert.ok(s.len > 3.5 && s.len < 12 && s.wid > 1.6 && s.wid <= 2.5);
    assert.ok(s.axles.length >= 2 && s.axles.every(t => t > -1 && t < 1));
    assert.ok(s.st.every((r, i) => r.length === 5 && r.every(Number.isFinite) && (!i || r[0] > s.st[i - 1][0])));
  }
  const legacy = buildVehicle('sedan', PAINTS[0]);
  const explicit = buildVehicle('sedan', PAINTS[0], { variant: 0, detail: true });
  assert.equal(digest(legacy), digest(explicit));
  legacy.dispose();
  explicit.dispose();
  assert.throws(() => buildVehicle('unknown', PAINTS[0]), /Unknown vehicle kind/);
});

for (const kind of KINDS) {
  test(`${kind}: both LODs and all variants have finite attributes, unit normals and bounded dimensions`, () => {
    const s = SPECS[kind], paint = PAINTS[4];
    for (let variant = 0; variant < 3; variant++) {
      const high = buildVehicle(kind, paint, { variant });
      const low = buildVehicle(kind, paint, { variant, detail: false });
      for (const [g, detail] of [[high, true], [low, false]]) {
        assert.equal(g.index, null);
        assert.equal(g.groups.length, 0, 'one merged material/mesh');
        for (const [name, size] of Object.entries(SIZES)) {
          const a = g.attributes[name];
          assert.equal(a.itemSize, size, name);
          assert.equal(a.count, g.attributes.position.count, name);
          assert.ok(a.array.every(Number.isFinite), `${name} must be finite`);
        }
        const n = g.attributes.normal;
        for (let i = 0; i < n.count; i++) near(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), 1, 'unit normal');
        assert.ok(g.attributes.aData.array.every(v => Number.isInteger(v) && v >= 0 && v <= 4));
        assert.ok(g.attributes.aEmis.array.every(v => v >= 0 && v <= 2.5));
        g.computeBoundingBox();
        const box = g.boundingBox;
        near(box.min.y, 0, 'tires touch road');
        assert.ok(box.min.z >= -s.len / 2 - 0.07 && box.max.z <= s.len / 2 + 0.07);
        assert.ok(box.max.z - box.min.z >= s.len);
        near(box.min.x, -box.max.x, 'symmetric width');
        assert.ok(box.max.x <= s.wid / 2 + 0.35, 'only mirrors/trim extend beyond width');
        assert.ok(box.max.y >= s.top && box.max.y <= s.top + 0.5, 'plausible roof height');
        const triangles = g.attributes.position.count / 3;
        assert.ok(triangles < (detail ? 10000 : 3000), `${kind} triangle budget: ${triangles}`);
        assert.ok(selected(g, v => painted(v, paint)).length > 200, 'requested paint survives LOD');
        assert.ok(selected(g, v => v.data === 1).length > 100, 'windows survive LOD');
      }
      assert.ok(high.attributes.position.count > low.attributes.position.count * 1.5, 'materially cheaper low detail');
      near(high.boundingBox.max.y, low.boundingBox.max.y, 'LOD roof envelope', 0.04);
      near(high.boundingBox.max.x, low.boundingBox.max.x, 'LOD mirror envelope');
      near(high.boundingBox.max.z, low.boundingBox.max.z, 'LOD rear envelope', 0.025);
      high.dispose();
      low.dispose();
    }
  });

  test(`${kind}: variants are repeatable, distinct and do not consume model randomness`, () => {
    for (const detail of [true, false]) {
      const hashes = [];
      for (let variant = 0; variant < 3; variant++) {
        const first = buildVehicle(kind, PAINTS[1], { variant, detail });
        const again = buildVehicle(kind, PAINTS[1], { variant, detail });
        assert.equal(digest(first), digest(again));
        hashes.push(digest(first));
        first.dispose();
        again.dispose();
      }
      assert.equal(new Set(hashes).size, 3);
    }
    assert.doesNotMatch(readFileSync(new URL('./vehicles.js', import.meta.url), 'utf8'), /Math\.random\s*\(/);
  });

  test(`${kind}: head/tail lamp centers, outward normals and center brake lamp match the spec`, () => {
    const s = SPECS[kind];
    for (const detail of [true, false]) for (let variant = 0; variant < 3; variant++) {
      const g = buildVehicle(kind, PAINTS[0], { detail, variant });
      for (const side of [-1, 1]) {
        const front = bounds(selected(g, v => v.emission === 2.5 && v.z < -s.len / 2 && Math.sign(v.x) === side));
        near((front.min.x + front.max.x) / 2, side * s.head[0], 'head x');
        near((front.min.y + front.max.y) / 2, s.head[1], 'head y');
        assert.ok(front.max.z - front.min.z < EPS && front.max.x - front.min.x > 0.2);
        const rear = bounds(selected(g, v => v.emission === 1 && v.z > s.len / 2 && Math.sign(v.x) === side));
        near((rear.min.x + rear.max.x) / 2, side * (s.tail[0] + s.tail[1]) / 2, 'tail x');
        near((rear.min.y + rear.max.y) / 2, (s.tail[2] + s.tail[3]) / 2, 'tail y');
        assert.ok(rear.min.y >= s.tail[2] - EPS && rear.max.y <= s.tail[3] + EPS);
      }
      const center = bounds(selected(g, v => Math.abs(v.emission - 1.2) < EPS));
      near((center.min.x + center.max.x) / 2, 0, 'center brake x');
      near((center.min.y + center.max.y) / 2, s.top, 'center brake height');
      near(center.min.z, brakeLightZ(s, kind) + 0.003, 'shared brake lamp offset');
      assert.ok(center.min.z > 0 && center.max.z <= s.len / 2 + 0.04);
      if (kind === 'pickup') near(center.min.z, s.st.at(-1)[0] * s.len / 2 + 0.019, 'cab brake lamp');
      if (!['bus', 'truck', 'pickup', 'van'].includes(kind)) assert.ok(center.min.z < s.len / 2 - 0.03, 'brake lamp follows sloped rear glass');
      if (kind === 'van') near(center.min.z, s.len / 2 + 0.019, 'vertical van rear lamp');
      assert.equal(selected(g, v => v.emission === 2.5 && (v.nz > -0.99 || v.r < 0.99 || v.g < 0.9 || v.b < 0.8)).length, 0);
      assert.equal(selected(g, v => v.emission === 1 && (v.nz < 0.99 || v.r < 0.99 || v.g > 0.05 || v.b > 0.03)).length, 0);
      assert.equal(selected(g, v => v.emission > 0 && v.data !== 0).length, 0);
      for (const dir of [-1, 1]) assert.ok(selected(g, v => v.data === 2 && Math.abs(v.x) <= 0.22 + EPS
        && v.z * dir > s.len / 2).length > 0, 'front and rear reflective plates');
      g.dispose();
    }
  });

  test(`${kind}: real wheel openings leave tire/body separation at every axle`, () => {
    const s = SPECS[kind];
    for (const detail of [true, false]) {
      const g = buildVehicle(kind, PAINTS[5], { detail });
      for (const t of s.axles) {
        const z = t * s.len / 2;
        const wheel = selected(g, v => v.data === 3 && v.x > s.wid / 2 - 0.18
          && Math.abs(v.z - z) <= s.wheelR + EPS && v.y <= 2 * s.wheelR + EPS);
        const box = bounds(wheel);
        near(box.min.y, 0, 'wheel bottom');
        near(box.max.y, 2 * s.wheelR, 'wheel top');
        near(box.min.z, z - s.wheelR, 'wheel front');
        near(box.max.z, z + s.wheelR, 'wheel rear');
        const hits = cast(g, new Vector3(s.wid / 2 + 0.5, s.wheelR + 0.012, z + s.wheelR * 0.4), new Vector3(-1, 0, 0));
        assert.ok(hits.length > 0, 'wheel is a solid, attached tire');
        assert.ok(hits[0].point.x < s.wid / 2 - 0.025, 'no body or floating overlay disc across the opening');
      }
      g.dispose();
    }
  });
}

test('pickup has an open lowered cargo floor, bed walls and a separated full-height cab at both LODs', () => {
  const s = SPECS.pickup;
  for (const detail of [true, false]) for (let variant = 0; variant < 3; variant++) {
    const g = buildVehicle('pickup', PAINTS[3], { detail, variant });
    const hit = cast(g, new Vector3(0, 3, s.len * 0.3), new Vector3(0, -1, 0))[0];
    assert.ok(hit);
    assert.ok(hit.point.y >= s.bedFloor - EPS && hit.point.y < s.bedFloor + 0.03, 'no roof or tonneau over bed');
    const wall = cast(g, new Vector3(s.wid / 2 - 0.05, 3, s.len * 0.3), new Vector3(0, -1, 0))[0];
    near(wall.point.y, s.bedTop, 'bed wall is higher than floor');
    const cab = cast(g, new Vector3(0, 3, 0), new Vector3(0, -1, 0))[0];
    assert.ok(cab.point.y > 1.8, 'double cab distinct from open bed');
    assert.ok(s.bedStart > s.st.at(-1)[0], 'cab/bed physical separation');
    if (variant === 2) {
      const bar = cast(g, new Vector3(0, 3, s.bedStart * s.len / 2 + 0.12), new Vector3(0, -1, 0))[0];
      near(bar.point.y, 1.635, 'sport bar silhouette retained in low detail');
    }
    g.dispose();
  }
});

test('wagon/SUV rails are raised and supported; coupe, hatch and wagon have distinct roof profiles', () => {
  for (const kind of ['wagon', 'suv']) for (const detail of [true, false]) {
    const s = SPECS[kind], g = buildVehicle(kind, PAINTS[5], { detail });
    for (const side of [-1, 1]) {
      const rails = bounds(selected(g, v => v.data === 0 && v.r > 0.3 && v.g > 0.3 && v.b > 0.3
        && Math.sign(v.x) === side && Math.abs(v.x) > s.wid * 0.3 && Math.abs(v.x) < s.wid * 0.35
        && v.z > -s.len * 0.05 && v.z < s.len * 0.34 && v.y > s.top));
      assert.ok(rails.max.z - rails.min.z > s.len * 0.3);
      const supports = selected(g, v => v.data === 3 && Math.sign(v.x) === side && Math.abs(v.x) > s.wid * 0.3
        && Math.abs(v.x) < s.wid * 0.35 && v.y > s.top && Math.abs(v.z - s.len * 0.15) < 0.07);
      assert.ok(supports.length >= 36, 'rails are mounted, not floating');
    }
    g.dispose();
  }
  assert.ok(Math.max(...SPECS.coupe.st.map(r => r[4])) < Math.max(...SPECS.sedan.st.map(r => r[4])) - 0.1);
  assert.ok(SPECS.coupe.pillars[0] > SPECS.sedan.pillars[0]);
  assert.ok(SPECS.hatchback.len < SPECS.sedan.len - 0.5);
  assert.ok(SPECS.wagon.st.find(r => r[0] === 0.79)[4] > SPECS.sedan.st.find(r => r[0] === 0.74)[4] + 0.4);
});

test('cargo variant colors are deterministic across LOD and corrugated surfaces have useful UVs', () => {
  const colors = [];
  for (let variant = 0; variant < 3; variant++) {
    const high = buildVehicle('truck', PAINTS[0], { variant });
    const low = buildVehicle('truck', PAINTS[0], { variant, detail: false });
    const cargoColor = g => {
      const i = g.attributes.aData.array.indexOf(4);
      assert.ok(i >= 0);
      return Array.from(g.attributes.aColor.array.slice(i * 3, i * 3 + 3));
    };
    assert.deepEqual(cargoColor(high), cargoColor(low));
    colors.push(cargoColor(high).join(','));
    for (const g of [high, low]) {
      const uv = g.attributes.uv, data = g.attributes.aData;
      const us = new Set(), vs = new Set();
      for (let i = 0; i < data.count; i++) if (data.getX(i) === 4) {
        us.add(uv.getX(i)); vs.add(uv.getY(i));
      }
      assert.ok(us.has(0) && us.has(1) && vs.has(0) && vs.has(1), 'UVs vary in both rib/dirt directions');
      g.dispose();
    }
  }
  assert.equal(new Set(colors).size, 3);
});
