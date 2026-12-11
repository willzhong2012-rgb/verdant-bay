import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const VEHICLE_SPECS = {
  supercar: {
    name: 'Apex GT',
    width: 2.04,
    length: 4.58,
    wheelRadius: 0.37,
    wheelWidth: 0.30,
    wheelBase: 2.74,
    trackWidth: 1.88,
    groundClearance: 0.22,
    roofHeight: 1.24,
    maxSpeed: 55,
    accel: 30,
    brake: 43,
    steerRate: 2.55,
    grip: 9.4,
    driftGrip: 2.6,
    hasSpoiler: true,
    defaultColors: ['#c81d25', '#f59e0b', '#e2e8f0', '#0284c7', '#10b981'],
  },
  suv: {
    name: 'Vanguard X',
    width: 2.08,
    length: 4.68,
    wheelRadius: 0.44,
    wheelWidth: 0.32,
    wheelBase: 2.86,
    trackWidth: 1.92,
    groundClearance: 0.36,
    roofHeight: 1.82,
    maxSpeed: 40,
    accel: 21,
    brake: 35,
    steerRate: 2.25,
    grip: 8.6,
    driftGrip: 3.1,
    hasRoofRack: true,
    defaultColors: ['#1e293b', '#3f4f42', '#e5e7eb', '#3b332b', '#7c2d12'],
  },
  sedan: {
    name: 'Solis S',
    width: 1.92,
    length: 4.52,
    wheelRadius: 0.36,
    wheelWidth: 0.26,
    wheelBase: 2.72,
    trackWidth: 1.76,
    groundClearance: 0.26,
    roofHeight: 1.44,
    maxSpeed: 43,
    accel: 22,
    brake: 36,
    steerRate: 2.4,
    grip: 8.7,
    driftGrip: 2.8,
    defaultColors: ['#cbd5e1', '#334155', '#1e40af', '#991b1b', '#0f766e', '#475569'],
  },
  police: {
    name: 'Interceptor',
    width: 1.96,
    length: 4.60,
    wheelRadius: 0.37,
    wheelWidth: 0.27,
    wheelBase: 2.76,
    trackWidth: 1.82,
    groundClearance: 0.28,
    roofHeight: 1.46,
    maxSpeed: 49,
    accel: 26,
    brake: 41,
    steerRate: 2.5,
    grip: 9.1,
    driftGrip: 2.8,
    isPolice: true,
    defaultColors: ['#141820'],
  },
  taxi: {
    name: 'Metro Cab',
    width: 1.92,
    length: 4.52,
    wheelRadius: 0.36,
    wheelWidth: 0.26,
    wheelBase: 2.72,
    trackWidth: 1.76,
    groundClearance: 0.26,
    roofHeight: 1.44,
    maxSpeed: 40,
    accel: 20,
    brake: 35,
    steerRate: 2.4,
    grip: 8.6,
    driftGrip: 2.9,
    isTaxi: true,
    defaultColors: ['#eab308'],
  },
};

const matRubber = new THREE.MeshStandardMaterial({ color: '#17191d', roughness: 0.88, metalness: 0.06 });
const matAlloy = new THREE.MeshStandardMaterial({ color: '#d8dfe8', roughness: 0.20, metalness: 0.92 });
const matCarbon = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.48, metalness: 0.35 });
const matChrome = new THREE.MeshStandardMaterial({ color: '#e5e9f0', roughness: 0.14, metalness: 0.96 });
const matGlass = new THREE.MeshPhysicalMaterial({
  color: '#0c151e',
  roughness: 0.05,
  metalness: 0.18,
  clearcoat: 1.0,
  clearcoatRoughness: 0.04,
  envMapIntensity: 1.45,
});
const matPoliceWhite = new THREE.MeshPhysicalMaterial({
  color: '#f1f5f9',
  roughness: 0.2,
  metalness: 0.15,
  clearcoat: 1.0,
  clearcoatRoughness: 0.08,
});

function prepMerge(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz)
  );
  g.applyMatrix4(m);
  return g;
}

