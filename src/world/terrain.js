import * as THREE from 'three';
import { fbm2D, ridged2D, warpedFbm2D } from './noise.js';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Organic fractal-warped normalized island radius:
 * - r <= 1.0 : on Verdant Island
 * - r > 1.0  : sloping seabed underwater in the surrounding 360° ocean!
 */
export function getIslandNormalizedRadius(x, z) {
  const nx = x / 326;
  const nz = (z + 6) / 276;
  const baseR = Math.hypot(nx, nz);

  const angle = Math.atan2(nz, nx);
  const shoreWarp =
    fbm2D(Math.cos(angle) * 2.1 + 2.3, Math.sin(angle) * 2.1 - 1.4, 3) * 0.145 +
    fbm2D(x * 0.0085, z * 0.0085, 2) * 0.055;

  // Natural sweeping southern swimming cove around x = 0
  const pierCove = Math.exp(-(x * x) / (105 * 105)) * smoothstep(115, 225, z) * 0.085;
  return baseR + shoreWarp + pierCove;
}

export function getCoastlineZ(x) {
  const clamped = Math.max(-295, Math.min(295, x));
  const baseArc = Math.sqrt(Math.max(0.05, 1.0 - Math.pow(clamped / 326, 2))) * 252 - 6;
  const warp = fbm2D(clamped * 0.007, 2.4, 3) * 18;
  const pierFlat = 1.0 - Math.exp(-(clamped * clamped) / (65 * 65));
  return Math.max(204, 208 + (baseArc - 208 + warp) * pierFlat * 0.55);
}

/**
 * Smooth organic elliptical/fractal basin mask (ZERO rectangular plateau corners!).
 * Returns 1.0 inside the curved Ring Coastal Highway footprint, fading smoothly to 0.0 outside.
 */
function getUrbanBasinMask(x, z) {
  const nx = x / 228;
  const nz = (z - 12) / 188;
  const r = Math.hypot(nx, nz) + fbm2D(x * 0.008, z * 0.008, 2) * 0.055;
  return 1.0 - smoothstep(0.92, 1.08, r);
}

export function getTerrainHeight(x, z) {
  const islandR = getIslandNormalizedRadius(x, z);
  const basinMask = getUrbanBasinMask(x, z);

  const seaDrop = smoothstep(0.87, 1.12, islandR);
  const deepDrop = smoothstep(1.05, 1.38, islandR);

  let h = 0;

  // 1. Northern Eroded Fractal Mountain Ridge & Scenic Overlook
  if (z < -125) {
    const northRise = smoothstep(-125, -215, z);
    const warpX = x * 0.0075 + fbm2D(x * 0.004, z * 0.004, 3) * 0.5;
    const warpZ = z * 0.0075 + fbm2D(x * 0.004 + 8.1, z * 0.004 - 3.7, 3) * 0.5;
    const ridges = ridged2D(warpX, warpZ, 4);
    const detail = fbm2D(x * 0.03, z * 0.03, 3) * 3.6;

    let hillH = (12 + ridges * 32 + detail) * northRise;

    const roadCenter = Math.sin((z + 155) * 0.028) * 28 + fbm2D(z * 0.015, 0.5, 2) * 6;
    const roadCut = (1.0 - smoothstep(8, 24, Math.abs(x - roadCenter))) * smoothstep(-254, -230, z);
    const roadY = smoothstep(-155, -228, z) * 19.5;
    const overlookCut = 1.0 - smoothstep(16, 34, Math.hypot(x - 14, z + 236));

    hillH = hillH * (1 - roadCut * 0.86) + roadY * (roadCut * 0.86);
    hillH = hillH * (1 - overlookCut) + 19.5 * overlookCut;
    h += Math.max(0, hillH);
  }

  // 2. Organic East & West Rocky Coastal Headland Bluffs
  const radialX = Math.abs(x);
  if (radialX > 185 && z < 195) {
    const sideRise = smoothstep(185, 265, radialX) * (1.0 - smoothstep(145, 215, z));
    const bluff = (9 + ridged2D(x * 0.009 + 3.2, z * 0.009 - 1.9, 4) * 22) * sideRise;
    h += bluff;
  }

  // 3. Southern Wind-Carved Golden Sand Dunes
  if (z > 188) {
    const duneWeight = smoothstep(188, 206, z) * (1.0 - smoothstep(225, 265, z));
    const dunes = warpedFbm2D(x * 0.02, z * 0.022, 0.65) * 1.1;
    h += dunes * duneWeight;
  }

  // 4. 360° Island Coastal Plunge into Surrounding Ocean
  const isBeachArc = smoothstep(165, 208, z) * (1.0 - smoothstep(175, 275, Math.abs(x)));
  const shoreLevel = THREE.MathUtils.lerp(-5.5, -4.8, isBeachArc);
  const islandLand = h * (1.0 - seaDrop * 0.92);
  const finalH = THREE.MathUtils.lerp(islandLand, shoreLevel, seaDrop) - deepDrop * 6.5;

  return finalH * (1.0 - basinMask);
}

