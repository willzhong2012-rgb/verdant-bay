import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getTerrainHeight } from './terrain.js';
import { fbm2D } from './noise.js';
import {
  createRoadCurve,
  sampleRoadCurve,
  buildRoadRibbonGeo,
  buildSweptExtrusionGeo,
  queryClosestOnPolyline,
  createPolygonalBuildingGeo,
  createCurvedCrescentBuildingGeo,
} from './roads.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class StaticBatcher {
  constructor() {
    this.buckets = new Map();
  }

  add(geo, mat, pos = null, rot = null, scale = null, castShadow = true, receiveShadow = true) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') g.deleteAttribute(key);
    }

    if (pos || rot || scale) {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      if (rot) q.setFromEuler(rot);
      m.compose(pos || new THREE.Vector3(), q, scale || new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
    }

    const key = mat.uuid + (castShadow ? '_c' : '') + (receiveShadow ? '_r' : '');
    if (!this.buckets.has(key)) {
      this.buckets.set(key, { mat, castShadow, receiveShadow, geos: [] });
    }
    this.buckets.get(key).geos.push(g);
  }

  flush(scene) {
    for (const b of this.buckets.values()) {
      if (!b.geos.length) continue;
      const merged = mergeGeometries(b.geos, false);
      b.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = b.receiveShadow;
      scene.add(mesh);
    }
    this.buckets.clear();
  }
}

function createArchedPalmFrondGeo() {
  const geo = new THREE.PlaneGeometry(1.68, 4.65, 2, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i) + 2.325;
    const t = py / 4.65;
    const archY = Math.sin(t * Math.PI * 0.72) * 1.18 - t * t * 1.48;
    const vFold = -Math.abs(px) * 0.22 * (0.4 + t * 0.6);
    pos.setXYZ(i, px * (0.75 + Math.sin(t * Math.PI) * 0.35), archY + vFold, py);
  }
  geo.computeVertexNormals();
  return geo;
}

function createCurvedPalmTrunkGeo() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.4, 3.0, 0.14),
    new THREE.Vector3(1.05, 6.2, 0.32),
    new THREE.Vector3(1.55, 9.2, 0.40),
  ]);
  const tubularSegs = 10;
  const radialSegs = 7;
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 0.28, radialSegs, false);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const ringIdx = Math.floor(i / (radialSegs + 1));
    const t = ringIdx / tubularSegs;
    const center = curve.getPointAt(t);
    const scale = 1.38 - t * 0.78;
    pos.setXYZ(
      i,
      center.x + (pos.getX(i) - center.x) * scale,
      center.y + (pos.getY(i) - center.y) * scale,
      center.z + (pos.getZ(i) - center.z) * scale
    );
  }
  geo.computeVertexNormals();
  return { geo, tip: curve.getPointAt(1) };
}

function createCobraLampGeo() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 5.8, 0),
    new THREE.Vector3(0.25, 7.2, 0),
    new THREE.Vector3(1.15, 7.85, 0),
    new THREE.Vector3(2.25, 7.95, 0),
  ]);
  return new THREE.TubeGeometry(curve, 12, 0.11, 6, false);
}

