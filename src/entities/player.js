import * as THREE from 'three';

/**
 * Helper: creates an organically lofted anatomical tube/mesh from cross-section rings
 * [{ y, rx, rz, ox, oz }] for natural sculpted torso, tapered limbs, and tailored clothing!
 */
function createLoftedGeometry(rings, radialSegs = 16) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const ringVerts = radialSegs + 1;

  for (let r = 0; r < rings.length; r++) {
    const { y, rx, rz, ox = 0, oz = 0, sq = 0 } = rings[r];
    const v = r / (rings.length - 1);
    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const theta = u * Math.PI * 2;
      let cx = Math.cos(theta);
      let cz = Math.sin(theta);
      // Optional subtle superellipse squaring (shoulders/jacket hem look natural, not balloon-like)
      if (sq > 0) {
        cx = Math.sign(cx) * Math.pow(Math.abs(cx), 1 - sq * 0.35);
        cz = Math.sign(cz) * Math.pow(Math.abs(cz), 1 - sq * 0.35);
      }
      positions.push(ox + cx * rx, y, oz + cz * rz);
      uvs.push(u, v);
    }
  }

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = r * ringVerts + s;
      const b = a + 1;
      const c = (r + 1) * ringVerts + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts a realistic anatomical adult human head with jawline, chin, cheekbones,
 * brow ridge, nose bridge, and slight cranial elongation (NOT a plain sphere!).
 */