export function buildTerrain(scene, textures) {
  const sizeX = 1140;
  const sizeZ = 1060;
  const segX = 164;
  const segZ = 152;

  const geo = new THREE.PlaneGeometry(sizeX, sizeZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  // Warm organic Mediterranean island earth/urban ground tones (NO giant grey square slab!)
  const cUrbanParkSoil = new THREE.Color('#5c6358');
  const cUrbanConcrete = new THREE.Color('#7a7d79');
  const cGrassValley = new THREE.Color('#3f6833');
  const cGrassSunlit = new THREE.Color('#6c7943');
  const cDryScrub = new THREE.Color('#8a7e56');
  const cDirtTrail = new THREE.Color('#8e7457');
  const cRockLight = new THREE.Color('#83796d');
  const cRockDark = new THREE.Color('#494540');
  const cSandDry = new THREE.Color('#e0ca9f');
  const cSandWet = new THREE.Color('#8d7655');
  const cSeabed = new THREE.Color('#2d4952');
  const cHillRoad = new THREE.Color('#323740');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const y = getTerrainHeight(x, z);
    pos.setY(i, y);

    const hR = getTerrainHeight(x + 2.4, z);
    const hL = getTerrainHeight(x - 2.4, z);
    const hU = getTerrainHeight(x, z + 2.4);
    const hD = getTerrainHeight(x, z - 2.4);
    const slope = Math.hypot((hR - hL) / 4.8, (hU - hD) / 4.8);

    const nLarge = fbm2D(x * 0.015, z * 0.015, 3);
    const nMed = fbm2D(x * 0.055, z * 0.055, 3);
    const basin = getUrbanBasinMask(x, z);

    if (basin > 0.68) {
      // Organic urban ground blending stone/concrete plazas, grass residential lawns, and earthy warmth!
      const isWestSuburb = smoothstep(-75, -135, x) * (1.0 - smoothstep(130, 175, z));
      const urbanTone = smoothstep(-0.3, 0.5, nLarge);
      tmp.copy(cUrbanConcrete).lerp(cUrbanParkSoil, urbanTone * 0.55);
      // West suburban residential zone gets lush organic lawn grass!
      tmp.lerp(cGrassValley, isWestSuburb * 0.72);
      tmp.offsetHSL(0, 0, nMed * 0.035);
    } else if (y < -2.6) {
      tmp.copy(cSandWet).lerp(cSeabed, smoothstep(-2.6, -6.5, y));
    } else if (y < 1.65 + nLarge * 1.1 && slope < 0.34) {
      const wetT = smoothstep(0.15, -1.9, y + nMed * 0.3);
      tmp.copy(cSandDry).lerp(cSandWet, wetT);
      tmp.offsetHSL(0, 0, nMed * 0.04);
    } else {
      const dryMix = smoothstep(-0.35, 0.55, nLarge + y * 0.012);
      tmp.copy(cGrassValley).lerp(cGrassSunlit, dryMix);
      tmp.lerp(cDryScrub, smoothstep(0.15, 0.7, nMed + y * 0.01) * 0.62);

      const dirtPatch = smoothstep(0.38, 0.72, fbm2D(x * 0.025 + 4.1, z * 0.025 - 6.3, 3));
      tmp.lerp(cDirtTrail, dirtPatch * 0.38);

      const strata = Math.sin(y * 0.9 + nLarge * 5.0) * 0.5 + 0.5;
      const cliffCol = cRockDark.clone().lerp(cRockLight, strata);
      const rockMask = smoothstep(0.24, 0.56, slope + nMed * 0.14) * 0.95 + smoothstep(32, 54, y) * 0.35;
      tmp.lerp(cliffCol, Math.min(1, rockMask));

      if (z < -155 && z > -250) {
        const roadCenter = Math.sin((z + 155) * 0.028) * 28 + fbm2D(z * 0.015, 0.5, 2) * 6;
        const roadDist = Math.abs(x - roadCenter);
        const overlookDist = Math.hypot(x - 14, z + 236);
        if (roadDist < 8.5 || overlookDist < 20) {
          const asphaltT = Math.max(
            1.0 - smoothstep(6.0, 8.5, roadDist),
            1.0 - smoothstep(16.5, 20.0, overlookDist)
          );
          tmp.lerp(cHillRoad, asphaltT);
        }
      }
      tmp.offsetHSL(0, 0, nMed * 0.04);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures.terrainAlbedoDetail,
    normalMap: textures.terrainNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.93,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  scene.add(mesh);

  // Fractal Coastal Sea-Stacks & Cliff Boulders (1 InstancedMesh)
  const rockGeo = new THREE.IcosahedronGeometry(2.8, 2);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
    const n1 = fbm2D(vx * 0.75 + 2.1, vz * 0.75 + vy * 0.5, 3);
    const d = 0.72 + (1.0 - Math.abs(n1)) * 0.45;
    rp.setXYZ(i, vx * d, vy * d * (vy < 0 ? 0.55 : 0.78), vz * d);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    color: '#6b645b', map: textures.terrainAlbedoDetail, normalMap: textures.terrainNormal,
    normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.91, metalness: 0.04,
  });

  const rockData = [];
  for (let i = 0; i < 110; i++) {
    const s1 = Math.sin(i * 12.9898) * 43758.5453;
    const r1 = s1 - Math.floor(s1);
    const s2 = Math.sin(i * 78.233 + 1.5) * 43758.5453;
    const r2 = s2 - Math.floor(s2);

    const angle = r1 * Math.PI * 2;
    const radial = 0.86 + r2 * 0.24;
    const rx = Math.cos(angle) * 326 * radial;
    const rz = Math.sin(angle) * 276 * radial - 6;
    if (rz > 192 && Math.abs(rx) < 165) continue;
    const ry = getTerrainHeight(rx, rz);
    if (ry < -4.2) continue;
    const sc = 0.8 + Math.pow(r2, 1.4) * 2.8;
    rockData.push([rx, ry, rz, sc, r1 * 6.28, r2 * 3.14]);
  }

  const rocksInst = new THREE.InstancedMesh(rockGeo, rockMat, rockData.length);
  rocksInst.castShadow = true;
  rocksInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  rockData.forEach(([rx, ry, rz, sc, rotY, rotX], i) => {
    dummy.position.set(rx, ry + sc * 0.25, rz);
    dummy.rotation.set(rotX * 0.25, rotY, (rotY - 3) * 0.15);
    dummy.scale.set(sc * (1.0 + (i % 3) * 0.28), sc * 0.72, sc * (0.85 + ((i + 1) % 3) * 0.22));
    dummy.updateMatrix();
    rocksInst.setMatrixAt(i, dummy.matrix);
  });
  scene.add(rocksInst);

  // Wild Coastal Scrub Bushes (1 InstancedMesh)
  const bushGeo = new THREE.IcosahedronGeometry(1.15, 1);
  const bp = bushGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const vx = bp.getX(i), vy = bp.getY(i), vz = bp.getZ(i);
    const n = 0.75 + 0.42 * Math.abs(fbm2D(vx * 1.4, vz * 1.4 + vy, 2));
    bp.setXYZ(i, vx * n, vy * n * 0.65, vz * n);
  }
  bushGeo.computeVertexNormals();
  const bushMat = new THREE.MeshStandardMaterial({ color: '#4c6638', roughness: 0.92, normalMap: textures.terrainNormal });

  const bushData = [];
  for (let i = 0; i < 100; i++) {
    const s1 = Math.sin(i * 45.164) * 43758.5453;
    const r1 = s1 - Math.floor(s1);
    const s2 = Math.sin(i * 93.719 + 4.2) * 43758.5453;
    const r2 = s2 - Math.floor(s2);

    const angle = r1 * Math.PI * 2;
    const radial = 0.74 + r2 * 0.18;
    const bx = Math.cos(angle) * 316 * radial;
    const bz = Math.sin(angle) * 266 * radial - 6;
    if (getUrbanBasinMask(bx, bz) > 0.35) continue;
    const by = getTerrainHeight(bx, bz);
    if (by < 1.2) continue;
    bushData.push([bx, by, bz, 0.55 + r1 * 1.15, r2 * 6.28]);
  }

  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, bushData.length);
  bushInst.receiveShadow = true;
  bushData.forEach(([bx, by, bz, sc, rot], i) => {
    dummy.position.set(bx, by + sc * 0.35, bz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.set(sc * 1.25, sc * 0.8, sc);
    dummy.updateMatrix();
    bushInst.setMatrixAt(i, dummy.matrix);
  });
  scene.add(bushInst);

  return mesh;
}