function createSignTexture(text, bg, fg, subtext = '', border = null) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 116);
  }
  ctx.fillStyle = fg;
  ctx.font = 'bold 50px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, subtext ? 48 : 64);
  if (subtext) {
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.globalAlpha = 0.85;
    ctx.fillText(subtext, 256, 96);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Fully Non-Orthogonal, Organic Curved Island Metropolis:
 * - Curved Ring Coastal Highway hugging coves & cliffs (NO rectangular freeway!)
 * - Sweeping S-Curve Elevated Crosstown Viaduct with true 2-level verticality
 * - Grand Circular Traffic Roundabout & Oval Monument Plaza
 * - 6 Curved Radial Boulevards + Inner Crescent Avenue
 * - Non-rectangular sculpted buildings (curved crescents, Flatiron wedges, chamfered polygons,
 *   curved-colonnade Bank, curved-rotunda Jewelry Store, oval-ended Parking Garage, winding residential villas!)
 */
export class CityWorld {
  constructor(scene, textures) {
    this.scene = scene;
    this.textures = textures;
    this.rand = mulberry32(20261229);
    this.batcher = new StaticBatcher();

    this.circleColliders = []; // { x, z, r, minY, maxY, type } — ideal for irregular rotated buildings!
    this.ramps = [];
    this.destructibles = [];
    this.nightEmissiveMats = [];
    this.animatedGems = [];
    this.cashPickups = [];
    this.extraTreeSpots = [];

    // Road spline polylines for driving, clearance, AI traffic, and curved minimap!
    this.ringHighwaySamples = [];
    this.viaductSamples = [];
    this.roundaboutSamples = [];
    this.arterialRoads = []; // Array of sampled polylines
    this.minimapShapes = []; // { x, z, r, kind, rot, pts }

    // Signature Interactive Island Venues
    this.plazaCenter = { x: 0, z: 18, radius: 29 };
    this.bankZone = { x: 64, z: -76, radius: 7.0 };
    this.jewelryZone = { x: -58, z: 88, radius: 6.5 };
    this.parkingGarage = { x: -102, z: 12, rotY: 0.26, deckY: 6.2 };
    this.resprayZone = { x: 96, z: 96, radius: 7.5 };
    this.raceStartZone = { x: -32, z: 186, radius: 7.5 };
    this.pierBounds = { minX: -7.5, maxX: 7.5, startZ: 199, endZ: 292, deckY: 1.75 };

    this.facadeMats = textures.facades.map((f) => {
      const m = new THREE.MeshStandardMaterial({
        map: f.map,
        normalMap: f.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: f.roughnessMap,
        emissiveMap: f.emissiveMap,
        emissive: new THREE.Color('#ffdfaa'),
        emissiveIntensity: 0.0,
        roughness: 1.0,
        metalness: f.metalness,
      });
      this.nightEmissiveMats.push(m);
      return m;
    });

    this.buildCurvedRoadNetwork();
    this.buildCurvedElevatedViaduct();
    this.buildCircularCivicPlaza();
    this.buildCurvedColonnadeBank();
    this.buildCurvedRotundaJewelryStore();
    this.buildOvalParkingGarage();
    this.buildPayNSprayGarage();
    this.buildOrganicIrregularBuildings();
    this.buildBeachAndPier();
    this.buildVerdantHillsLandmarks();
    this.buildStuntRamps();
    this.buildStreetFurnitureInstanced();
    this.buildDestructibleProps();
    this.buildInteractiveBeaconsAndCash();

    this.batcher.flush(this.scene);
  }

  /**
   * True Multi-Level Ground Height Query supporting:
   * - Sweeping S-Curve Elevated Viaduct (drive ON TOP at y=9.4m OR freely UNDERNEATH at y=0!)
   * - Oval Multi-Level Parking Garage Roof & Curved Drive-Up Ramp (y=6.2m)
   * - Wooden Harbor Pier, Stunt Ramps, and 360° Fractal Island Hills/Beaches
   */
  getGroundHeight(x, z, currentY = 0) {
    let h = getTerrainHeight(x, z);

    // 1. Curved S-Bend Elevated Viaduct Overpass
    const vq = queryClosestOnPolyline(this.viaductSamples, x, z);
    if (vq.dist <= 7.4) {
      if (vq.y < 3.6) {
        // On the smooth entry/exit ramps near ground level
        h = Math.max(h, vq.y);
      } else if (currentY > vq.y * 0.45) {
        // Elevated on the skyway deck!
        h = Math.max(h, vq.y);
      }
    }

    // 2. Oval Multi-Level Parking Garage Roof Deck & Ramp (centered at parkingGarage)
    const pg = this.parkingGarage;
    const pdx = x - pg.x;
    const pdz = z - pg.z;
    const pCos = Math.cos(-pg.rotY);
    const pSin = Math.sin(-pg.rotY);
    const plx = pdx * pCos - pdz * pSin;
    const plz = pdx * pSin + pdz * pCos;
    if (Math.abs(plx) <= 21 && Math.abs(plz) <= 20) {
      // External East ramp in local coords: plx in [11, 19.5], plz rises from +16 (y=0) -> -14 (y=6.2)
      if (plx >= 10.5 && plx <= 19.5 && plz >= -14 && plz <= 17) {
        const t = Math.max(0, Math.min(1, (17 - plz) / 30));
        h = Math.max(h, t * pg.deckY);
      } else if (currentY > 3.2 && plx >= -19 && plx <= 10.5 && Math.abs(plz) <= 17.5) {
        h = Math.max(h, pg.deckY);
      }
    }

    // 3. Wooden Harbor Pier
    const p = this.pierBounds;
    if (x >= p.minX && x <= p.maxX && z >= p.startZ - 4 && z <= p.endZ) {
      if (z < p.startZ + 6) {
        const t = Math.max(0, Math.min(1, (z - (p.startZ - 4)) / 10));
        h = Math.max(h, t * p.deckY);
      } else {
        h = Math.max(h, p.deckY);
      }
    }

    // 4. Stunt Ramps
    for (let i = 0; i < this.ramps.length; i++) {
      const r = this.ramps[i];
      const dx = x - r.x;
      const dz = z - r.z;
      const cos = Math.cos(-r.yaw);
      const sin = Math.sin(-r.yaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= r.width * 0.52 && Math.abs(lz) <= r.length * 0.52) {
        const progress = Math.max(0, Math.min(1, (lz + r.length * 0.5) / r.length));
        const rampH = r.baseY + progress * r.height;
        if (rampH > h) h = rampH;
      }
    }

    return h;
  }

  getDistrictName(x, z, y = 0) {
    if (y > 6.5 && queryClosestOnPolyline(this.viaductSamples, x, z).dist < 10) {
      return '弧形跨城高架桥 · Skyway Viaduct';
    }
    if (queryClosestOnPolyline(this.ringHighwaySamples, x, z).dist < 13) {
      return '环岛海岸高速 · Pacific Ring Freeway';
    }
    if (Math.hypot(x - this.plazaCenter.x, z - this.plazaCenter.z) < 42) {
      return '环形市民纪念广场 · Grand Roundabout Plaza';
    }
    if (Math.hypot(x - this.bankZone.x, z - this.bankZone.z) < 34) {
      return '金融核心区 · 翠湾中央银行';
    }
    if (Math.hypot(x - this.jewelryZone.x, z - this.jewelryZone.z) < 32) {
      return '弧廊精品区 · 奥蕾莉亚珠宝行';
    }
    if (Math.hypot(x - this.parkingGarage.x, z - this.parkingGarage.z) < 28) {
      return '椭圆立体停车楼 · Metro Parking';
    }
    if (z >= 202) return '翠湾金色海滩与码头 · Palm Beach & Pier';
    if (z < -155) return '翠岭山景高地 · Verdant Mountain Ridge';
    if (x < -105) return '西岸海景居民区 · Coastal Suburbs';
    if (z < -15) return '摩天金融湾 · Financial Skyline';
    return '翡翠海滨城区 · Midtown Promenade';
  }

  /**
   * Smooth circle-vs-circle & circle-vs-curved-wall collision resolution.
   * Works cleanly for arbitrarily rotated polygonal, crescent, and circular buildings!
   */
  resolveCircleCollision(pos, radius, entityY = 0) {
    let hit = false;
    let hitNormalX = 0;
    let hitNormalZ = 0;

    for (let i = 0; i < this.circleColliders.length; i++) {
      const c = this.circleColliders[i];
      if (entityY > c.maxY || (c.minY !== undefined && entityY < c.minY)) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const minD = radius + c.r;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD) {
        hit = true;
        const d = Math.sqrt(dSq) || 0.01;
        const nx = dx / d;
        const nz = dz / d;
        const push = minD - d;
        pos.x += nx * push;
        pos.z += nz * push;
        hitNormalX = nx;
        hitNormalZ = nz;
      }
    }
    return { hit, nx: hitNormalX, nz: hitNormalZ };
  }

  /**
   * Checks if a candidate footprint circle (x, z, r) stays clear of all curved roads,
   * viaduct piers, landmarks, and existing buildings.
   */
  _isSpotClear(x, z, r, ignoreViaduct = false) {
    if (queryClosestOnPolyline(this.ringHighwaySamples, x, z).dist < 11.5 + r) return false;
    if (queryClosestOnPolyline(this.roundaboutSamples, x, z).dist < 9.5 + r) return false;
    if (!ignoreViaduct && queryClosestOnPolyline(this.viaductSamples, x, z).dist < 10.5 + r) return false;
    for (let i = 0; i < this.arterialRoads.length; i++) {
      const road = this.arterialRoads[i];
      const halfW = (road[0]?.width || 13) * 0.5 + 3.0;
      if (queryClosestOnPolyline(road, x, z).dist < halfW + r) return false;
    }
    if (Math.hypot(x - this.plazaCenter.x, z - this.plazaCenter.z) < this.plazaCenter.radius + 14 + r) return false;
    for (let i = 0; i < this.circleColliders.length; i++) {
      const c = this.circleColliders[i];
      if (c.minY && c.minY > 4) continue;
      if (Math.hypot(x - c.x, z - c.z) < c.r + r + 2.8) return false;
    }
    return true;
  }

  /**
   * 1. ORGANIC CURVED ROAD NETWORK:
   * - Sweeping Curved Ring Coastal Highway (NO rectangle!)
   * - Central Circular Roundabout around Grand Civic Plaza
   * - 6 Sweeping Non-Orthogonal Radial Boulevards + Inner Crescent Road
   */
  buildCurvedRoadNetwork() {
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.textures.road,
      normalMap: this.textures.roadNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: this.textures.roadRough,
      roughness: 0.94,
      metalness: 0.06,
    });
    const curbMat = new THREE.MeshStandardMaterial({
      color: '#9ca2a8',
      roughness: 0.85,
      normalMap: this.textures.sidewalkNormal,
    });
    const barrierMat = new THREE.MeshStandardMaterial({ color: '#9aa3ad', roughness: 0.58, metalness: 0.45 });
    const gantrySignMat = new THREE.MeshStandardMaterial({
      map: createSignTexture('环岛海岸高速 · COASTAL FREEWAY', '#0d5c3a', '#f8fafc', 'EXIT: ROUNDABOUT PLAZA · BANK · JEWELRY', '#ffffff'),
      roughness: 0.4,
    });

    // A. Curved Organic Ring Coastal Highway (16 coastal waypoints hugging the island naturally!)
    const ringPts = [
      [0, 0, 188],
      [78, 0, 184],
      [154, 0, 158],
      [198, 0, 96],
      [212, 0, 18],
      [198, 0, -64],
      [158, 0, -124],
      [82, 0, -148],
      [0, 0, -152],
      [-86, 0, -144],
      [-158, 0, -112],
      [-198, 0, -48],
      [-212, 0, 28],
      [-196, 0, 108],
      [-150, 0, 162],
      [-78, 0, 184],
    ];
    const ringCurve = createRoadCurve(ringPts, true);
    this.ringHighwaySamples = sampleRoadCurve(ringCurve, 130, 18);
    this.batcher.add(buildRoadRibbonGeo(this.ringHighwaySamples, 18, 0.055, 22), roadMat, null, null, null, false, true);
    // Swept smooth outer highway steel guardrail & concrete curb!
    this.batcher.add(buildSweptExtrusionGeo(this.ringHighwaySamples, 9.5, 0.0, 0.82, 0.22), barrierMat, null, null, null, false, true);

    // 3 Overhead Curved-Highway Gantry Arches aligned smoothly to local highway tangent!
    for (const sIdx of [12, 54, 96]) {
      const s = this.ringHighwaySamples[sIdx];
      const ang = Math.atan2(s.tx, s.tz);
      const r = new THREE.Euler(0, ang, 0);
      const base = new THREE.Vector3(s.x, 0, s.z);
      const toW = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyEuler(r).add(base);
      this.batcher.add(new THREE.CylinderGeometry(0.30, 0.36, 8.2, 8), barrierMat, toW(-10.0, 4.1, 0), r, null, false, false);
      this.batcher.add(new THREE.CylinderGeometry(0.30, 0.36, 8.2, 8), barrierMat, toW(10.0, 4.1, 0), r, null, false, false);
      this.batcher.add(new THREE.BoxGeometry(20.6, 0.45, 0.45), barrierMat, toW(0, 7.8, 0), r, null, false, false);
      this.batcher.add(new THREE.BoxGeometry(12.2, 2.5, 0.24), gantrySignMat, toW(0, 7.55, 0.32), r, null, false, false);
    }

    // B. Central Circular Traffic Roundabout around Grand Civic Plaza (center (0, 18), radius 36m)
    const rbPts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      rbPts.push([this.plazaCenter.x + Math.cos(a) * 36, 0, this.plazaCenter.z + Math.sin(a) * 36]);
    }
    const rbCurve = createRoadCurve(rbPts, true);
    this.roundaboutSamples = sampleRoadCurve(rbCurve, 72, 13.5);
    this.batcher.add(buildRoadRibbonGeo(this.roundaboutSamples, 13.5, 0.05, 18), roadMat, null, null, null, false, true);
    this.batcher.add(buildSweptExtrusionGeo(this.roundaboutSamples, -7.1, 0.0, 0.22, 0.35), curbMat, null, null, null, false, true);

    // C. 6 Sweeping Non-Orthogonal Radial Boulevards + Inner Midtown Crescent Loop (ZERO checkerboard!)
    const arterialSpecs = [
      // 1. South Pier Boulevard (sweeps smoothly from Roundabout to Beachfront Pier!)
      { width: 14, pts: [[0, 0, 54], [-4, 0, 106], [4, 0, 148], [0, 0, 198]] },
      // 2. North-Central Financial Avenue (curves gently into Northern Foothills)
      { width: 14, pts: [[0, 0, -18], [-10, 0, -68], [8, 0, -114], [0, 0, -152]] },
      // 3. Northeast Reserve Bank Boulevard (angled ~52° sweeping past Bank into East Freeway)
      { width: 13.5, pts: [[28, 0, -4], [74, 0, -42], [128, 0, -78], [174, 0, -108]] },
      // 4. Southeast Midtown Promenade (sweeps past Pay 'n' Spray to Southeast Cove)
      { width: 13.5, pts: [[31, 0, 38], [84, 0, 72], [132, 0, 118], [164, 0, 152]] },
      // 5. Southwest Luxury Jewelry & Harbor Avenue (curves past Aurelia Jewelry Store)
      { width: 13.5, pts: [[-26, 0, 44], [-66, 0, 94], [-108, 0, 138], [-146, 0, 162]] },
      // 6. West Winding Coastal Suburbs Drive (sweeps through residential hills & parking garage)
      { width: 13, pts: [[-35, 0, 14], [-86, 0, -10], [-142, 0, -34], [-198, 0, -48]] },
      // 7. Inner Curved Crescent Collector Loop (links Northeast Bank <-> Midtown <-> Jewelry <-> Suburbs!)
      { width: 12, pts: [[-138, 0, 68], [-86, 0, 114], [0, 0, 128], [96, 0, 112], [148, 0, 48], [142, 0, -46], [88, 0, -106], [-18, 0, -110], [-112, 0, -82], [-152, 0, 10], [-138, 0, 68]] },
    ];

    for (const spec of arterialSpecs) {
      const curve = createRoadCurve(spec.pts, false);
      const samples = sampleRoadCurve(curve, Math.max(36, spec.pts.length * 10), spec.width);
      this.arterialRoads.push(samples);
      this.batcher.add(buildRoadRibbonGeo(samples, spec.width, 0.042, 20), roadMat, null, null, null, false, true);
      // Raised organic sidewalks/curbs hugging both edges of every curved avenue!
      this.batcher.add(buildSweptExtrusionGeo(samples, -(spec.width * 0.5 + 1.5), 0.0, 0.20, 1.5), curbMat, null, null, null, false, true);
      this.batcher.add(buildSweptExtrusionGeo(samples, +(spec.width * 0.5 + 1.5), 0.0, 0.20, 1.5), curbMat, null, null, null, false, true);
    }
  }

  /**
   * 2. SWEEPING S-CURVE ELEVATED CROSSTOWN VIADUCT (y = 9.4m)
   * Smoothly curves from West Coastal Freeway -> arcs over Financial/Midtown -> descends to East Freeway!
   */
  buildCurvedElevatedViaduct() {
    const concreteMat = new THREE.MeshStandardMaterial({
      color: '#9aa0a8', roughness: 0.84, normalMap: this.textures.sidewalkNormal,
    });
    const deckAsphaltMat = new THREE.MeshStandardMaterial({
      map: this.textures.road, normalMap: this.textures.roadNormal, roughness: 0.86,
    });

    const viaductPts = [
      [-196, 0.05, -18],
      [-164, 4.6, -24],
      [-132, 9.4, -36],
      [-76, 9.4, -52],
      [-14, 9.4, -44],
      [48, 9.4, -22],
      [112, 9.4, -14],
      [158, 4.8, -18],
      [196, 0.05, -24],
    ];
    const vCurve = createRoadCurve(viaductPts, false);
    this.viaductSamples = sampleRoadCurve(vCurve, 84, 14.4);

    // Swept curved concrete box-girder bridge deck + curved asphalt road surface + curved parapets!
    this.batcher.add(buildSweptExtrusionGeo(this.viaductSamples, 0, -1.25, -0.02, 7.6), concreteMat, null, null, null, true, true);
    this.batcher.add(buildRoadRibbonGeo(this.viaductSamples, 14.0, 0.04, 20), deckAsphaltMat, null, null, null, false, true);
    this.batcher.add(buildSweptExtrusionGeo(this.viaductSamples, -7.35, -0.1, 1.05, 0.28), concreteMat, null, null, null, true, true);
    this.batcher.add(buildSweptExtrusionGeo(this.viaductSamples, +7.35, -0.1, 1.05, 0.28), concreteMat, null, null, null, true, true);

    // Sculpted Tapered Concrete Support Piers spaced cleanly along the elevated S-curve!
    for (let i = 14; i <= 70; i += 9) {
      const s = this.viaductSamples[i];
      if (s.y < 4.5) continue;
      const ang = Math.atan2(s.tx, s.tz);
      this.batcher.add(new THREE.CylinderGeometry(1.1, 1.45, s.y - 1.1, 12), concreteMat, new THREE.Vector3(s.x, (s.y - 1.1) * 0.5, s.z));
      // Hammerhead bridge cap oriented perpendicular to curved deck
      this.batcher.add(new THREE.BoxGeometry(11.6, 1.35, 2.4), concreteMat, new THREE.Vector3(s.x, s.y - 1.6, s.z), new THREE.Euler(0, ang, 0));
      this.circleColliders.push({ x: s.x, z: s.z, r: 1.5, maxY: s.y - 1.2, type: 'pier' });
    }
  }

  /**
   * 3. GRAND CIRCULAR CIVIC PLAZA & MONUMENT SQUARE (at center of the Roundabout (0, 18)!)
   */
  buildCircularCivicPlaza() {
    const cx = this.plazaCenter.x;
    const cz = this.plazaCenter.z;
    const stoneLight = new THREE.MeshStandardMaterial({ color: '#d2cbc0', roughness: 0.72, normalMap: this.textures.sidewalkNormal });
    const stoneMid = new THREE.MeshStandardMaterial({ color: '#a59e92', roughness: 0.78 });
    const grassMat = new THREE.MeshStandardMaterial({ color: '#3f7238', roughness: 0.92, map: this.textures.terrainAlbedoDetail });
    const waterMat = new THREE.MeshPhysicalMaterial({ color: '#22a8b8', roughness: 0.08, clearcoat: 1.0 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#d8ab54', metalness: 0.88, roughness: 0.25 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#78553a', roughness: 0.85 });

    // Concentric Circular Tiered Travertine Plazas (ZERO square blocks!)
    this.batcher.add(new THREE.CylinderGeometry(28.5, 29.0, 0.34, 36), stoneLight, new THREE.Vector3(cx, 0.17, cz), null, null, false, true);
    this.batcher.add(new THREE.CylinderGeometry(21.0, 21.8, 0.52, 32), grassMat, new THREE.Vector3(cx, 0.26, cz), null, null, false, true);
    this.batcher.add(new THREE.CylinderGeometry(14.5, 15.2, 0.72, 32), stoneLight, new THREE.Vector3(cx, 0.36, cz), null, null, false, true);

    // Grand Circular Marble Fountain & Fluted Golden-Tipped Obelisk
    this.batcher.add(new THREE.CylinderGeometry(7.6, 8.1, 0.9, 32), stoneMid, new THREE.Vector3(cx, 0.95, cz));
    this.batcher.add(new THREE.CylinderGeometry(6.8, 6.8, 0.72, 32), waterMat, new THREE.Vector3(cx, 1.08, cz), null, null, false, false);
    this.batcher.add(new THREE.CylinderGeometry(1.15, 1.9, 2.8, 16), stoneLight, new THREE.Vector3(cx, 2.4, cz));
    this.batcher.add(new THREE.CylinderGeometry(0.45, 0.98, 9.5, 6), stoneLight, new THREE.Vector3(cx, 8.2, cz));
    this.batcher.add(new THREE.ConeGeometry(0.62, 1.5, 6), goldMat, new THREE.Vector3(cx, 13.7, cz));

    // Radial Curved Bench Seating & Shade Tree Ring
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const bx = cx + Math.cos(a) * 11.4;
      const bz = cz + Math.sin(a) * 11.4;
      this.batcher.add(new THREE.BoxGeometry(0.85, 0.55, 3.0), woodMat, new THREE.Vector3(bx, 0.85, bz), new THREE.Euler(0, -a, 0), null, false, true);
      if (i % 2 === 0) this.extraTreeSpots.push([cx + Math.cos(a + 0.38) * 18.2, cz + Math.sin(a + 0.38) * 18.2]);
    }
    this.circleColliders.push({ x: cx, z: cz, r: 8.2, maxY: 15, type: 'fountain' });
  }

  /**
   * 4. CURVED-COLONNADE NEOCLASSICAL RESERVE BANK (Pantheon Rotunda + 8 Curved Columns + Ribbed Gold Dome!)
   */
  buildCurvedColonnadeBank() {
    const cx = 64, cz = -76;
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#dfd7c9', roughness: 0.68, normalMap: this.textures.sidewalkNormal });
    const darkStone = new THREE.MeshStandardMaterial({ color: '#b5ab9a', roughness: 0.74 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#d4a33b', roughness: 0.24, metalness: 0.88 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: '#2b241d', roughness: 0.38, metalness: 0.72 });
    const signMat = new THREE.MeshStandardMaterial({
      map: createSignTexture('VERDANT RESERVE BANK', '#1c242d', '#f5c24b', '翠湾中央银行 · ROTUNDA VAULT', '#d4a33b'),
      roughness: 0.3,
    });

    // Circular stepped classical plinth (3 concentric travertine steps!)
    this.batcher.add(new THREE.CylinderGeometry(20.5, 21.2, 0.45, 28), darkStone, new THREE.Vector3(cx, 0.22, cz), null, null, false, true);
    this.batcher.add(new THREE.CylinderGeometry(18.8, 19.5, 0.45, 28), stoneMat, new THREE.Vector3(cx, 0.65, cz), null, null, false, true);
    this.batcher.add(new THREE.CylinderGeometry(17.2, 17.8, 0.5, 28), darkStone, new THREE.Vector3(cx, 1.1, cz), null, null, false, true);

    // Pantheon Cylindrical Drum Hall + Sweeping Curved Colonnade of 10 Classical Stone Columns!
    this.batcher.add(new THREE.CylinderGeometry(13.2, 13.6, 15.0, 28), stoneMat, new THREE.Vector3(cx, 8.8, cz));
    this.batcher.add(new THREE.TorusGeometry(16.2, 0.75, 8, 28), darkStone, new THREE.Vector3(cx, 15.8, cz), new THREE.Euler(Math.PI / 2, 0, 0));

    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const colX = cx + Math.cos(a) * 16.0;
      const colZ = cz + Math.sin(a) * 16.0;
      this.batcher.add(new THREE.CylinderGeometry(0.58, 0.70, 14.2, 10), stoneMat, new THREE.Vector3(colX, 8.4, colZ));
    }

    // Monumental Classical Ribbed Golden Dome & Lantern Spire
    this.batcher.add(new THREE.CylinderGeometry(11.4, 12.2, 3.0, 24), darkStone, new THREE.Vector3(cx, 17.8, cz));
    this.batcher.add(new THREE.SphereGeometry(11.4, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), goldMat, new THREE.Vector3(cx, 19.1, cz));
    this.batcher.add(new THREE.CylinderGeometry(1.6, 2.2, 3.2, 12), stoneMat, new THREE.Vector3(cx, 31.2, cz));

    // Curved-entry Bronze Vault Doors & Gilded Nameplate facing Southwest toward the Roundabout!
    const faceAng = Math.atan2(-cx, 18 - cz);
    const fx = Math.sin(faceAng), fz = Math.cos(faceAng);
    this.batcher.add(new THREE.BoxGeometry(5.2, 6.0, 1.0), bronzeMat, new THREE.Vector3(cx + fx * 13.0, 4.4, cz + fz * 13.0), new THREE.Euler(0, faceAng, 0));
    this.batcher.add(new THREE.BoxGeometry(13.5, 2.2, 0.35), signMat, new THREE.Vector3(cx + fx * 16.8, 16.2, cz + fz * 16.8), new THREE.Euler(0, faceAng, 0), null, false, false);

    this.circleColliders.push({ x: cx, z: cz, r: 17.5, maxY: 32, type: 'bank' });
    this.minimapShapes.push({ x: cx, z: cz, r: 17.5, kind: 'circle', tag: 'B' });
    this.bankZone = { x: cx + fx * 22.0, z: cz + fz * 22.0, radius: 7.0 };
  }

  /**
   * 5. CURVED GLASS-ROTUNDA AURELIA LUXURY JEWELRY STORE (180° Sweeping Glass & Brass Boutique!)
   */
  buildCurvedRotundaJewelryStore() {
    const cx = -58, cz = 88;
    const graniteMat = new THREE.MeshPhysicalMaterial({ color: '#161a21', roughness: 0.14, metalness: 0.35, clearcoat: 0.95 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#dbb058', roughness: 0.22, metalness: 0.92 });
    const creamMat = new THREE.MeshStandardMaterial({ color: '#efe8db', roughness: 0.65 });
    const showcaseMat = new THREE.MeshStandardMaterial({ color: '#fff9eb', emissive: '#ffebb8', emissiveIntensity: 1.45, roughness: 0.2 });
    const skylightMat = new THREE.MeshPhysicalMaterial({ color: '#1d394d', roughness: 0.06, clearcoat: 1.0, metalness: 0.2 });
    const signMat = new THREE.MeshStandardMaterial({
      map: createSignTexture('AURELIA JEWELRY', '#14171d', '#f7d07a', '奥蕾莉亚珠宝行 · FINE DIAMONDS', '#d8ab54'),
      roughness: 0.25,
    });

    // Sweeping Circular/Elliptical Black Granite & Brass Boutique Drum + Domed Glass Atrium!
    this.batcher.add(new THREE.CylinderGeometry(12.2, 12.6, 5.8, 24), graniteMat, new THREE.Vector3(cx, 3.0, cz));
    this.batcher.add(new THREE.CylinderGeometry(11.4, 11.8, 5.2, 24), creamMat, new THREE.Vector3(cx, 8.5, cz));
    this.batcher.add(new THREE.TorusGeometry(12.5, 0.38, 8, 28), brassMat, new THREE.Vector3(cx, 5.9, cz), new THREE.Euler(Math.PI / 2, 0, 0));
    this.batcher.add(new THREE.TorusGeometry(11.6, 0.35, 8, 28), brassMat, new THREE.Vector3(cx, 11.1, cz), new THREE.Euler(Math.PI / 2, 0, 0));
    this.batcher.add(new THREE.SphereGeometry(10.6, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), skylightMat, new THREE.Vector3(cx, 11.0, cz));

    // Glowing Curved Showcase Windows + Rotating Sparkling Gems around the boutique perimeter!
    const faceAng = Math.atan2(0 - cx, 18 - cz);
    const fx = Math.sin(faceAng), fz = Math.cos(faceAng);
    this.batcher.add(new THREE.BoxGeometry(12.8, 2.0, 0.35), signMat, new THREE.Vector3(cx + fx * 12.6, 7.1, cz + fz * 12.6), new THREE.Euler(0, faceAng, 0), null, false, false);

    for (const off of [-0.55, 0.55]) {
      const a = faceAng + off;
      const gx = cx + Math.sin(a) * 12.6;
      const gz = cz + Math.cos(a) * 12.6;
      this.batcher.add(new THREE.CylinderGeometry(2.2, 2.2, 3.4, 12, 1, false, -0.6, 1.2), showcaseMat, new THREE.Vector3(cx + Math.sin(a) * 10.6, 2.6, cz + Math.cos(a) * 10.6), new THREE.Euler(0, a, 0), null, false, false);

      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.68, 0),
        new THREE.MeshPhysicalMaterial({
          color: off < 0 ? '#67e8f9' : '#f472b6',
          emissive: off < 0 ? '#22d3ee' : '#ec4899',
          emissiveIntensity: 1.2,
          roughness: 0.05, clearcoat: 1.0,
        })
      );
      gem.position.set(gx, 2.7, gz);
      this.scene.add(gem);
      this.animatedGems.push(gem);
    }

    this.circleColliders.push({ x: cx, z: cz, r: 13.0, maxY: 18, type: 'jewelry' });
    this.minimapShapes.push({ x: cx, z: cz, r: 13.0, kind: 'circle', tag: 'J' });
    this.jewelryZone = { x: cx + fx * 17.5, z: cz + fz * 17.5, radius: 6.5 };
  }

  /**
   * 6. OVAL-ENDED MULTI-LEVEL CONCRETE PARKING STRUCTURE (Angled along West Blvd, drivable roof deck!)
   */
  buildOvalParkingGarage() {
    const pg = this.parkingGarage;
    const cx = pg.x, cz = pg.z, rotY = pg.rotY;
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#8f969e', roughness: 0.86, normalMap: this.textures.sidewalkNormal });
    const tarmacMat = new THREE.MeshStandardMaterial({ color: '#323841', roughness: 0.88, normalMap: this.textures.roadNormal });
    const lineMat = new THREE.MeshStandardMaterial({ color: '#e5e9f0', roughness: 0.7 });
    const signMat = new THREE.MeshStandardMaterial({
      map: createSignTexture('P  METRO PARKING', '#1d4ed8', '#ffffff', '椭圆立体停车楼 · ROOF ACCESS', '#93c5fd'),
      roughness: 0.35,
    });

    const r = new THREE.Euler(0, rotY, 0);
    const toW = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyEuler(r).add(new THREE.Vector3(cx, 0, cz));

    // Rounded stadium/pill-shaped parking floor & roof deck (NO sharp boxy corners!)
    const pillShape = new THREE.Shape();
    pillShape.absarc(0, -9, 14, Math.PI, 0, true);
    pillShape.absarc(0, 9, 14, 0, Math.PI, true);
    pillShape.closePath();
    const deckGeo = new THREE.ExtrudeGeometry(pillShape, { depth: 0.65, bevelEnabled: false, curveSegments: 14 });
    deckGeo.rotateX(-Math.PI / 2);

    this.batcher.add(deckGeo, tarmacMat, toW(-4, 0.05, 0), r, null, false, true);
    this.batcher.add(deckGeo, concreteMat, toW(-4, pg.deckY - 0.6, 0), r, null, true, true);

    // Structural round concrete pillars
    for (const lx of [-13, -4, 5]) {
      for (const lz of [-12, 0, 12]) {
        this.batcher.add(new THREE.CylinderGeometry(0.55, 0.62, pg.deckY - 0.5, 8), concreteMat, toW(lx, (pg.deckY - 0.5) * 0.5, lz));
      }
    }

    // External Sloped Concrete Drive-Up Ramp on local East side (plx = 15, plz +17 -> -13)
    const rampLen = 30;
    const slopeLen = Math.hypot(rampLen, pg.deckY);
    const slopeAngle = Math.atan2(pg.deckY, rampLen);
    const rampDeck = new THREE.BoxGeometry(7.8, 0.58, slopeLen);
    rampDeck.rotateX(slopeAngle);
    this.batcher.add(rampDeck, concreteMat, toW(15.0, pg.deckY * 0.5 - 0.28, 2.0), r);
    const rampRail = new THREE.BoxGeometry(0.45, 0.95, slopeLen);
    rampRail.rotateX(slopeAngle);
    this.batcher.add(rampRail, concreteMat, toW(18.8, pg.deckY * 0.5 + 0.45, 2.0), r);

    // Painted parking bays on roof & ground
    for (let lz = -10; lz <= 10; lz += 4.2) {
      this.batcher.add(new THREE.BoxGeometry(5.0, 0.04, 0.16), lineMat, toW(-12, 0.72, lz), r, null, false, false);
      this.batcher.add(new THREE.BoxGeometry(5.0, 0.04, 0.16), lineMat, toW(-12, pg.deckY + 0.08, lz), r, null, false, false);
    }

    this.batcher.add(new THREE.BoxGeometry(10.8, 2.2, 0.35), signMat, toW(6, 7.6, 17.5), r, null, false, false);
    this.minimapShapes.push({ x: cx, z: cz, r: 19, kind: 'circle', tag: 'P' });
  }

  buildPayNSprayGarage() {
    const cx = this.resprayZone.x, cz = this.resprayZone.z;
    const rotY = -0.68; // Angled smoothly along the Southeast Midtown Promenade!
    const r = new THREE.Euler(0, rotY, 0);
    const toW = (lx, ly, lz) => new THREE.Vector3(lx, ly, lz).applyEuler(r).add(new THREE.Vector3(cx, 0, cz));

    const tarmacMat = new THREE.MeshStandardMaterial({ color: '#2e333b', roughness: 0.84, normalMap: this.textures.roadNormal });
    const wallMat = new THREE.MeshStandardMaterial({ color: '#202730', roughness: 0.44, metalness: 0.45 });
    const neonMat = new THREE.MeshStandardMaterial({ color: '#38d9c0', emissive: '#38d9c0', emissiveIntensity: 2.0, roughness: 0.18 });
    const signMat = new THREE.MeshStandardMaterial({
      map: createSignTexture("PAY 'N' SPRAY", '#111827', '#38d9c0', '翠湾涂装车厂 · 换漆 & 消星', '#38d9c0'),
      roughness: 0.3,
    });

    this.batcher.add(new THREE.CylinderGeometry(16.5, 16.8, 0.18, 24), tarmacMat, new THREE.Vector3(cx, 0.09, cz), null, null, false, true);
    this.batcher.add(new THREE.BoxGeometry(2.0, 6.2, 14.0), wallMat, toW(-6.8, 3.1, 0), r);
    this.batcher.add(new THREE.BoxGeometry(2.0, 6.2, 14.0), wallMat, toW(6.8, 3.1, 0), r);
    this.batcher.add(new THREE.BoxGeometry(16.4, 1.3, 15.2), wallMat, toW(0, 6.5, 0), r);
    this.batcher.add(new THREE.BoxGeometry(11.8, 2.1, 0.35), signMat, toW(0, 7.5, 7.8), r, null, false, false);
    this.batcher.add(new THREE.BoxGeometry(14.4, 0.32, 0.32), neonMat, toW(0, 5.9, 7.6), r, null, false, false);

    this.circleColliders.push(
      { x: toW(-6.8, 0, 0).x, z: toW(-6.8, 0, 0).z, r: 2.5, maxY: 7, type: 'garage' },
      { x: toW(6.8, 0, 0).x, z: toW(6.8, 0, 0).z, r: 2.5, maxY: 7, type: 'garage' }
    );
  }

  /**
   * 7. ORGANIC NON-BOX BUILDING GENERATION ACROSS ALL CURVED DISTRICTS!
   * Every building is oriented to its nearest curved street angle AND sculpted from
   * irregular non-rectangular footprints: Curved Crescents, Flatiron Wedges,
   * Hexagonal/Pentagonal Towers, Trapezoids, Chamfered L-Shapes, and Angled Coastal Homes!
   */
  buildOrganicIrregularBuildings() {
    const trimMat = new THREE.MeshStandardMaterial({ color: '#535c68', roughness: 0.5, metalness: 0.4 });
    const darkGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#182c3c', roughness: 0.08, metalness: 0.28, clearcoat: 1.0, emissive: '#ffdfaa', emissiveIntensity: 0.0,
    });
    this.nightEmissiveMats.push(darkGlassMat);

    const roofTileMats = ['#8f4a36', '#424e5c', '#6e4d3e'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 })
    );
    const houseWallMats = ['#eee8dc', '#dacbb8', '#cbd7dd', '#e6d0c0', '#d4dacc'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 })
    );
    const neonMats = ['#ff6b4a', '#38d9c0', '#f5a623', '#60a5fa'].map((c) => {
      const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.85, roughness: 0.2 });
      this.nightEmissiveMats.push(m);
      return m;
    });

    // Helper: get nearest curved avenue angle so buildings organically hug curved streets!
    const getNearestRoadAngle = (x, z) => {
      let best = queryClosestOnPolyline(this.ringHighwaySamples, x, z);
      const rb = queryClosestOnPolyline(this.roundaboutSamples, x, z);
      if (rb.dist < best.dist) best = rb;
      for (let i = 0; i < this.arterialRoads.length; i++) {
        const q = queryClosestOnPolyline(this.arterialRoads[i], x, z);
        if (q.dist < best.dist) best = q;
      }
      return best.sample ? Math.atan2(best.sample.tx, best.sample.tz) : this.rand() * Math.PI * 2;
    };

    // Sculpted Non-Rectangular Polygon Generators (all centered near origin!)
    const makeFlatironWedge = (r) => [
      [-r * 0.85, -r * 0.75], [r * 0.85, -r * 0.75], [r * 0.22, r * 0.95], [-r * 0.22, r * 0.95],
    ];
    const makeTrapezoid = (r) => [
      [-r * 0.95, -r * 0.65], [r * 0.82, -r * 0.82], [r * 0.92, r * 0.62], [-r * 0.65, r * 0.88],
    ];
    const makeChamferHex = (r) => {
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.15;
        const rad = r * (0.84 + (i % 2) * 0.16);
        pts.push([Math.cos(a) * rad, Math.sin(a) * rad]);
      }
      return pts;
    };
    const makeLPoly = (r) => [
      [-r * 0.95, -r * 0.92], [r * 0.95, -r * 0.92], [r * 0.95, -r * 0.12],
      [r * 0.08, -r * 0.12], [r * 0.08, r * 0.92], [-r * 0.95, r * 0.92],
    ];
    const makePentagon = (r) => {
      const pts = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        pts.push([Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95]);
      }
      return pts;
    };

    // Place ~95 organically varied, non-square buildings across the curved urban island!
    const candidates = [];
    // Generate organic jittered Poisson-like candidate points inside the Ring Highway
    for (let ring = 0; ring < 5; ring++) {
      const baseR = 54 + ring * 34;
      const count = 14 + ring * 9;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (this.rand() - 0.5) * 0.22;
        const radX = baseR * 1.06 + (this.rand() - 0.5) * 16;
        const radZ = baseR * 0.86 + (this.rand() - 0.5) * 16;
        candidates.push([Math.cos(ang) * radX, Math.sin(ang) * radZ + 12]);
      }
    }

    for (const [bx, bz] of candidates) {
      // Determine natural district zone
      const isWestSuburb = bx < -105 && bz < 125 && bz > -115;
      const isFinancial = bz < -12 && bx > -98 && bx < 168;
      const isBeachfront = bz > 118;

      const footR = isWestSuburb ? (6.8 + this.rand() * 2.5) : (isFinancial ? (10.5 + this.rand() * 5.2) : (8.2 + this.rand() * 4.5));
      if (!this._isSpotClear(bx, bz, footR)) continue;

      const rotY = getNearestRoadAngle(bx, bz) + (this.rand() - 0.5) * 0.18;
      const euler = new THREE.Euler(0, rotY, 0);

      if (isWestSuburb) {
        // ORGANIC SUBURBAN RESIDENTIAL HOMES (L-shaped, angled wings, pitched roofs, yards!)
        const wMat = houseWallMats[Math.floor(this.rand() * houseWallMats.length)];
        const rMat = roofTileMats[Math.floor(this.rand() * roofTileMats.length)];
        const h = 4.6 + (this.rand() < 0.45 ? 2.4 : 0);

        const shapePts = this.rand() < 0.55 ? makeLPoly(footR * 0.92) : makeTrapezoid(footR * 0.88);
        const houseGeo = createPolygonalBuildingGeo(shapePts, h);
        this.batcher.add(houseGeo, wMat, new THREE.Vector3(bx, 0.1, bz), euler);
        houseGeo.dispose();

        // Warm lit window wrap band
        const winGeo = createPolygonalBuildingGeo(shapePts, 1.35);
        this.batcher.add(winGeo, darkGlassMat, new THREE.Vector3(bx, 2.2, bz), euler, new THREE.Vector3(1.02, 1, 1.02), false, false);
        winGeo.dispose();

        // Sloped pyramidal/hex coastal tiled roof + brick chimney!
        const roofCone = new THREE.ConeGeometry(footR * 1.04, 2.8 + this.rand() * 1.1, this.rand() < 0.5 ? 5 : 6);
        this.batcher.add(roofCone, rMat, new THREE.Vector3(bx, h + 1.5, bz), euler);
        this.batcher.add(new THREE.BoxGeometry(0.85, 2.2, 0.85), roofTileMats[0], new THREE.Vector3(bx + 1.5, h + 2.4, bz - 1.2), euler, null, false, false);

        this.circleColliders.push({ x: bx, z: bz, r: footR * 0.92, maxY: h + 4, type: 'house' });
        this.minimapShapes.push({ x: bx, z: bz, r: footR * 0.85, kind: 'poly', rot: rotY, pts: shapePts });
        if (this.rand() < 0.72) this.extraTreeSpots.push([bx + (this.rand() - 0.5) * 14, bz + (this.rand() - 0.5) * 14]);
      } else if (isFinancial) {
        // ICONIC NON-RECTANGULAR FINANCIAL SKYSCRAPERS (Crescent, Flatiron Wedge, Hex, Elliptical Sail!)
        const styleRoll = this.rand();
        const matIdx = [0, 1, 2, 6][Math.floor(this.rand() * 4)];
        const h = 34 + Math.max(0, fbm2D(bx * 0.015, bz * 0.015, 3) + 0.5) * 44 + this.rand() * 24;

        if (styleRoll < 0.28) {
          // Curved Crescent Glass Skyscraper!
          const crGeo = createCurvedCrescentBuildingGeo(footR * 1.15, footR * 0.58, 1.75 + this.rand() * 0.6, h);
          this.batcher.add(crGeo, this.facadeMats[matIdx], new THREE.Vector3(bx, 0.1, bz), euler);
          crGeo.dispose();
          // Glass crown fin
          const crTop = createCurvedCrescentBuildingGeo(footR * 0.98, footR * 0.68, 1.4, 7.5);
          this.batcher.add(crTop, darkGlassMat, new THREE.Vector3(bx, h + 0.1, bz), euler);
          crTop.dispose();
          this.minimapShapes.push({ x: bx, z: bz, r: footR, kind: 'circle' });
        } else if (styleRoll < 0.56) {
          // Iconic Flatiron Wedge Skyscraper with Stepped Glass Spire!
          const pts = makeFlatironWedge(footR);
          const wGeo = createPolygonalBuildingGeo(pts, h);
          this.batcher.add(wGeo, this.facadeMats[matIdx], new THREE.Vector3(bx, 0.1, bz), euler);
          wGeo.dispose();
          const crown = createPolygonalBuildingGeo(makeFlatironWedge(footR * 0.68), 11);
          this.batcher.add(crown, darkGlassMat, new THREE.Vector3(bx, h + 0.1, bz), euler);
          crown.dispose();
          this.minimapShapes.push({ x: bx, z: bz, r: footR, kind: 'poly', rot: rotY, pts });
        } else if (styleRoll < 0.80) {
          // Sculpted Tapered Elliptical / Cylindrical Sail Tower!
          const cyl = new THREE.CylinderGeometry(footR * 0.72, footR * 0.96, h, 18);
          cyl.scale(1.22, 1, 0.78);
          this.batcher.add(cyl, this.facadeMats[matIdx], new THREE.Vector3(bx, h * 0.5 + 0.1, bz), euler);
          const cap = new THREE.CylinderGeometry(footR * 0.25, footR * 0.72, 12, 18);
          cap.scale(1.22, 1, 0.78);
          this.batcher.add(cap, darkGlassMat, new THREE.Vector3(bx, h + 6.0, bz), euler);
          this.minimapShapes.push({ x: bx, z: bz, r: footR * 0.95, kind: 'circle' });
        } else {
          // Chamfered Hexagonal Stepped Tower!
          const pts = makeChamferHex(footR);
          const hexGeo = createPolygonalBuildingGeo(pts, h * 0.72);
          this.batcher.add(hexGeo, this.facadeMats[matIdx], new THREE.Vector3(bx, 0.1, bz), euler);
          hexGeo.dispose();
          const hexTop = createPolygonalBuildingGeo(makeChamferHex(footR * 0.70), h * 0.36);
          this.batcher.add(hexTop, this.facadeMats[matIdx], new THREE.Vector3(bx, h * 0.72 + 0.1, bz), euler);
          hexTop.dispose();
          this.minimapShapes.push({ x: bx, z: bz, r: footR, kind: 'poly', rot: rotY, pts });
        }

        this.circleColliders.push({ x: bx, z: bz, r: footR * 0.92, maxY: h + 14, type: 'building' });
      } else {
        // MIDTOWN & BEACHFRONT IRREGULAR POLYGON COMMERCIAL / RESORT BUILDINGS!
        const matIdx = isBeachfront ? [3, 4, 7][Math.floor(this.rand() * 3)] : [1, 3, 4, 5, 7][Math.floor(this.rand() * 5)];
        const h = (isBeachfront ? 10 : 12) + this.rand() * 18;
        const pick = this.rand();
        let pts;
        if (pick < 0.28) pts = makeLPoly(footR);
        else if (pick < 0.56) pts = makeTrapezoid(footR);
        else if (pick < 0.80) pts = makePentagon(footR);
        else pts = makeFlatironWedge(footR);

        const bGeo = createPolygonalBuildingGeo(pts, h);
        this.batcher.add(bGeo, this.facadeMats[matIdx], new THREE.Vector3(bx, 0.1, bz), euler);
        bGeo.dispose();

        // Varied architectural crowns: pitched Parisian roof, rooftop terrace, or glowing neon sign!
        if (this.rand() < 0.36 && h < 20) {
          const roofCone = new THREE.ConeGeometry(footR * 0.95, 3.2, 5);
          this.batcher.add(roofCone, roofTileMats[Math.floor(this.rand() * roofTileMats.length)], new THREE.Vector3(bx, h + 1.65, bz), euler);
        } else {
          // Asymmetric rooftop penthouse / trim
          const pent = createPolygonalBuildingGeo(makePentagon(footR * 0.45), 2.8);
          this.batcher.add(pent, trimMat, new THREE.Vector3(bx, h + 0.1, bz), euler, null, false, true);
          pent.dispose();
        }
        if (this.rand() < 0.42) {
          this.batcher.add(
            new THREE.BoxGeometry(footR * 0.9, 0.72, 0.24),
            neonMats[Math.floor(this.rand() * neonMats.length)],
            new THREE.Vector3(bx, 4.4, bz),
            euler, null, false, false
          );
        }

        this.circleColliders.push({ x: bx, z: bz, r: footR * 0.90, maxY: h + 3, type: 'building' });
        this.minimapShapes.push({ x: bx, z: bz, r: footR, kind: 'poly', rot: rotY, pts });
      }
    }
  }

  buildBeachAndPier() {
    const p = this.pierBounds;
    const deckLen = p.endZ - (p.startZ + 6);
    const deckMat = new THREE.MeshStandardMaterial({
      map: this.textures.woodPier, normalMap: this.textures.woodPierNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.82,
    });
    this.batcher.add(new THREE.BoxGeometry(15, 0.55, deckLen), deckMat, new THREE.Vector3(0, p.deckY - 0.275, (p.startZ + 6 + p.endZ) * 0.5), null, null, true, true);
    this.batcher.add(new THREE.BoxGeometry(15, 0.45, 10.5), deckMat, new THREE.Vector3(0, p.deckY * 0.5 - 0.15, p.startZ + 1), new THREE.Euler(-Math.atan2(p.deckY, 10), 0, 0), null, false, true);

    const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#4d3a28', roughness: 0.9 });
    const pilingGeo = new THREE.CylinderGeometry(0.32, 0.38, 8.2, 7);
    const railPostGeo = new THREE.BoxGeometry(0.18, 1.15, 0.18);
    for (let z = p.startZ + 8; z <= p.endZ - 2; z += 9) {
      for (const sx of [-6.4, 6.4]) this.batcher.add(pilingGeo, darkWoodMat, new THREE.Vector3(sx, p.deckY - 4.1, z), null, null, false, false);
    }
    for (let z = p.startZ + 8; z <= p.endZ - 24; z += 4.2) {
      for (const sx of [-7.1, 7.1]) this.batcher.add(railPostGeo, darkWoodMat, new THREE.Vector3(sx, p.deckY + 0.55, z), null, null, false, false);
    }
    for (const sx of [-7.1, 7.1]) {
      this.batcher.add(new THREE.BoxGeometry(0.14, 0.12, 62), darkWoodMat, new THREE.Vector3(sx, p.deckY + 1.08, p.startZ + 38), null, null, false, false);
      this.batcher.add(new THREE.BoxGeometry(0.1, 0.08, 62), darkWoodMat, new THREE.Vector3(sx, p.deckY + 0.62, p.startZ + 38), null, null, false, false);
    }

    const umbPoleMat = new THREE.MeshStandardMaterial({ color: '#dce2e8', metalness: 0.5, roughness: 0.35 });
    const umbMats = ['#d94a38', '#1d86a8', '#e5a324', '#2d936c'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75 }));
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.5, 6);
    const canopyGeo = new THREE.ConeGeometry(2.15, 0.72, 10);
    for (let i = 0; i < 18; i++) {
      const ux = (i < 9 ? -148 + i * 16 : 22 + (i - 9) * 16) + (this.rand() - 0.5) * 10;
      const uz = 204 + this.rand() * 18;
      const uy = getTerrainHeight(ux, uz);
      if (uy < -0.6) continue;
      this.batcher.add(poleGeo, umbPoleMat, new THREE.Vector3(ux, uy + 1.25, uz), null, null, false, false);
      this.batcher.add(canopyGeo, umbMats[i % umbMats.length], new THREE.Vector3(ux, uy + 2.5, uz), null, null, true, false);
    }

    const lgX = -48, lgZ = 212, lgY = getTerrainHeight(lgX, lgZ);
    const lgMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.6 });
    const lgRoofMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.55 });
    this.batcher.add(new THREE.BoxGeometry(3.2, 2.4, 3.2), lgMat, new THREE.Vector3(lgX, lgY + 3.6, lgZ), new THREE.Euler(0, 0.24, 0));
    this.batcher.add(new THREE.ConeGeometry(2.8, 1.1, 4), lgRoofMat, new THREE.Vector3(lgX, lgY + 5.3, lgZ), new THREE.Euler(0, 0.24 + Math.PI / 4, 0));
    for (const sx of [-1.2, 1.2]) {
      for (const sz of [-1.2, 1.2]) {
        this.batcher.add(new THREE.CylinderGeometry(0.1, 0.12, 2.8, 6), darkWoodMat, new THREE.Vector3(lgX + sx, lgY + 1.2, lgZ + sz), null, null, false, false);
      }
    }
  }

  buildVerdantHillsLandmarks() {
    const signMat = new THREE.MeshStandardMaterial({
      color: '#f5f7fa', roughness: 0.45, metalness: 0.1, emissive: '#ffebb8', emissiveIntensity: 0.15,
    });
    this.nightEmissiveMats.push(signMat);

    const glyphs = {
      V: [[0, 1, 0.5, 0], [1, 1, 0.5, 0]],
      E: [[0.1, 0, 0.1, 1], [0.1, 1, 0.9, 1], [0.1, 0.52, 0.75, 0.52], [0.1, 0, 0.9, 0]],
      R: [[0.1, 0, 0.1, 1], [0.1, 1, 0.8, 1], [0.8, 1, 0.8, 0.55], [0.1, 0.55, 0.8, 0.55], [0.45, 0.55, 0.9, 0]],
      D: [[0.1, 0, 0.1, 1], [0.1, 1, 0.68, 0.92], [0.68, 0.92, 0.88, 0.5], [0.88, 0.5, 0.68, 0.08], [0.68, 0.08, 0.1, 0]],
      A: [[0, 0, 0.5, 1], [1, 0, 0.5, 1], [0.22, 0.36, 0.78, 0.36]],
      N: [[0.1, 0, 0.1, 1], [0.1, 1, 0.9, 0], [0.9, 0, 0.9, 1]],
      T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
    };
    const word = 'VERDANT';
    const baseZ = -246;
    const letterW = 6.8, letterH = 11.2, spacing = 9.8;
    const startX = -((word.length - 1) * spacing) * 0.5;
    for (let i = 0; i < word.length; i++) {
      const cx = startX + i * spacing;
      const cy = getTerrainHeight(cx, baseZ) + 0.5;
      for (const [x1, y1, x2, y2] of glyphs[word[i]]) {
        const dx = (x2 - x1) * letterW;
        const dy = (y2 - y1) * letterH;
        const len = Math.hypot(dx, dy);
        this.batcher.add(
          new THREE.BoxGeometry(1.35, len + 0.6, 0.95), signMat,
          new THREE.Vector3(cx + ((x1 + x2) * 0.5 - 0.5) * letterW, cy + ((y1 + y2) * 0.5) * letterH, baseZ),
          new THREE.Euler(0, 0, Math.atan2(dy, dx) - Math.PI * 0.5), null, false, false
        );
      }
    }

    // Coastal Cliff Lighthouse on the Western Sea Bluff!
    const lhX = -268, lhZ = 95, lhY = getTerrainHeight(lhX, lhZ);
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.55 });
    const redMat = new THREE.MeshStandardMaterial({ color: '#c82829', roughness: 0.55 });
    const beaconMat = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fde047', emissiveIntensity: 2.5 });
    this.batcher.add(new THREE.CylinderGeometry(2.1, 3.2, 16, 14), whiteMat, new THREE.Vector3(lhX, lhY + 8, lhZ));
    this.batcher.add(new THREE.CylinderGeometry(2.4, 2.7, 4.2, 14), redMat, new THREE.Vector3(lhX, lhY + 9.5, lhZ));
    this.batcher.add(new THREE.CylinderGeometry(1.8, 1.8, 2.6, 12), beaconMat, new THREE.Vector3(lhX, lhY + 17.2, lhZ), null, null, false, false);
    this.batcher.add(new THREE.ConeGeometry(2.3, 2.2, 12), redMat, new THREE.Vector3(lhX, lhY + 19.6, lhZ));

    // Curved Ocean-View Hillside Luxury Villas
    const villaWall = new THREE.MeshStandardMaterial({ color: '#eeeae2', roughness: 0.72 });
    const roofTileMat = new THREE.MeshStandardMaterial({ color: '#a85239', roughness: 0.78 });
    const poolMat = new THREE.MeshPhysicalMaterial({ color: '#22c1d6', roughness: 0.08, clearcoat: 1.0 });
    const villaGlass = new THREE.MeshPhysicalMaterial({
      color: '#1b3447', roughness: 0.08, metalness: 0.3, clearcoat: 1.0, emissive: '#ffdca0', emissiveIntensity: 0.0,
    });
    this.nightEmissiveMats.push(villaGlass);

    const villaSpots = [[-96, -196, 0.35], [-48, -212, -0.22], [76, -198, -0.38], [126, -206, 0.25], [258, -42, -0.52]];
    for (const [vx, vz, rotY] of villaSpots) {
      const vy = getTerrainHeight(vx, vz);
      if (vy < 1.5) continue;
      const r = new THREE.Euler(0, rotY, 0);
      this.batcher.add(new THREE.CylinderGeometry(8.5, 9.2, 6.0, 7), villaWall, new THREE.Vector3(vx, vy + 2.8, vz), r);
      this.batcher.add(new THREE.CylinderGeometry(8.7, 8.7, 2.8, 7), villaGlass, new THREE.Vector3(vx, vy + 3.4, vz), r, null, false, false);
      this.batcher.add(new THREE.ConeGeometry(10.2, 3.2, 7), roofTileMat, new THREE.Vector3(vx, vy + 7.2, vz), r);
      this.batcher.add(new THREE.CylinderGeometry(6.8, 7.2, 0.8, 16), poolMat, new THREE.Vector3(vx, vy + 0.6, vz + 9.2), null, null, false, false);
      this.circleColliders.push({ x: vx, z: vz, r: 9.2, maxY: vy + 9, type: 'villa' });
    }
  }

  buildStuntRamps() {
    const rampSpecs = [
      { x: 0, z: 276, yaw: 0, width: 7.5, length: 14, height: 4.2 },
      { x: -108, z: 8, yaw: -1.3, width: 6.5, length: 11, height: 2.8, elevatedY: 6.2 },
      { x: 14, z: -222, yaw: 0, width: 9.0, length: 16, height: 4.5 },
      { x: 148, z: 138, yaw: -0.75, width: 7.0, length: 13, height: 3.5 },
    ];

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#3b424c', roughness: 0.65, metalness: 0.3, normalMap: this.textures.roadNormal });
    const stripeMat = new THREE.MeshStandardMaterial({ color: '#f5a623', emissive: '#f5a623', emissiveIntensity: 0.75, roughness: 0.35 });

    for (const s of rampSpecs) {
      const baseY = s.elevatedY !== undefined ? s.elevatedY : this.getGroundHeight(s.x, s.z);
      this.ramps.push({ ...s, baseY });

      const shape = new THREE.Shape();
      shape.moveTo(-s.length * 0.5, 0);
      shape.lineTo(s.length * 0.5, 0);
      shape.lineTo(s.length * 0.5, s.height);
      shape.closePath();

      const extrudeGeo = new THREE.ExtrudeGeometry(shape, { depth: s.width, bevelEnabled: false });
      extrudeGeo.translate(0, 0, -s.width * 0.5);
      extrudeGeo.rotateY(-Math.PI / 2);
      this.batcher.add(extrudeGeo, bodyMat, new THREE.Vector3(s.x, baseY, s.z), new THREE.Euler(0, s.yaw, 0));

      const slopeLen = Math.hypot(s.length, s.height);
      const slopeAngle = Math.atan2(s.height, s.length);
      for (const side of [-1, 1]) {
        const rail = new THREE.BoxGeometry(0.28, 0.24, slopeLen);
        rail.rotateX(-slopeAngle);
        rail.translate(side * (s.width * 0.48), s.height * 0.5 + 0.14, 0);
        this.batcher.add(rail, stripeMat, new THREE.Vector3(s.x, baseY, s.z), new THREE.Euler(0, s.yaw, 0), null, false, false);
      }
    }
  }

  buildStreetFurnitureInstanced() {
    // 1. Organically Curved Coastal Palm Groves lining the Ring Freeway & Beachfront!
    const palmPositions = [];
    for (let i = 0; i < this.ringHighwaySamples.length; i += 3) {
      const s = this.ringHighwaySamples[i];
      if (s.z < 50 && this.rand() < 0.45) continue;
      if (Math.abs(s.x) < 12 && s.z > 170) continue;
      const side = s.z > 120 ? 12.2 : 11.4;
      const px = s.x + s.nx * side + (this.rand() - 0.5) * 3.5;
      const pz = s.z + s.nz * side + (this.rand() - 0.5) * 3.5;
      if (getTerrainHeight(px, pz) > -0.4) palmPositions.push([px, pz]);
    }
    // Roundabout outer palm accents
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.15;
      palmPositions.push([this.plazaCenter.x + Math.cos(a) * 26.2, this.plazaCenter.z + Math.sin(a) * 26.2]);
    }

    const { geo: curvedTrunkGeo, tip: trunkTip } = createCurvedPalmTrunkGeo();
    const palmBarkMat = new THREE.MeshStandardMaterial({
      map: this.textures.palmBark, normalMap: this.textures.palmBarkNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.92,
    });
    const palmTrunks = new THREE.InstancedMesh(curvedTrunkGeo, palmBarkMat, palmPositions.length);
    palmTrunks.castShadow = true;

    const frondGeo = createArchedPalmFrondGeo();
    const frondMat = new THREE.MeshStandardMaterial({
      map: this.textures.palmFrond, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 0.72,
    });
    const frondsPerPalm = 10;
    const palmFronds = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length * frondsPerPalm);
    palmFronds.castShadow = true;

    const dummy = new THREE.Object3D();
    const tipWorld = new THREE.Vector3();
    let fIdx = 0;

    palmPositions.forEach(([px, pz], i) => {
      const py = getTerrainHeight(px, pz);
      const scale = 0.78 + this.rand() * 0.45;
      const yaw = this.rand() * Math.PI * 2;
      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      palmTrunks.setMatrixAt(i, dummy.matrix);

      tipWorld.copy(trunkTip).multiplyScalar(scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      tipWorld.x += px; tipWorld.y += py - 0.15; tipWorld.z += pz;

      for (let f = 0; f < frondsPerPalm; f++) {
        const tierTilt = f < 5 ? -0.18 : 0.22;
        const fYaw = (f / frondsPerPalm) * Math.PI * 2 + yaw + (f % 2) * 0.25;
        dummy.position.copy(tipWorld);
        dummy.rotation.set(tierTilt, fYaw, 0, 'YXZ');
        const fSc = scale * (0.86 + (f % 3) * 0.12);
        dummy.scale.set(fSc, fSc, fSc);
        dummy.updateMatrix();
        palmFronds.setMatrixAt(fIdx++, dummy.matrix);
      }
    });
    this.scene.add(palmTrunks, palmFronds);

    // 2. Organic Multi-Cluster Trees in Plazas, Suburban Yards & Island Hills
    const parkTrees = [...this.extraTreeSpots];
    for (let i = 0; i < 62; i++) {
      const angle = this.rand() * Math.PI * 2;
      const radial = 0.75 + this.rand() * 0.17;
      const tx = Math.cos(angle) * 310 * radial;
      const tz = Math.sin(angle) * 260 * radial - 6;
      if (getTerrainHeight(tx, tz) < 1.5) continue;
      if (fbm2D(tx * 0.02, tz * 0.02, 2) < -0.22) continue;
      parkTrees.push([tx, tz]);
    }

    const pTrunkGeo = new THREE.CylinderGeometry(0.18, 0.36, 4.4, 7);
    pTrunkGeo.translate(0, 2.2, 0);
    const pCrownGeo = new THREE.IcosahedronGeometry(2.05, 1);
    const cp = pCrownGeo.attributes.position;
    for (let i = 0; i < cp.count; i++) {
      const vx = cp.getX(i), vy = cp.getY(i), vz = cp.getZ(i);
      const n = 0.82 + 0.34 * Math.abs(fbm2D(vx * 1.1, vz * 1.1 + vy, 2));
      cp.setXYZ(i, vx * n, vy * n * 0.86, vz * n);
    }
    pCrownGeo.computeVertexNormals();
    const pCrownMat = new THREE.MeshStandardMaterial({ color: '#346431', roughness: 0.88, normalMap: this.textures.terrainNormal });

    const pTrunks = new THREE.InstancedMesh(pTrunkGeo, palmBarkMat, parkTrees.length);
    const pCrowns = new THREE.InstancedMesh(pCrownGeo, pCrownMat, parkTrees.length * 4);
    pCrowns.castShadow = true;

    const clusterOffsets = [
      [0, 5.2, 0, 1.15], [1.25, 4.2, 0.85, 0.88], [-1.2, 4.3, 0.75, 0.85], [0.15, 4.1, -1.25, 0.92],
    ];
    let cIdx = 0;
    parkTrees.forEach(([tx, tz], i) => {
      const ty = getTerrainHeight(tx, tz);
      const sc = 0.70 + this.rand() * 0.58;
      const rotY = this.rand() * Math.PI * 2;
      dummy.position.set(tx, ty, tz);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pTrunks.setMatrixAt(i, dummy.matrix);

      for (const [ox, oy, oz, cSc] of clusterOffsets) {
        const rx = ox * Math.cos(rotY) - oz * Math.sin(rotY);
        const rz = ox * Math.sin(rotY) + oz * Math.cos(rotY);
        dummy.position.set(tx + rx * sc, ty + oy * sc, tz + rz * sc);
        dummy.scale.set(sc * cSc, sc * cSc * 0.82, sc * cSc);
        dummy.updateMatrix();
        pCrowns.setMatrixAt(cIdx++, dummy.matrix);
      }
    });
    this.scene.add(pTrunks, pCrowns);

    // 3. Curved Cobra-Head Streetlamps following the Curved Ring Highway, Viaduct & Roundabout!
    const lampSpots = [];
    for (let i = 0; i < this.ringHighwaySamples.length; i += 6) {
      const s = this.ringHighwaySamples[i];
      const rot = Math.atan2(-s.nz, -s.nx);
      lampSpots.push([s.x + s.nx * 9.8, 0, s.z + s.nz * 9.8, rot]);
    }
    for (let i = 10; i <= 74; i += 8) {
      const s = this.viaductSamples[i];
      const rot = Math.atan2(-s.nz, -s.nx);
      lampSpots.push([s.x + s.nx * 7.4, s.y, s.z + s.nz * 7.4, rot]);
    }
    for (let i = 0; i < this.roundaboutSamples.length; i += 9) {
      const s = this.roundaboutSamples[i];
      const rot = Math.atan2(s.nz, s.nx);
      lampSpots.push([s.x - s.nx * 7.4, 0, s.z - s.nz * 7.4, rot]);
    }

    const cobraGeo = createCobraLampGeo();
    const poleMat = new THREE.MeshStandardMaterial({ color: '#39414c', metalness: 0.7, roughness: 0.32 });
    const polesInst = new THREE.InstancedMesh(cobraGeo, poleMat, lampSpots.length);

    const fixtureGeo = new THREE.BoxGeometry(0.92, 0.16, 0.36);
    const bulbMat = new THREE.MeshStandardMaterial({ color: '#fff6de', emissive: '#ffd285', emissiveIntensity: 0.0 });
    this.nightEmissiveMats.push(bulbMat);
    const bulbsInst = new THREE.InstancedMesh(fixtureGeo, bulbMat, lampSpots.length);

    const haloMat = new THREE.SpriteMaterial({
      map: this.textures.glow, color: '#ffca7a', transparent: true, opacity: 0.0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.lampHaloMat = haloMat;

    lampSpots.forEach(([lx, baseY, lz, rot], i) => {
      const ly = baseY > 0 ? baseY : this.getGroundHeight(lx, lz);
      dummy.position.set(lx, ly, lz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      polesInst.setMatrixAt(i, dummy.matrix);

      const bx = lx + Math.cos(rot) * 2.25;
      const bz = lz - Math.sin(rot) * 2.25;
      dummy.position.set(bx, ly + 7.9, bz);
      dummy.updateMatrix();
      bulbsInst.setMatrixAt(i, dummy.matrix);

      if (i % 3 === 0) {
        const sp = new THREE.Sprite(haloMat);
        sp.position.set(bx, ly + 7.65, bz);
        sp.scale.set(9.5, 9.5, 1);
        this.scene.add(sp);
      }
    });
    this.scene.add(polesInst, bulbsInst);
  }

  buildDestructibleProps() {
    const hydrantGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.95, 8);
    const hydrantMat = new THREE.MeshStandardMaterial({ color: '#d93829', roughness: 0.36, metalness: 0.35 });
    const coneGeo = new THREE.ConeGeometry(0.26, 0.78, 8);
    const coneMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.55 });
    const crateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const crateMat = new THREE.MeshStandardMaterial({ color: '#a67c52', roughness: 0.85, normalMap: this.textures.woodPierNormal });

    const spawnProp = (type, x, z) => {
      const y = this.getGroundHeight(x, z);
      const mesh = new THREE.Mesh(
        type === 'hydrant' ? hydrantGeo : (type === 'cone' ? coneGeo : crateGeo),
        type === 'hydrant' ? hydrantMat : (type === 'cone' ? coneMat : crateMat)
      );
      mesh.position.set(x, y + (type === 'hydrant' ? 0.5 : (type === 'cone' ? 0.39 : 0.48)), z);
      this.scene.add(mesh);

      this.destructibles.push({
        type, mesh, origin: mesh.position.clone(),
        vel: new THREE.Vector3(), angVel: new THREE.Vector3(),
        knocked: false, waterTimer: 0, respawnTimer: 0,
      });
    };

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      spawnProp('hydrant', this.plazaCenter.x + Math.cos(a) * 44, this.plazaCenter.z + Math.sin(a) * 44);
    }
    for (let i = 0; i < 10; i++) spawnProp('cone', -28 + i * 6.2, 178);
    for (let i = 0; i < 6; i++) spawnProp('crate', (i % 2 === 0 ? -5.2 : 5.2), 226 + i * 8);
  }

  buildInteractiveBeaconsAndCash() {
    const ringGeo = new THREE.RingGeometry(2.4, 3.1, 32);
    ringGeo.rotateX(-Math.PI / 2);

    this.resprayRing = new THREE.Mesh(
      ringGeo, new THREE.MeshBasicMaterial({ color: '#38d9c0', side: THREE.DoubleSide, transparent: true, opacity: 0.78 })
    );
    this.resprayRing.position.set(this.resprayZone.x, 0.25, this.resprayZone.z);
    this.scene.add(this.resprayRing);

    this.bankRing = new THREE.Mesh(
      ringGeo, new THREE.MeshBasicMaterial({ color: '#f5c24b', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.bankRing.position.set(this.bankZone.x, 0.25, this.bankZone.z);
    this.scene.add(this.bankRing);

    this.jewelryRing = new THREE.Mesh(
      ringGeo, new THREE.MeshBasicMaterial({ color: '#f472b6', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.jewelryRing.position.set(this.jewelryZone.x, 0.25, this.jewelryZone.z);
    this.scene.add(this.jewelryRing);

    this.raceBeacon = new THREE.Mesh(
      new THREE.CylinderGeometry(3.6, 3.6, 8.5, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: '#f5a623', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false })
    );
    this.raceBeacon.position.set(this.raceStartZone.x, 4.3, this.raceStartZone.z);
    this.scene.add(this.raceBeacon);

    const midViaduct = this.viaductSamples[42];
    const cashSpots = [
      [0, 32], [14, -236], [0, 260], [midViaduct.x, midViaduct.z, 10], [-104, 12, 7],
      [-150, 162], [154, 158], [212, 18], [-212, 28], [-260, 95],
    ];
    const cashGeo = new THREE.BoxGeometry(0.95, 0.65, 0.35);
    const cashMat = new THREE.MeshStandardMaterial({
      color: '#5ce08a', emissive: '#22c55e', emissiveIntensity: 0.7, roughness: 0.25, metalness: 0.6,
    });

    for (const spot of cashSpots) {
      const [cx, cz, hintY = 0] = spot;
      const cy = this.getGroundHeight(cx, cz, hintY) + 1.3;
      const mesh = new THREE.Mesh(cashGeo, cashMat);
      mesh.position.set(cx, cy, cz);
      this.scene.add(mesh);
      this.cashPickups.push({ mesh, x: cx, y: cy, z: cz, collected: false, value: 500 });
    }
  }

  update(dt, elapsed, nightFactor, emitWaterJet) {
    const winGlow = THREE.MathUtils.smoothstep(nightFactor, 0.25, 0.85);
    for (let i = 0; i < this.nightEmissiveMats.length; i++) {
      this.nightEmissiveMats[i].emissiveIntensity = winGlow * 1.15;
    }
    if (this.lampHaloMat) this.lampHaloMat.opacity = winGlow * 0.74;

    const pulse = 1 + Math.sin(elapsed * 3.2) * 0.06;
    if (this.raceBeacon) this.raceBeacon.rotation.y = elapsed * 0.7;
    if (this.resprayRing) this.resprayRing.scale.set(pulse, pulse, 1);
    if (this.bankRing) this.bankRing.scale.set(pulse, pulse, 1);
    if (this.jewelryRing) this.jewelryRing.scale.set(pulse, pulse, 1);

    for (let i = 0; i < this.animatedGems.length; i++) {
      this.animatedGems[i].rotation.y = elapsed * 1.8 + i;
      this.animatedGems[i].position.y = 2.7 + Math.sin(elapsed * 2.5 + i) * 0.14;
    }

    for (let i = 0; i < this.cashPickups.length; i++) {
      const cp = this.cashPickups[i];
      if (!cp.collected) {
        cp.mesh.rotation.y = elapsed * 2.1 + i;
        cp.mesh.position.y = cp.y + Math.sin(elapsed * 2.8 + i) * 0.22;
      }
    }

    for (let i = 0; i < this.destructibles.length; i++) {
      const p = this.destructibles[i];
      if (!p.knocked) continue;
      p.respawnTimer -= dt;
      if (p.waterTimer > 0) {
        p.waterTimer -= dt;
        if (emitWaterJet && Math.random() < 0.75) emitWaterJet(p.origin.x, p.origin.y, p.origin.z);
      }
      if (p.respawnTimer <= 0) {
        p.knocked = false;
        p.mesh.position.copy(p.origin);
        p.mesh.rotation.set(0, 0, 0);
        p.vel.set(0, 0, 0);
        p.angVel.set(0, 0, 0);
        continue;
      }
      p.vel.y -= 24 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;

      const gy = this.getGroundHeight(p.mesh.position.x, p.mesh.position.z, p.mesh.position.y) + 0.35;
      if (p.mesh.position.y < gy) {
        p.mesh.position.y = gy;
        p.vel.y *= -0.35;
        p.vel.x *= 0.82;
        p.vel.z *= 0.82;
        p.angVel.multiplyScalar(0.8);
      }
    }
  }
}