// Pre-merged single-draw-call 5-spoke concave alloy rim + brake rotor + rubber tire!
const wheelGeoCache = new Map();
function getMergedWheelGeos(radius, width) {
  const key = `${radius}_${width}`;
  if (wheelGeoCache.has(key)) return wheelGeoCache.get(key);

  const sW = width / 0.46;
  const tireBase = new THREE.CylinderGeometry(1.0, 1.0, 0.46, 20);
  tireBase.rotateZ(Math.PI / 2);
  const tireGeo = prepMerge(tireBase, 0, 0, 0, 0, 0, 0, sW, radius, radius);
  tireBase.dispose();

  const alloyParts = [];
  const rimRing = new THREE.TorusGeometry(0.68, 0.06, 8, 18);
  rimRing.rotateY(Math.PI / 2);
  alloyParts.push(prepMerge(rimRing, width * 0.42, 0, 0, 0, 0, 0, 1, radius, radius));
  alloyParts.push(prepMerge(rimRing, -width * 0.42, 0, 0, 0, 0, 0, 1, radius, radius));
  rimRing.dispose();

  const spoke = new THREE.BoxGeometry(0.11, 1.28, 0.11);
  for (let i = 0; i < 5; i++) {
    alloyParts.push(prepMerge(spoke, 0, 0, 0, (i / 5) * Math.PI, 0, 0, sW * 0.95, radius, radius));
  }
  spoke.dispose();

  const hub = new THREE.CylinderGeometry(0.18, 0.18, 0.48, 10);
  hub.rotateZ(Math.PI / 2);
  alloyParts.push(prepMerge(hub, 0, 0, 0, 0, 0, 0, sW * 1.02, radius, radius));
  hub.dispose();

  const alloyGeo = mergeGeometries(alloyParts, false);
  alloyParts.forEach((g) => g.dispose());

  const pair = { tireGeo, alloyGeo };
  wheelGeoCache.set(key, pair);
  return pair;
}

// Pre-merged complete sculpted vehicle body assemblies per class (1 paint mesh + 1 glass + 1 carbon + 1 chrome!)
const chassisBundleCache = new Map();

