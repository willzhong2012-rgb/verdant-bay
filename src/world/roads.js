import * as THREE from 'three';

/**
 * Curved Spline Road Network Engine:
 * Replaces rigid 90-degree grids with smooth organic CatmullRomCurve3 ribbons,
 * circular roundabouts, banked coastal expressways, and sweeping S-curve viaducts.
 */

export function createRoadCurve(points, closed = false) {
  const vecs = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  return new THREE.CatmullRomCurve3(vecs, closed, 'catmullrom', 0.45);
}

/**
 * Samples a spline into an array of { x, y, z, tx, tz, nx, nz, dist } points
 * for fast road rendering, building clearance queries, AI pathing, and minimap drawing.
 */
export function sampleRoadCurve(curve, segments = 80, width = 14) {
  const pts = [];
  let accumDist = 0;
  let prev = null;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const p = curve.getPointAt(t);
    const tang = curve.getTangentAt(t);
    const horizLen = Math.hypot(tang.x, tang.z) || 1;
    const tx = tang.x / horizLen;
    const tz = tang.z / horizLen;
    // Right-hand perpendicular in XZ plane
    const nx = -tz;
    const nz = tx;

    if (prev) accumDist += Math.hypot(p.x - prev.x, p.z - prev.z);
    pts.push({ x: p.x, y: p.y, z: p.z, tx, tz, nx, nz, dist: accumDist, width });
    prev = p;
  }
  return pts;
}

/**
 * Sweeps a continuous flat ribbon BufferGeometry (with crisp UV tiling along road distance)
 * directly along a sampled spline. Zero rectangular corner seams!
 */
export function buildRoadRibbonGeo(samples, width, yOffset = 0.04, uvTileLen = 22) {
  const halfW = width * 0.5;
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const lx = s.x - s.nx * halfW;
    const lz = s.z - s.nz * halfW;
    const rx = s.x + s.nx * halfW;
    const rz = s.z + s.nz * halfW;
    const py = s.y + yOffset;
    const v = s.dist / uvTileLen;

    positions.push(lx, py, lz, rx, py, rz);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, v, 1, v);

    if (i < samples.length - 1) {
      const base = i * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Sweeps a 3D rectangular profile (box girder deck, concrete parapet wall, guardrail)
 * smoothly along a curved spline! Used for our S-curve Elevated Viaduct & Highway Guardrails.
 */
export function buildSweptExtrusionGeo(samples, lateralOffset, yBottom, yTop, halfThick) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const vertsPerSlice = 4; // 0: BL, 1: BR, 2: TR, 3: TL

  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const cx = s.x + s.nx * lateralOffset;
    const cz = s.z + s.nz * lateralOffset;
    const lx = cx - s.nx * halfThick;
    const lz = cz - s.nz * halfThick;
    const rx = cx + s.nx * halfThick;
    const rz = cz + s.nz * halfThick;
    const yb = s.y + yBottom;
    const yt = s.y + yTop;
    const v = s.dist / 12;

    positions.push(
      lx, yb, lz,
      rx, yb, rz,
      rx, yt, rz,
      lx, yt, lz
    );
    uvs.push(0, v, 1, v, 1, v, 0, v);

    if (i < samples.length - 1) {
      const a = i * vertsPerSlice;
      const b = (i + 1) * vertsPerSlice;
      // Top face (3,2)
      indices.push(a + 3, b + 3, a + 2, a + 2, b + 3, b + 2);
      // Bottom face (0,1)
      indices.push(a + 0, a + 1, b + 0, a + 1, b + 1, b + 0);
      // Left wall (0,3)
      indices.push(a + 0, b + 0, a + 3, a + 3, b + 0, b + 3);
      // Right wall (1,2)
      indices.push(a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  const nonIdx = geo.toNonIndexed();
  geo.dispose();
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/**
 * Computes closest horizontal distance and exact spline elevation from point (x, z)
 * to a sampled curved road polyline.
 */
export function queryClosestOnPolyline(samples, x, z) {
  let bestDistSq = Infinity;
  let bestY = 0;
  let bestSample = null;
  let bestT = 0;

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz || 1;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestY = a.y + (b.y - a.y) * t;
      bestSample = a;
      bestT = (i + t) / (samples.length - 1);
    }
  }

  return {
    dist: Math.sqrt(bestDistSq),
    y: bestY,
    sample: bestSample,
    t: bestT,
  };
}

/**
 * Creates a non-rectangular irregular polygon ExtrudeGeometry building shell
 * (trapezoid, Flatiron wedge, curved crescent, L-polygon, chamfered corner, hexagon)
 * with properly scaled architectural wall UVs!
 */
export function createPolygonalBuildingGeo(shapePts, height, bevel = 0) {
  const shape = new THREE.Shape();
  shape.moveTo(shapePts[0][0], shapePts[0][1]);
  for (let i = 1; i < shapePts.length; i++) {
    shape.lineTo(shapePts[i][0], shapePts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 10,
  });
  // ExtrudeGeometry extrudes along +Z; rotate -90° around X so extrusion goes vertically along +Y!
  geo.rotateX(-Math.PI / 2);

  // Normalize UVs cleanly in world meters (~13m per architectural texture repeat)
  const nonIdx = geo.toNonIndexed();
  geo.dispose();
  nonIdx.computeVertexNormals();

  const pos = nonIdx.attributes.position;
  const norm = nonIdx.attributes.normal;
  const uv = nonIdx.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(norm.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.7) {
      // Roof cap
      uv.setXY(i, x * 0.05, z * 0.05);
    } else {
      // Side wall: pick dominant horizontal projection so windows stay crisp & unstretched!
      const nx = Math.abs(norm.getX(i));
      const u = nx > 0.7 ? z : x;
      uv.setXY(i, u / 13.0, y / 15.5);
    }
  }
  return nonIdx;
}

/**
 * Generates an organic curved crescent / arc-shaped modern skyscraper Shape!
 */
export function createCurvedCrescentBuildingGeo(outerR, innerR, arcSpan, height) {
  const shape = new THREE.Shape();
  const segs = 14;
  for (let i = 0; i <= segs; i++) {
    const a = -arcSpan * 0.5 + (i / segs) * arcSpan;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segs; i >= 0; i--) {
    const a = -arcSpan * 0.5 + (i / segs) * arcSpan;
    shape.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 12 });
  geo.rotateX(-Math.PI / 2);
  const nonIdx = geo.toNonIndexed();
  geo.dispose();
  nonIdx.computeVertexNormals();

  const pos = nonIdx.attributes.position;
  const norm = nonIdx.attributes.normal;
  const uv = nonIdx.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (Math.abs(norm.getY(i)) > 0.7) {
      uv.setXY(i, x * 0.05, z * 0.05);
    } else {
      const ang = Math.atan2(z, x);
      uv.setXY(i, (ang * outerR) / 13.0, y / 15.5);
    }
  }
  return nonIdx;
}