function createSculptedHeadGeo() {
  const geo = new THREE.SphereGeometry(0.112, 24, 20);
  // Rotate so UV seam sits at back (-Z) and center of face texture (u = 0.5) faces +Z!
  geo.rotateY(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Base human cranium proportions (narrower width, taller height, deeper cranium)
    x *= 0.84;
    y *= 1.16;
    z *= 0.98;

    // Taper lower jawline & chin gracefully
    if (y < -0.01) {
      const jawT = Math.min(1, (-y - 0.01) / 0.12);
      x *= 1.0 - jawT * 0.36;
      if (z > 0) {
        // Defined chin projection
        z += Math.exp(-Math.pow((x / 0.045), 2)) * jawT * 0.016;
      } else {
        // Taper back of skull into neck base
        z *= 1.0 - jawT * 0.25;
      }
    }

    // Subtle brow ridge + nose bridge & nose tip on front (+Z)
    if (z > 0.04) {
      const centerMask = Math.exp(-Math.pow(x / 0.018, 2));
      const noseProfile = Math.exp(-Math.pow((y + 0.008) / 0.022, 2));
      z += centerMask * noseProfile * 0.022;

      // Subtle eye socket recess
      const eyeMask = Math.exp(-Math.pow((Math.abs(x) - 0.036) / 0.020, 2)) * Math.exp(-Math.pow((y - 0.015) / 0.018, 2));
      z -= eyeMask * 0.009;

      // Cheekbones
      const cheekMask = Math.exp(-Math.pow((Math.abs(x) - 0.056) / 0.024, 2)) * Math.exp(-Math.pow((y + 0.012) / 0.024, 2));
      x += Math.sign(x) * cheekMask * 0.008;
      z += cheekMask * 0.006;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically proportioned 1.80m third-person protagonist with lofted tailored bomber jacket,
 * sculpted facial features, layered swept hair, metallic aviator glasses,
 * and true hierarchical two-segment knee & elbow locomotion kinematics.
 */
export class PlayerCharacter {
  constructor(scene, x = -4, z = 152, textures = {}) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.grounded = true;
    this.stamina = 1.0;
    this.walkPhase = 0;
    this.idlePhase = 0;
    this.stepAccum = 0;
    this.inVehicle = null;
    this.radius = 0.42;

    this.group = new THREE.Group();
    this._buildCharacter(textures);
    this.group.position.copy(this.pos);
    scene.add(this.group);
  }

  _buildCharacter(textures) {
    const jacketMat = new THREE.MeshStandardMaterial({
      color: '#e2e6eb',
      map: textures.charJacket || null,
      normalMap: textures.charJacketNormal || null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.56,
      metalness: 0.14,
    });
    const teeMat = new THREE.MeshStandardMaterial({ color: '#e6eaef', roughness: 0.86 });
    const denimMat = new THREE.MeshStandardMaterial({
      color: '#e5ebf2',
      map: textures.charDenim || null,
      normalMap: textures.charDenimNormal || null,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 0.84,
    });
    const leatherBeltMat = new THREE.MeshStandardMaterial({ color: '#1b1613', roughness: 0.48, metalness: 0.15 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#cfd6df', roughness: 0.22, metalness: 0.92 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#dba481', roughness: 0.62 });
    const faceMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: textures.charFace || null,
      roughness: 0.58,
    });
    const hairMat = new THREE.MeshStandardMaterial({ color: '#1d1714', roughness: 0.78 });
    const lensMat = new THREE.MeshPhysicalMaterial({ color: '#0c131d', roughness: 0.06, metalness: 0.65, clearcoat: 1.0 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#eceff3', roughness: 0.55 });
    const shoeAccentMat = new THREE.MeshStandardMaterial({ color: '#242b35', roughness: 0.65 });
    const soleMat = new THREE.MeshStandardMaterial({ color: '#191d23', roughness: 0.88 });

    if (textures.contactShadow) {
      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 1.15),
        new THREE.MeshBasicMaterial({ map: textures.contactShadow, transparent: true, opacity: 0.60, depthWrite: false })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.04;
      this.group.add(sh);
    }

    // Root hip rig (y = 0.93m -> authentic adult 1.80m proportion!)
    this.hips = new THREE.Group();
    this.hips.position.y = 0.93;
    this.group.add(this.hips);

    // Sculpted Pelvis / Hip Denim + Leather Belt & Silver Buckle
    const pelvisGeo = createLoftedGeometry([
      { y: -0.06, rx: 0.168, rz: 0.118, sq: 0.3 },
      { y: 0.02, rx: 0.172, rz: 0.122, sq: 0.35 },
      { y: 0.08, rx: 0.162, rz: 0.114, sq: 0.35 },
    ], 16);
    const pelvis = new THREE.Mesh(pelvisGeo, denimMat);
    pelvis.castShadow = true;
    this.hips.add(pelvis);

    const belt = new THREE.Mesh(
      createLoftedGeometry([
        { y: 0.055, rx: 0.168, rz: 0.119, sq: 0.35 },
        { y: 0.095, rx: 0.168, rz: 0.119, sq: 0.35 },
      ], 16),
      leatherBeltMat
    );
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.042, 0.018), metalMat);
    buckle.position.set(0, 0.075, 0.122);
    this.hips.add(belt, buckle);

    // Upper Torso & Tailored Lofted Bomber Jacket (athletic V-taper waist -> broad shoulders!)
    this.torso = new THREE.Group();
    this.torso.position.y = 0.08;
    this.hips.add(this.torso);

    const jacketGeo = createLoftedGeometry([
      { y: -0.01, rx: 0.166, rz: 0.118, sq: 0.38 }, // Waist rib hem
      { y: 0.12, rx: 0.178, rz: 0.126, sq: 0.42 },  // Mid abdomen
      { y: 0.28, rx: 0.212, rz: 0.138, sq: 0.48 },  // Broad chest
      { y: 0.42, rx: 0.228, rz: 0.130, sq: 0.52 },  // Athletic shoulders
      { y: 0.48, rx: 0.150, rz: 0.105, sq: 0.30 },  // Trapezius slope
      { y: 0.51, rx: 0.078, rz: 0.074, sq: 0.10 },  // Neck opening
    ], 18);
    const jacket = new THREE.Mesh(jacketGeo, jacketMat);
    jacket.castShadow = true;
    jacket.receiveShadow = true;
    this.torso.add(jacket);

    // Crisp crew-neck T-shirt panel framed inside open front jacket lapels
    const teeGeo = createLoftedGeometry([
      { y: 0.02, rx: 0.095, rz: 0.126, oz: 0.008 },
      { y: 0.26, rx: 0.105, rz: 0.143, oz: 0.008 },
      { y: 0.45, rx: 0.088, rz: 0.116, oz: 0.008 },
    ], 12);
    const tee = new THREE.Mesh(teeGeo, teeMat);
    this.torso.add(tee);

    // Upturned sculpted jacket collar wrapping sides & back of neck
    const collarGeo = new THREE.CylinderGeometry(0.086, 0.094, 0.068, 16, 1, true, Math.PI * 0.22, Math.PI * 1.56);
    const collarMat = jacketMat.clone();
    collarMat.side = THREE.DoubleSide;
    const collar = new THREE.Mesh(collarGeo, collarMat);
    collar.position.set(0, 0.525, -0.006);
    this.torso.add(collar);

    // Neck + Sculpted Anatomical Head + Multi-Lock Hair + Framed Aviator Shades
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.52, 0.005);
    this.torso.add(this.headGroup);

    const neck = new THREE.Mesh(
      createLoftedGeometry([
        { y: -0.01, rx: 0.064, rz: 0.064 },
        { y: 0.05, rx: 0.054, rz: 0.056 },
        { y: 0.10, rx: 0.056, rz: 0.060 },
      ], 12),
      skinMat
    );
    this.headGroup.add(neck);

    const headMesh = new THREE.Mesh(createSculptedHeadGeo(), faceMat);
    headMesh.position.set(0, 0.185, 0.01);
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Sculpted ears
    const earGeo = new THREE.SphereGeometry(0.022, 8, 8);
    earGeo.scale(0.45, 1.15, 0.72);
    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(earGeo, skinMat);
      ear.position.set(side * 0.092, 0.182, 0.002);
      this.headGroup.add(ear);
    }

    // Layered Sculpted Modern Swept Hair (multi-volume locks, NOT a round bowl!)
    const hairMain = new THREE.Mesh(
      new THREE.SphereGeometry(0.104, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hairMain.scale.set(0.92, 1.06, 1.08);
    hairMain.position.set(0, 0.215, -0.008);
    hairMain.rotation.x = -0.18;

    const hairQuiff = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.085, 6, 10), hairMat);
    hairQuiff.rotation.set(0.32, 0.15, Math.PI * 0.44);
    hairQuiff.scale.set(0.75, 1.0, 0.95);
    hairQuiff.position.set(0.012, 0.285, 0.042);

    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10), hairMat);
    hairBack.scale.set(0.90, 0.96, 0.72);
    hairBack.position.set(0, 0.195, -0.048);
    this.headGroup.add(hairMain, hairQuiff, hairBack);

    // Sleek Metallic-Frame Aviator Sunglasses (thin chrome bridge + slim lenses + temples)
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.006, 0.006), metalMat);
    bridge.position.set(0, 0.198, 0.112);
    this.headGroup.add(bridge);
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.020, 0.006, 12), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.scale.set(1.22, 1.0, 0.85);
      lens.position.set(side * 0.035, 0.192, 0.110);
      lens.rotation.y = side * -0.18;
      const temple = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.006, 0.105), metalMat);
      temple.position.set(side * 0.072, 0.196, 0.056);
      temple.rotation.y = side * 0.15;
      this.headGroup.add(lens, temple);
    }

    // Two-Segment Hierarchical Sculpted Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand!)
    const upperArmGeo = createLoftedGeometry([
      { y: 0.02, rx: 0.062, rz: 0.062 },
      { y: -0.08, rx: 0.058, rz: 0.058 },
      { y: -0.26, rx: 0.049, rz: 0.049 },
    ], 12);
    const forearmGeo = createLoftedGeometry([
      { y: 0.01, rx: 0.047, rz: 0.047 },
      { y: -0.16, rx: 0.040, rz: 0.038 },
      { y: -0.24, rx: 0.034, rz: 0.032 },
    ], 12);

    const makeArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.228, 0.415, 0);

      const upper = new THREE.Mesh(upperArmGeo, jacketMat);
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.26, 0);
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(forearmGeo, jacketMat);
      forearm.castShadow = true;
      elbow.add(forearm);

      // Subtle metallic wristwatch on left wrist
      if (side < 0) {
        const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 12), metalMat);
        watch.position.y = -0.24;
        elbow.add(watch);
      }

      // Sculpted palm + thumb silhouette
      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.095, 0.062), skinMat);
      palm.position.set(0, -0.295, 0.008);
      const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.032, 4, 6), skinMat);
      thumb.position.set(-side * 0.022, -0.285, 0.032);
      thumb.rotation.x = 0.5;
      elbow.add(palm, thumb);

      return { shoulder, elbow };
    };

    this.leftArm = makeArm(-1);
    this.rightArm = makeArm(1);
    this.torso.add(this.leftArm.shoulder, this.rightArm.shoulder);

    // Two-Segment Hierarchical Sculpted Denim Legs (Hip -> Thigh -> Knee -> Shin -> Sneaker!)
    const thighGeo = createLoftedGeometry([
      { y: 0.03, rx: 0.092, rz: 0.096 },
      { y: -0.20, rx: 0.078, rz: 0.082 },
      { y: -0.43, rx: 0.064, rz: 0.066 },
    ], 12);
    const shinGeo = createLoftedGeometry([
      { y: 0.02, rx: 0.062, rz: 0.064 },
      { y: -0.18, rx: 0.058, rz: 0.062, oz: -0.006 }, // Calf curve
      { y: -0.40, rx: 0.048, rz: 0.050 },
    ], 12);

    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.102, -0.03, 0);

      const thigh = new THREE.Mesh(thighGeo, denimMat);
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -0.43, 0);
      hip.add(knee);

      const shin = new THREE.Mesh(shinGeo, denimMat);
      shin.castShadow = true;
      knee.add(shin);

      // Detailed multi-part low-top sneaker
      const foot = new THREE.Group();
      foot.position.set(0, -0.42, 0.025);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.106, 0.034, 0.255), soleMat);
      sole.position.set(0, -0.032, 0.032);
      const upperShoe = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.068, 0.215), shoeMat);
      upperShoe.position.set(0, 0.012, 0.022);
      upperShoe.castShadow = true;
      const toeCap = new THREE.Mesh(new THREE.SphereGeometry(0.049, 10, 8), shoeMat);
      toeCap.scale.set(1.0, 0.68, 1.35);
      toeCap.position.set(0, 0.005, 0.125);
      const heel = new THREE.Mesh(new THREE.BoxGeometry(0.101, 0.065, 0.075), shoeAccentMat);
      heel.position.set(0, 0.018, -0.058);
      foot.add(sole, upperShoe, toeCap, heel);
      knee.add(foot);

      return { hip, knee };
    };

    this.leftLeg = makeLeg(-1);
    this.rightLeg = makeLeg(1);
    this.hips.add(this.leftLeg.hip, this.rightLeg.hip);
  }

  enterVehicle(vehicle) {
    this.inVehicle = vehicle;
    vehicle.isPlayerControlled = true;
    vehicle.isAI = false;
    this.group.visible = false;
  }

  exitVehicle(world) {
    if (!this.inVehicle) return null;
    const v = this.inVehicle;
    v.isPlayerControlled = false;

    const leftX = Math.cos(v.yaw);
    const leftZ = -Math.sin(v.yaw);
    this.pos.set(
      v.pos.x - leftX * (v.spec.width * 0.5 + 1.05),
      v.pos.y,
      v.pos.z - leftZ * (v.spec.width * 0.5 + 1.05)
    );
    this.pos.y = world.getGroundHeight(this.pos.x, this.pos.z);
    this.vel.set(0, 0, 0);
    this.yaw = v.yaw;
    this.inVehicle = null;
    this.group.visible = true;
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
    return v;
  }

  update(dt, input, cameraYaw, world, vehicles, onFootstep) {
    if (this.inVehicle) {
      this.pos.copy(this.inVehicle.pos);
      return;
    }

    const moveF = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    const moveR = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const isMoving = moveF !== 0 || moveR !== 0;

    let sprinting = false;
    if (isMoving && input.sprint && this.stamina > 0.05) {
      sprinting = true;
      this.stamina = Math.max(0, this.stamina - dt * 0.25);
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.22);
    }

    const moveSpeed = sprinting ? 9.8 : 4.8;

    if (isMoving) {
      const sinC = Math.sin(cameraYaw);
      const cosC = Math.cos(cameraYaw);
      let wx = -sinC * moveF + cosC * moveR;
      let wz = -cosC * moveF - sinC * moveR;
      const len = Math.hypot(wx, wz) || 1;
      wx /= len; wz /= len;

      this.vel.x = THREE.MathUtils.lerp(this.vel.x, wx * moveSpeed, Math.min(1, dt * 12));
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, wz * moveSpeed, Math.min(1, dt * 12));

      const targetYaw = Math.atan2(wx, wz);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 14);
    } else {
      this.vel.x *= Math.max(0, 1 - 12 * dt);
      this.vel.z *= Math.max(0, 1 - 12 * dt);
    }

    if (input.jump && this.grounded) {
      this.vel.y = 8.4;
      this.grounded = false;
    }

    this.vel.y -= 23 * dt;
    this.pos.addScaledVector(this.vel, dt);

    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -400, 400);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -340, 310);

    const groundY = Math.max(-1.45, world.getGroundHeight(this.pos.x, this.pos.z, this.pos.y));
    if (this.pos.y <= groundY + 0.05) {
      this.pos.y = groundY;
      this.vel.y = 0;
      this.grounded = true;
    }

    world.resolveCircleCollision(this.pos, this.radius, this.pos.y + 0.9);

    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const dx = this.pos.x - v.pos.x;
      const dz = this.pos.z - v.pos.z;
      const minD = this.radius + v.radius * 0.82;
      const distSq = dx * dx + dz * dz;
      if (distSq < minD * minD && Math.abs(this.pos.y - v.pos.y) < 1.8) {
        const dist = Math.sqrt(distSq) || 0.01;
        const push = minD - dist;
        this.pos.x += (dx / dist) * push;
        this.pos.z += (dz / dist) * push;
      }
    }

    // Fluid two-segment anatomical walk, sprint, jump & breathing idle animation!
    this.idlePhase += dt * 2.2;
    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);

    if (!this.grounded) {
      // Natural airborne athletic jump pose
      this.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(this.leftLeg.hip.rotation.x, -0.55, dt * 10);
      this.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(this.leftLeg.knee.rotation.x, 0.85, dt * 10);
      this.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(this.rightLeg.hip.rotation.x, 0.35, dt * 10);
      this.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(this.rightLeg.knee.rotation.x, 0.45, dt * 10);
      this.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(this.leftArm.shoulder.rotation.x, -0.65, dt * 10);
      this.leftArm.elbow.rotation.x = THREE.MathUtils.lerp(this.leftArm.elbow.rotation.x, -0.6, dt * 10);
      this.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(this.rightArm.shoulder.rotation.x, 0.45, dt * 10);
      this.rightArm.elbow.rotation.x = THREE.MathUtils.lerp(this.rightArm.elbow.rotation.x, -0.5, dt * 10);
    } else if (horizSpeed > 0.35) {
      const freq = sprinting ? 11.8 : 7.8;
      this.walkPhase += dt * freq;
      this.stepAccum += dt * freq;
      if (this.stepAccum > Math.PI && onFootstep) {
        this.stepAccum = 0;
        onFootstep(sprinting);
      }

      const amp = sprinting ? 0.82 : 0.46;
      const p = this.walkPhase;
      const sL = Math.sin(p);
      const sR = Math.sin(p + Math.PI);

      // Hip swing + natural trailing knee flexion (bends backward during recovery phase!)
      this.leftLeg.hip.rotation.x = sL * amp;
      this.leftLeg.knee.rotation.x = Math.max(0.06, -Math.cos(p) * (sprinting ? 1.15 : 0.62) + 0.12);

      this.rightLeg.hip.rotation.x = sR * amp;
      this.rightLeg.knee.rotation.x = Math.max(0.06, -Math.cos(p + Math.PI) * (sprinting ? 1.15 : 0.62) + 0.12);

      // Opposing arm swing + natural athletic elbow flexion!
      const armAmp = sprinting ? 0.92 : 0.42;
      this.leftArm.shoulder.rotation.x = -sL * armAmp;
      this.leftArm.elbow.rotation.x = -(sprinting ? 1.05 : 0.35) - Math.max(0, sL) * 0.35;

      this.rightArm.shoulder.rotation.x = -sR * armAmp;
      this.rightArm.elbow.rotation.x = -(sprinting ? 1.05 : 0.35) - Math.max(0, sR) * 0.35;

      // Subtle torso forward lean, shoulder counter-twist & vertical bounce
      this.hips.position.y = 0.93 + Math.abs(Math.cos(p)) * (sprinting ? 0.065 : 0.032);
      this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, sprinting ? 0.18 : 0.05, dt * 10);
      this.torso.rotation.y = sL * (sprinting ? 0.14 : 0.07);
    } else {
      // Relaxed, natural human breathing idle stance
      const breath = Math.sin(this.idlePhase);
      this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.93 + breath * 0.008, dt * 8);
      this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, 0.02 + breath * 0.015, dt * 6);
      this.torso.rotation.y = THREE.MathUtils.lerp(this.torso.rotation.y, 0.04, dt * 6);

      this.leftLeg.hip.rotation.x = THREE.MathUtils.lerp(this.leftLeg.hip.rotation.x, 0.03, dt * 8);
      this.leftLeg.knee.rotation.x = THREE.MathUtils.lerp(this.leftLeg.knee.rotation.x, 0.05, dt * 8);
      this.rightLeg.hip.rotation.x = THREE.MathUtils.lerp(this.rightLeg.hip.rotation.x, -0.04, dt * 8);
      this.rightLeg.knee.rotation.x = THREE.MathUtils.lerp(this.rightLeg.knee.rotation.x, 0.06, dt * 8);

      // Slightly relaxed natural arm drape with soft elbow curve
      this.leftArm.shoulder.rotation.x = THREE.MathUtils.lerp(this.leftArm.shoulder.rotation.x, 0.04, dt * 8);
      this.leftArm.shoulder.rotation.z = 0.06;
      this.leftArm.elbow.rotation.x = THREE.MathUtils.lerp(this.leftArm.elbow.rotation.x, -0.18, dt * 8);

      this.rightArm.shoulder.rotation.x = THREE.MathUtils.lerp(this.rightArm.shoulder.rotation.x, -0.03, dt * 8);
      this.rightArm.shoulder.rotation.z = -0.06;
      this.rightArm.elbow.rotation.x = THREE.MathUtils.lerp(this.rightArm.elbow.rotation.x, -0.16, dt * 8);
    }

    this.group.position.copy(this.pos);
    this.group.rotation.y = this.yaw;
  }
}