function getMergedChassisBundle(type, s) {
  if (chassisBundleCache.has(type)) return chassisBundleCache.get(type);

  const L = s.length * 0.5;
  const gc = s.groundClearance;
  const bodyShape = new THREE.Shape();
  const glassShape = new THREE.Shape();

  if (type === 'supercar') {
    bodyShape.moveTo(-L + 0.08, gc + 0.08);
    bodyShape.lineTo(L - 0.18, gc + 0.02);
    bodyShape.quadraticCurveTo(L + 0.04, gc + 0.14, L - 0.02, gc + 0.38);
    bodyShape.quadraticCurveTo(L * 0.62, gc + 0.56, L * 0.32, gc + 0.60);
    bodyShape.quadraticCurveTo(L * 0.06, gc + 0.98, -L * 0.14, gc + 1.02);
    bodyShape.quadraticCurveTo(-L * 0.52, gc + 0.98, -L * 0.88, gc + 0.72);
    bodyShape.lineTo(-L, gc + 0.62);
    bodyShape.lineTo(-L + 0.02, gc + 0.24);
    bodyShape.closePath();

    glassShape.moveTo(L * 0.30, gc + 0.58);
    glassShape.quadraticCurveTo(L * 0.05, gc + 0.96, -L * 0.14, gc + 1.00);
    glassShape.quadraticCurveTo(-L * 0.44, gc + 0.96, -L * 0.70, gc + 0.66);
    glassShape.lineTo(L * 0.30, gc + 0.58);
  } else if (type === 'suv') {
    bodyShape.moveTo(-L + 0.05, gc + 0.08);
    bodyShape.lineTo(L - 0.08, gc + 0.06);
    bodyShape.quadraticCurveTo(L + 0.04, gc + 0.22, L - 0.02, gc + 0.74);
    bodyShape.quadraticCurveTo(L * 0.92, gc + 0.88, L * 0.42, gc + 0.90);
    bodyShape.lineTo(L * 0.22, gc + 1.44);
    bodyShape.quadraticCurveTo(0, gc + 1.48, -L * 0.78, gc + 1.44);
    bodyShape.quadraticCurveTo(-L * 0.94, gc + 1.38, -L, gc + 0.86);
    bodyShape.lineTo(-L + 0.02, gc + 0.22);
    bodyShape.closePath();

    glassShape.moveTo(L * 0.38, gc + 0.88);
    glassShape.lineTo(L * 0.21, gc + 1.38);
    glassShape.lineTo(-L * 0.76, gc + 1.38);
    glassShape.lineTo(-L * 0.92, gc + 0.88);
    glassShape.closePath();
  } else {
    bodyShape.moveTo(-L + 0.06, gc + 0.05);
    bodyShape.lineTo(L - 0.12, gc + 0.04);
    bodyShape.quadraticCurveTo(L + 0.05, gc + 0.18, L - 0.03, gc + 0.56);
    bodyShape.quadraticCurveTo(L * 0.74, gc + 0.68, L * 0.38, gc + 0.70);
    bodyShape.quadraticCurveTo(L * 0.20, gc + 1.14, L * 0.04, gc + 1.18);
    bodyShape.quadraticCurveTo(-L * 0.25, gc + 1.20, -L * 0.48, gc + 1.14);
    bodyShape.quadraticCurveTo(-L * 0.68, gc + 0.86, -L * 0.80, gc + 0.78);
    bodyShape.lineTo(-L + 0.02, gc + 0.72);
    bodyShape.lineTo(-L, gc + 0.20);
    bodyShape.closePath();

    glassShape.moveTo(L * 0.36, gc + 0.68);
    glassShape.quadraticCurveTo(L * 0.19, gc + 1.11, L * 0.03, gc + 1.14);
    glassShape.lineTo(-L * 0.47, gc + 1.11);
    glassShape.quadraticCurveTo(-L * 0.64, gc + 0.86, -L * 0.74, gc + 0.68);
    glassShape.closePath();
  }

  const extrudeW = s.width - 0.22;
  const baseBody = new THREE.ExtrudeGeometry(bodyShape, {
    depth: extrudeW, bevelEnabled: true, bevelThickness: 0.11, bevelSize: 0.08, bevelSegments: 3, curveSegments: 12,
  });
  baseBody.translate(0, 0, -extrudeW * 0.5);
  baseBody.rotateY(-Math.PI / 2);

  // Merge painted body + aerodynamic mirror pods + wing endplates into 1 single draw call!
  const paintParts = [prepMerge(baseBody)];
  baseBody.dispose();

  const mirrorPod = new THREE.SphereGeometry(0.095, 8, 6);
  for (const side of [-1, 1]) {
    paintParts.push(prepMerge(mirrorPod, side * (s.width * 0.55), gc + (type === 'suv' ? 0.96 : 0.74), L * 0.22, 0, 0, 0, 1.25, 0.72, 1.0));
  }
  mirrorPod.dispose();
  if (s.hasSpoiler) {
    const ep = new THREE.BoxGeometry(0.04, 0.18, 0.36);
    for (const side of [-1, 1]) {
      paintParts.push(prepMerge(ep, side * (s.width * 0.49), gc + 0.96, -L + 0.18));
    }
    ep.dispose();
  }
  const paintGeo = mergeGeometries(paintParts, false);
  paintParts.forEach((g) => g.dispose());

  // Flush curved glass greenhouse
  const glassW = s.width - 0.28;
  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: glassW, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10,
  });
  glassGeo.translate(0, 0, -glassW * 0.5);
  glassGeo.rotateY(-Math.PI / 2);
  glassGeo.scale(1.03, 1.0, 0.99);
  glassGeo.computeVertexNormals();

  // Merge all Carbon-Fiber Aero Parts (splitter, diffuser + fins, skirts, grille, wheel arches, spoiler, mirror arms, pushbar)
  const carbonParts = [];
  const box = (w, h, d, x, y, z, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    carbonParts.push(prepMerge(g, x, y, z, rx, 0, 0));
    g.dispose();
  };
  box(s.width * 0.96, 0.09, 0.52, 0, gc + 0.04, L - 0.14);
  box(s.width * 0.92, 0.20, 0.42, 0, gc + 0.14, -L + 0.14);
  // Rear diffuser aero strakes
  for (const fx of [-0.42, -0.14, 0.14, 0.42]) {
    box(0.04, 0.16, 0.22, fx, gc + 0.10, -L + 0.02);
  }
  // Front air grille & recessed side intake vents
  const grilleH = type === 'suv' ? 0.34 : 0.20;
  const grilleY = gc + (type === 'suv' ? 0.50 : 0.32);
  box(s.width * 0.56, grilleH, 0.14, 0, grilleY, L - 0.02);
  if (type === 'supercar') {
    box(0.68, 0.06, 0.42, 0, gc + 0.52, L * 0.52, 0.16); // Hood aero vent
  }
  for (const side of [-1, 1]) {
    box(0.12, 0.10, s.wheelBase - s.wheelRadius * 2.1, side * (s.width * 0.48), gc + 0.06, 0);
    box(0.16, 0.05, 0.08, side * (s.width * 0.49), gc + (type === 'suv' ? 0.94 : 0.72), L * 0.24);
  }
  if (s.hasSpoiler) {
    box(s.width * 0.98, 0.055, 0.32, 0, gc + 0.96, -L + 0.18, 0.08);
    for (const side of [-1, 1]) box(0.05, 0.28, 0.20, side * (s.width * 0.30), gc + 0.80, -L + 0.20);
  }
  if (s.isPolice) {
    box(s.width * 0.58, 0.42, 0.24, 0, gc + 0.34, L + 0.1);
    box(1.18, 0.06, 0.24, 0, gc + 1.24, -0.32);
  }
  // Sculpted wheel-arch fender linings
  const archBase = new THREE.CylinderGeometry(1.08, 1.08, 0.36, 12, 1, false, 0, Math.PI);
  archBase.rotateZ(Math.PI / 2);
  const halfWB = s.wheelBase * 0.5;
  const halfTW = s.trackWidth * 0.5;
  for (const [wx, wz] of [[-halfTW, halfWB], [halfTW, halfWB], [-halfTW, -halfWB], [halfTW, -halfWB]]) {
    carbonParts.push(prepMerge(archBase, wx * 0.96, s.wheelRadius, wz, 0, 0, 0, s.wheelWidth * 1.1, s.wheelRadius * 1.12, s.wheelRadius * 1.12));
  }
  archBase.dispose();

  const carbonGeo = mergeGeometries(carbonParts, false);
  carbonParts.forEach((g) => g.dispose());

  // Merge Chrome Details (quad/dual exhausts, emblem, SUV roof rails)
  const chromeParts = [];
  const exPipe = new THREE.CylinderGeometry(0.065, 0.065, 0.28, 10);
  exPipe.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    chromeParts.push(prepMerge(exPipe, side * (s.width * 0.28), gc + 0.14, -L - 0.02));
  }
  exPipe.dispose();
  const badge = new THREE.CylinderGeometry(0.065, 0.065, 0.04, 10);
  badge.rotateX(Math.PI / 2);
  chromeParts.push(prepMerge(badge, 0, grilleY + 0.02, L + 0.06));
  badge.dispose();
  if (s.hasRoofRack) {
    const rail = new THREE.BoxGeometry(0.07, 0.08, s.length * 0.48);
    for (const side of [-1, 1]) chromeParts.push(prepMerge(rail, side * (s.width * 0.38), gc + 1.49, -0.35));
    rail.dispose();
  }
  const chromeGeo = mergeGeometries(chromeParts, false);
  chromeParts.forEach((g) => g.dispose());

  // Merge Left+Right LED Headlights into 1 mesh
  const hlY = gc + (type === 'suv' ? 0.62 : (type === 'supercar' ? 0.42 : 0.48));
  const hlParts = [];
  const hlBox = new THREE.BoxGeometry(0.46, 0.11, 0.16);
  for (const side of [-1, 1]) hlParts.push(prepMerge(hlBox, side * (s.width * 0.34), hlY, L - 0.04, 0, side * -0.18, 0));
  hlBox.dispose();
  const hlGeo = mergeGeometries(hlParts, false);
  hlParts.forEach((g) => g.dispose());

  const tlY = gc + (type === 'suv' ? 0.78 : (type === 'supercar' ? 0.64 : 0.62));
  const tlGeo = new THREE.BoxGeometry(s.width * 0.84, 0.09, 0.10);
  tlGeo.translate(0, tlY, -L + 0.01);

  const bundle = { paintGeo, glassGeo, carbonGeo, chromeGeo, hlGeo, tlGeo, hlY };
  chassisBundleCache.set(type, bundle);
  return bundle;
}

export class Vehicle {
  constructor(type, x, z, yaw = 0, colorOverride = null, glowTexture = null, contactShadowTex = null) {
    const spec = VEHICLE_SPECS[type] || VEHICLE_SPECS.sedan;
    this.type = type;
    this.spec = spec;
    this.name = spec.name;

    this.pos = new THREE.Vector3(x, 0, z);
    this.vel = new THREE.Vector3();
    this.yaw = yaw;
    this.speed = 0;
    this.steerAngle = 0;
    this.grounded = true;
    this.airTime = 0;
    this.jumpStartPos = new THREE.Vector3();
    this.nitro = 1.0;
    this.isDrifting = false;
    this.isBraking = false;
    this.headlightsOn = false;
    this.sirenOn = false;
    this.sirenPhase = 0;
    this.pitchVisual = 0;
    this.rollVisual = 0;
    this.slopePitch = 0;
    this.slopeRoll = 0;
    this.isPlayerControlled = false;
    this.isAI = false;
    this.radius = Math.max(spec.width, spec.length) * 0.44;

    this.group = new THREE.Group();
    this.chassis = new THREE.Group();
    this.group.add(this.chassis);

    const palette = spec.defaultColors;
    const paintHex = colorOverride || palette[Math.floor(Math.random() * palette.length)];
    this.paintMat = new THREE.MeshPhysicalMaterial({
      color: paintHex,
      roughness: 0.16,
      metalness: 0.58,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.35,
    });

    this.headlightMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', emissive: '#fff6dc', emissiveIntensity: 1.1, roughness: 0.1,
    });
    this.taillightMat = new THREE.MeshStandardMaterial({
      color: '#dc2626', emissive: '#ff1e1e', emissiveIntensity: 0.85, roughness: 0.15,
    });

    this.wheels = [];
    this.frontWheelPivots = [];
    this.lightSprites = [];

    this._buildModel(glowTexture, contactShadowTex);
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }

  _buildModel(glowTexture, contactShadowTex) {
    const s = this.spec;
    const L = s.length * 0.5;
    const gc = s.groundClearance;
    const b = getMergedChassisBundle(this.type, s);

    if (contactShadowTex) {
      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(s.width * 1.48, s.length * 1.25),
        new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, opacity: 0.72, depthWrite: false })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.05;
      this.group.add(sh);
    }

    const bodyMesh = new THREE.Mesh(b.paintGeo, this.paintMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;

    const glassMesh = new THREE.Mesh(b.glassGeo, matGlass);
    const carbonMesh = new THREE.Mesh(b.carbonGeo, matCarbon);
    const chromeMesh = new THREE.Mesh(b.chromeGeo, matChrome);
    const hlMesh = new THREE.Mesh(b.hlGeo, this.headlightMat);
    const tlMesh = new THREE.Mesh(b.tlGeo, this.taillightMat);
    this.chassis.add(bodyMesh, glassMesh, carbonMesh, chromeMesh, hlMesh, tlMesh);

    if (glowTexture) {
      for (const side of [-1, 1]) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glowTexture, color: '#fff6de', transparent: true, opacity: 0.0,
            blending: THREE.AdditiveBlending, depthWrite: false,
          })
        );
        sp.position.set(side * (s.width * 0.34), b.hlY, L + 0.15);
        sp.scale.set(2.8, 1.9, 1);
        this.chassis.add(sp);
        this.lightSprites.push(sp);
      }
    }

    if (s.isPolice) {
      const doorBand = new THREE.Mesh(new THREE.BoxGeometry(s.width + 0.02, 0.54, s.length * 0.42), matPoliceWhite);
      doorBand.position.set(0, gc + 0.38, -0.08);
      const roofCap = new THREE.Mesh(new THREE.BoxGeometry(s.width * 0.72, 0.08, s.length * 0.28), matPoliceWhite);
      roofCap.position.set(0, gc + 1.18, -0.35);

      this.sirenRedMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 0.4 });
      this.sirenBlueMat = new THREE.MeshStandardMaterial({ color: '#3b82f6', emissive: '#3b82f6', emissiveIntensity: 0.4 });
      const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.22), this.sirenRedMat);
      redPod.position.set(-0.31, gc + 1.31, -0.32);
      const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.22), this.sirenBlueMat);
      bluePod.position.set(0.31, gc + 1.31, -0.32);
      this.chassis.add(doorBand, roofCap, redPod, bluePod);
    }

    if (s.isTaxi) {
      const signMat = new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#facc15', emissiveIntensity: 1.25 });
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.20, 0.26), signMat);
      sign.position.set(0, gc + 1.27, -0.30);
      this.chassis.add(sign);
    }

    // 4 Ultra-Light Merged 5-Spoke Alloy Wheels (only 2 draw calls per wheel!)
    const { tireGeo, alloyGeo } = getMergedWheelGeos(s.wheelRadius, s.wheelWidth);
    const halfWB = s.wheelBase * 0.5;
    const halfTW = s.trackWidth * 0.5;
    const wheelPositions = [
      { x: -halfTW, z: halfWB, front: true },
      { x: halfTW, z: halfWB, front: true },
      { x: -halfTW, z: -halfWB, front: false },
      { x: halfTW, z: -halfWB, front: false },
    ];

    for (const wp of wheelPositions) {
      const pivot = new THREE.Group();
      pivot.position.set(wp.x, s.wheelRadius, wp.z);

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, matRubber);
      const alloy = new THREE.Mesh(alloyGeo, matAlloy);
      spinGroup.add(tire, alloy);
      pivot.add(spinGroup);
      this.group.add(pivot);

      this.wheels.push(spinGroup);
      if (wp.front) this.frontWheelPivots.push(pivot);
    }
  }

  setPaintColor(hex) {
    this.paintMat.color.set(hex);
  }

  updatePhysics(dt, input, world, nightFactor, callbacks = {}) {
    const s = this.spec;
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    let vFwd = this.vel.x * fwdX + this.vel.z * fwdZ;
    let vLat = this.vel.x * rightX + this.vel.z * rightZ;

    const throttle = input.throttle || 0;
    const steerInput = input.steer || 0;
    const handbrake = !!input.handbrake;
    const boosting = !!input.boost && this.nitro > 0.04 && throttle > 0 && this.grounded;

    this.isBraking = (throttle < 0 && vFwd > 1.5) || handbrake;

    if (this.grounded) {
      const boostMul = boosting ? 1.48 : 1.0;
      const topSpeed = s.maxSpeed * (boosting ? 1.25 : 1.0);

      if (boosting) this.nitro = Math.max(0, this.nitro - dt * 0.34);
      else this.nitro = Math.min(1, this.nitro + dt * 0.14);

      if (throttle > 0) {
        if (vFwd < 0) vFwd += s.brake * dt;
        else {
          const speedRatio = Math.max(0, vFwd / topSpeed);
          vFwd += throttle * s.accel * boostMul * Math.max(0.15, 1.0 - speedRatio * 0.85) * dt;
        }
      } else if (throttle < 0) {
        if (vFwd > 0.6) vFwd -= s.brake * dt;
        else vFwd += throttle * (s.accel * 0.55) * dt;
      } else {
        vFwd *= Math.max(0, 1 - 1.15 * dt);
        if (Math.abs(vFwd) < 0.08) vFwd = 0;
      }

      if (handbrake) vFwd *= Math.max(0, 1 - 2.6 * dt);
      vFwd = THREE.MathUtils.clamp(vFwd, -s.maxSpeed * 0.34, topSpeed);

      const targetSteer = steerInput * 0.52;
      this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer, Math.min(1, dt * 11));

      const absSpeed = Math.abs(vFwd);
      const steerFactor = Math.min(1, absSpeed / 5.5) * (1.0 - Math.min(0.45, absSpeed / (s.maxSpeed * 1.45)));
      const dirSign = vFwd >= -0.1 ? 1 : -1;
      const driftTurnBonus = handbrake ? 1.38 : 1.0;
      this.yaw += steerInput * s.steerRate * steerFactor * driftTurnBonus * dirSign * dt;

      const latGrip = handbrake ? s.driftGrip : s.grip;
      vLat *= Math.max(0, 1 - latGrip * dt);

      const nFwdX = Math.sin(this.yaw);
      const nFwdZ = Math.cos(this.yaw);
      const nRightX = Math.cos(this.yaw);
      const nRightZ = -Math.sin(this.yaw);
      this.vel.x = nFwdX * vFwd + nRightX * vLat;
      this.vel.z = nFwdZ * vFwd + nRightZ * vLat;

      this.isDrifting = Math.abs(vLat) > 4.2 && absSpeed > 9;
    } else {
      this.vel.x *= Math.max(0, 1 - 0.18 * dt);
      this.vel.z *= Math.max(0, 1 - 0.18 * dt);
      this.isDrifting = false;
    }

    this.speed = vFwd;

    this.vel.y -= 26.5 * dt;
    this.pos.addScaledVector(this.vel, dt);

    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -420, 420);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -350, 340);

    const groundY = world.getGroundHeight(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y <= groundY + 0.08) {
      if (!this.grounded && this.airTime > 0.72) {
        const jumpDist = Math.hypot(this.pos.x - this.jumpStartPos.x, this.pos.z - this.jumpStartPos.z);
        if (this.isPlayerControlled && jumpDist > 16 && callbacks.onStuntLanding) {
          callbacks.onStuntLanding(Math.round(jumpDist), this.airTime);
        }
      }
      const aheadY = world.getGroundHeight(
        this.pos.x + Math.sin(this.yaw) * 1.6,
        this.pos.z + Math.cos(this.yaw) * 1.6,
        this.pos.y + 0.6
      );
      const slopeVy = ((aheadY - groundY) / 1.6) * Math.max(0, vFwd);

      this.pos.y = groundY;
      this.vel.y = Math.max(0, slopeVy);
      this.grounded = true;
      this.airTime = 0;
    } else {
      if (this.grounded) this.jumpStartPos.copy(this.pos);
      this.grounded = false;
      this.airTime += dt;
    }

    if (this.pos.y < -1.85) {
      this.vel.multiplyScalar(Math.max(0, 1 - 3.5 * dt));
      if (this.pos.y < -3.2 && this.isPlayerControlled && callbacks.onWaterReset) {
        callbacks.onWaterReset(this);
      }
    }

    const col = world.resolveCircleCollision(this.pos, this.radius, this.pos.y + 1.0);
    if (col.hit) {
      const impactSpeed = Math.abs(this.vel.x * col.nx + this.vel.z * col.nz);
      const vn = this.vel.x * col.nx + this.vel.z * col.nz;
      if (vn < 0) {
        this.vel.x -= 1.45 * vn * col.nx;
        this.vel.z -= 1.45 * vn * col.nz;
        this.vel.x *= 0.65;
        this.vel.z *= 0.65;
      }
      if (impactSpeed > 8 && callbacks.onImpact) callbacks.onImpact(impactSpeed, this.pos);
    }

    if (Math.abs(this.speed) > 2.5) {
      for (let i = 0; i < world.destructibles.length; i++) {
        const p = world.destructibles[i];
        if (p.knocked) continue;
        const dx = p.mesh.position.x - this.pos.x;
        const dz = p.mesh.position.z - this.pos.z;
        if (dx * dx + dz * dz < (this.radius + 0.65) * (this.radius + 0.65) && Math.abs(p.mesh.position.y - this.pos.y) < 2.2) {
          p.knocked = true;
          p.respawnTimer = 18;
          if (p.type === 'hydrant') p.waterTimer = 9;
          p.vel.set(
            this.vel.x * 1.15 + (Math.random() - 0.5) * 6,
            6 + Math.min(12, Math.abs(this.speed) * 0.4),
            this.vel.z * 1.15 + (Math.random() - 0.5) * 6
          );
          p.angVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
          if (this.isPlayerControlled && callbacks.onPropSmash) callbacks.onPropSmash(p.type);
        }
      }
    }

    const targetPitch = THREE.MathUtils.clamp((this.isBraking ? 0.05 : -throttle * 0.036) + (boosting ? -0.04 : 0), -0.09, 0.09);
    const targetRoll = THREE.MathUtils.clamp(-steerInput * Math.min(1, Math.abs(vFwd) / 22) * 0.072, -0.1, 0.1);
    this.pitchVisual = THREE.MathUtils.lerp(this.pitchVisual, targetPitch, Math.min(1, dt * 8));
    this.rollVisual = THREE.MathUtils.lerp(this.rollVisual, targetRoll, Math.min(1, dt * 8));

    if (this.grounded) {
      const hF = world.getGroundHeight(this.pos.x + Math.sin(this.yaw) * 1.8, this.pos.z + Math.cos(this.yaw) * 1.8, this.pos.y + 0.5);
      const hB = world.getGroundHeight(this.pos.x - Math.sin(this.yaw) * 1.8, this.pos.z - Math.cos(this.yaw) * 1.8, this.pos.y + 0.5);
      const hR = world.getGroundHeight(this.pos.x + Math.cos(this.yaw) * 1.0, this.pos.z - Math.sin(this.yaw) * 1.0, this.pos.y + 0.5);
      const hL = world.getGroundHeight(this.pos.x - Math.cos(this.yaw) * 1.0, this.pos.z + Math.sin(this.yaw) * 1.0, this.pos.y + 0.5);
      this.slopePitch = THREE.MathUtils.lerp(this.slopePitch, -Math.atan2(hF - hB, 3.6), Math.min(1, dt * 10));
      this.slopeRoll = THREE.MathUtils.lerp(this.slopeRoll, Math.atan2(hR - hL, 2.0), Math.min(1, dt * 10));
    } else {
      this.slopePitch = THREE.MathUtils.lerp(this.slopePitch, THREE.MathUtils.clamp(-this.vel.y * 0.025, -0.35, 0.35), Math.min(1, dt * 4));
      this.slopeRoll = THREE.MathUtils.lerp(this.slopeRoll, 0, Math.min(1, dt * 3));
    }

    this.group.position.copy(this.pos);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(this.slopePitch, this.yaw, this.slopeRoll);
    this.chassis.rotation.set(this.pitchVisual, 0, this.rollVisual);

    const wheelRotDelta = (vFwd / s.wheelRadius) * dt;
    for (let i = 0; i < this.wheels.length; i++) this.wheels[i].rotation.x += wheelRotDelta;
    for (let i = 0; i < this.frontWheelPivots.length; i++) this.frontWheelPivots[i].rotation.y = this.steerAngle;

    const lightsActive = this.headlightsOn || nightFactor > 0.38;
    this.headlightMat.emissiveIntensity = lightsActive ? 2.8 : 0.55;
    this.taillightMat.emissiveIntensity = this.isBraking ? 3.5 : (lightsActive ? 1.6 : 0.45);
    const spriteAlpha = lightsActive ? (0.45 + nightFactor * 0.45) : 0.0;
    for (let i = 0; i < this.lightSprites.length; i++) this.lightSprites[i].material.opacity = spriteAlpha;

    if (s.isPolice && this.sirenRedMat && this.sirenBlueMat) {
      if (this.sirenOn) {
        this.sirenPhase += dt * 11;
        const flash = Math.sin(this.sirenPhase) > 0;
        this.sirenRedMat.emissiveIntensity = flash ? 4.8 : 0.2;
        this.sirenBlueMat.emissiveIntensity = flash ? 0.2 : 4.8;
      } else {
        this.sirenRedMat.emissiveIntensity = 0.25;
        this.sirenBlueMat.emissiveIntensity = 0.25;
      }
    }

    if (this.isDrifting && callbacks.onDriftSmoke) {
      const rx = this.pos.x - Math.sin(this.yaw) * (s.wheelBase * 0.5);
      const rz = this.pos.z - Math.cos(this.yaw) * (s.wheelBase * 0.5);
      callbacks.onDriftSmoke(rx, this.pos.y + 0.22, rz);
    }
    if (boosting && callbacks.onNitroFlame) {
      const ex = this.pos.x - Math.sin(this.yaw) * (s.length * 0.52);
      const ez = this.pos.z - Math.cos(this.yaw) * (s.length * 0.52);
      callbacks.onNitroFlame(ex, this.pos.y + 0.42, ez, this.vel);
    }
  }

  getDisplayKmh() {
    return Math.round(Math.abs(this.speed) * 3.6);
  }

  getGearLabel() {
    if (this.speed < -0.5) return 'R';
    if (Math.abs(this.speed) < 0.4) return 'N';
    const kmh = this.getDisplayKmh();
    if (kmh < 32) return '1';
    if (kmh < 68) return '2';
    if (kmh < 108) return '3';
    if (kmh < 148) return '4';
    return '5';
  }
}
