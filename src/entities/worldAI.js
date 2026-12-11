import * as THREE from 'three';
import { Vehicle } from './vehicles.js';

/**
 * Manages spline-following autonomous AI city traffic (cruising smoothly around the
 * Curved Ring Highway, Circular Roundabout, and Inner Midtown Crescent),
 * organic pedestrians, elastic vehicle collisions, and Police Interceptor chases.
 */
export class WorldAIManager {
  constructor(scene, world, vehicles, glowTexture, contactShadowTex = null) {
    this.scene = scene;
    this.world = world;
    this.vehicles = vehicles;
    this.glowTexture = glowTexture;
    this.contactShadowTex = contactShadowTex;

    this.aiDrivers = new Map();
    this.pedestrians = [];
    this.wantedLevel = 0;
    this.wantedCooldown = 0;
    this.policeAlertNearby = false;

    this._spawnInitialVehicles();
    this._spawnPedestrians();
  }

  _spawnInitialVehicles() {
    const parkedSpecs = [
      { type: 'supercar', x: -0.6, z: 149.2, yaw: Math.PI - 0.12, color: '#c81d25' },
      { type: 'suv', x: -14, z: 162, yaw: 1.2, color: '#1e293b' },
      { type: 'police', x: 46, z: -58, yaw: -2.2, color: null },                    // Bank Rotunda Cruiser
      { type: 'supercar', x: -104, z: 10, yaw: 0.26, color: '#0284c7', hintY: 7 },  // Oval Parking Roof!
      { type: 'sedan', x: -104, z: 18, yaw: 0.26, color: '#cbd5e1', hintY: 0 },     // Oval Parking Ground
      { type: 'supercar', x: -46, z: 74, yaw: 0.85, color: '#f59e0b' },             // Aurelia Jewelry Curb
      { type: 'supercar', x: 14, z: -234, yaw: Math.PI, color: '#10b981' },         // Verdant Hills Overlook
    ];
    for (const ps of parkedSpecs) {
      const v = new Vehicle(ps.type, ps.x, ps.z, ps.yaw, ps.color, this.glowTexture, this.contactShadowTex);
      v.pos.y = this.world.getGroundHeight(ps.x, ps.z, ps.hintY || 0);
      v.group.position.copy(v.pos);
      this.scene.add(v.group);
      this.vehicles.push(v);
    }

    // Autonomous Spline-Following AI Traffic Loops (Ring Highway + Roundabout + Midtown Crescent!)
    const loops = [
      { samples: this.world.ringHighwaySamples, laneOff: 4.2, speedBase: 17.5 },
      { samples: this.world.arterialRoads[6], laneOff: 3.1, speedBase: 12.2 }, // Inner Midtown Crescent
      { samples: this.world.roundaboutSamples, laneOff: 3.2, speedBase: 10.5 },
    ];

    const trafficTypes = [
      'sedan', 'taxi', 'suv', 'supercar', 'sedan', 'taxi',
      'suv', 'sedan', 'taxi', 'police', 'police', 'police',
    ];

    trafficTypes.forEach((type, idx) => {
      const loopIdx = idx < 6 ? 0 : (idx < 10 ? 1 : 2);
      const loop = loops[loopIdx];
      const samples = loop.samples;
      const dir = (idx % 2 === 0 || loopIdx === 2) ? 1 : -1;
      const startIdx = Math.floor(((idx * 19) % (samples.length - 1)));
      const s = samples[startIdx];
      const lat = loop.laneOff * dir;
      const sx = s.x + s.nx * lat;
      const sz = s.z + s.nz * lat;
      const yaw = Math.atan2(s.tx * dir, s.tz * dir);

      const v = new Vehicle(type, sx, sz, yaw, null, this.glowTexture, this.contactShadowTex);
      v.isAI = true;
      v.pos.y = this.world.getGroundHeight(sx, sz);
      v.group.position.copy(v.pos);
      this.scene.add(v.group);
      this.vehicles.push(v);

      this.aiDrivers.set(v, {
        samples,
        idx: startIdx,
        dir,
        laneOff: lat,
        cruiseSpeed: type === 'police' ? 15.5 : (loop.speedBase + (idx % 3) * 1.6),
        chasing: false,
      });
    });
  }

  _spawnPedestrians() {
    const shirtColors = ['#9f1239', '#1e40af', '#b45309', '#065f46', '#e2e8f0', '#334155', '#0369a1', '#9a3412'];
    const pantsColors = ['#253040', '#3b362f', '#1f242b', '#4d463c'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.86 })
    );
    const skinTones = ['#e0b08d', '#c68d67', '#8d5b3e', '#eac4a8'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 })
    );
    const hairMats = ['#1e1815', '#4a3425', '#7c5c3e', '#141416'].map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 })
    );
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#dde2e8', roughness: 0.6 });
    const shirtMats = shirtColors.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }));

    const headGeo = new THREE.SphereGeometry(0.105, 10, 10);
    headGeo.scale(0.86, 1.14, 0.96);
    const hairGeo = new THREE.SphereGeometry(0.112, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
    hairGeo.scale(0.90, 1.08, 1.04);
    const torsoGeo = new THREE.CylinderGeometry(0.195, 0.148, 0.50, 10);
    torsoGeo.scale(1.12, 1.0, 0.68);
    const armGeo = new THREE.CapsuleGeometry(0.044, 0.42, 4, 8);
    const legGeo = new THREE.CapsuleGeometry(0.062, 0.66, 4, 8);
    const shoeGeo = new THREE.BoxGeometry(0.095, 0.065, 0.21);

    for (let i = 0; i < 18; i++) {
      const group = new THREE.Group();
      const sMat = shirtMats[i % shirtMats.length];
      const pMat = pantsColors[i % pantsColors.length];
      const skMat = skinTones[i % skinTones.length];
      const hMat = hairMats[i % hairMats.length];

      const torso = new THREE.Mesh(torsoGeo, sMat);
      torso.position.y = 1.18;
      torso.castShadow = true;

      const head = new THREE.Mesh(headGeo, skMat);
      head.position.y = 1.59;
      const hair = new THREE.Mesh(hairGeo, hMat);
      hair.position.set(0, 1.615, -0.012);

      const leftArm = new THREE.Mesh(armGeo, sMat);
      leftArm.position.set(-0.225, 1.15, 0);
      const rightArm = new THREE.Mesh(armGeo, sMat);
      rightArm.position.set(0.225, 1.15, 0);

      const leftLeg = new THREE.Group();
      leftLeg.position.set(-0.095, 0.90, 0);
      const llMesh = new THREE.Mesh(legGeo, pMat); llMesh.position.y = -0.42;
      const lShoe = new THREE.Mesh(shoeGeo, shoeMat); lShoe.position.set(0, -0.85, 0.04);
      leftLeg.add(llMesh, lShoe);

      const rightLeg = new THREE.Group();
      rightLeg.position.set(0.095, 0.90, 0);
      const rlMesh = new THREE.Mesh(legGeo, pMat); rlMesh.position.y = -0.42;
      const rShoe = new THREE.Mesh(shoeGeo, shoeMat); rShoe.position.set(0, -0.85, 0.04);
      rightLeg.add(rlMesh, rShoe);

      group.add(torso, head, hair, leftArm, rightArm, leftLeg, rightLeg);

      let px, pz, dirX, dirZ;
      if (i < 8) {
        // Strolling naturally around the Grand Circular Civic Plaza!
        const a = (i / 8) * Math.PI * 2;
        px = this.world.plazaCenter.x + Math.cos(a) * 16.5;
        pz = this.world.plazaCenter.z + Math.sin(a) * 16.5;
        dirX = -Math.sin(a);
        dirZ = Math.cos(a);
      } else {
        // Strolling along the golden beach & curved avenues
        const a = (i / 10) * Math.PI * 2;
        px = -110 + (i - 8) * 24;
        pz = 198 + Math.sin(a) * 6;
        dirX = i % 2 === 0 ? 1 : -1;
        dirZ = 0;
      }

      const py = this.world.getGroundHeight(px, pz);
      group.position.set(px, py, pz);
      this.scene.add(group);

      this.pedestrians.push({
        group, leftLeg, rightLeg, leftArm, rightArm,
        pos: new THREE.Vector3(px, py, pz),
        dirX, dirZ, speed: 1.45 + (i % 3) * 0.25, fleeTimer: 0, phase: Math.random() * 6,
      });
    }
  }

  addWanted(amount = 1) {
    this.wantedLevel = Math.min(5, Math.max(this.wantedLevel, this.wantedLevel + amount));
    this.wantedCooldown = 20 + this.wantedLevel * 4;
  }

  clearWanted() {
    this.wantedLevel = 0;
    this.wantedCooldown = 0;
    this.policeAlertNearby = false;
    for (const [v, ai] of this.aiDrivers.entries()) {
      if (v.type === 'police') {
        ai.chasing = false;
        v.sirenOn = false;
      }
    }
  }

  scarePedestriansNear(origin, radius = 16) {
    const rSq = radius * radius;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const dx = p.pos.x - origin.x;
      const dz = p.pos.z - origin.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < rSq && dSq > 0.01) {
        const d = Math.sqrt(dSq);
        p.dirX = dx / d;
        p.dirZ = dz / d;
        p.fleeTimer = 3.5;
      }
    }
  }

  update(dt, playerPos, playerVehicle, nightFactor, onCollision) {
    this.policeAlertNearby = false;

    if (this.wantedLevel > 0) {
      let seenByCop = false;
      for (const [v] of this.aiDrivers.entries()) {
        if (v.type === 'police' && v.isAI) {
          const dist = v.pos.distanceTo(playerPos);
          if (dist < 58) seenByCop = true;
          if (dist < 72) this.policeAlertNearby = true;
        }
      }
      if (seenByCop) this.wantedCooldown = Math.max(this.wantedCooldown, 14);
      else {
        this.wantedCooldown -= dt;
        if (this.wantedCooldown <= 0) this.clearWanted();
      }
    }

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.isPlayerControlled) continue;

      const ai = this.aiDrivers.get(v);
      if (!ai || !v.isAI) {
        v.updatePhysics(dt, { throttle: 0, steer: 0, handbrake: true }, this.world, nightFactor);
        continue;
      }

      if (v.type === 'police' && this.wantedLevel > 0) {
        ai.chasing = true;
        v.sirenOn = true;
        this._updatePoliceChase(v, ai, dt, playerPos, nightFactor);
      } else {
        if (v.type === 'police') {
          ai.chasing = false;
          v.sirenOn = false;
        }
        this._updateSplineTraffic(v, ai, dt, playerPos, nightFactor);
      }
    }

    // Vehicle-to-Vehicle Elastic Collision
    for (let i = 0; i < this.vehicles.length; i++) {
      const a = this.vehicles[i];
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const b = this.vehicles[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const minDist = (a.radius + b.radius) * 0.88;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist && Math.abs(a.pos.y - b.pos.y) < 2.2) {
          const dist = Math.sqrt(distSq) || 0.01;
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minDist - dist) * 0.52;
          a.pos.x -= nx * overlap; a.pos.z -= nz * overlap;
          b.pos.x += nx * overlap; b.pos.z += nz * overlap;

          const impact = (a.vel.x - b.vel.x) * nx + (a.vel.z - b.vel.z) * nz;
          if (impact > 0) {
            const impulse = impact * 0.72;
            a.vel.x -= nx * impulse; a.vel.z -= nz * impulse;
            b.vel.x += nx * impulse; b.vel.z += nz * impulse;
            if (impact > 7 && (a.isPlayerControlled || b.isPlayerControlled) && onCollision) {
              onCollision(impact, a.isPlayerControlled ? b : a);
            }
          }
        }
      }
    }

    const pSpeed = playerVehicle ? Math.abs(playerVehicle.speed) : 0;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const dx = p.pos.x - playerPos.x;
      const dz = p.pos.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 64 && pSpeed > 8) {
        const d = Math.sqrt(dSq) || 0.1;
        p.dirX = dx / d; p.dirZ = dz / d;
        p.fleeTimer = 3.2;
      }

      const fleeing = p.fleeTimer > 0;
      if (fleeing) p.fleeTimer -= dt;
      const spd = fleeing ? 5.6 : p.speed;

      p.pos.x += p.dirX * spd * dt;
      p.pos.z += p.dirZ * spd * dt;

      if (Math.hypot(p.pos.x, p.pos.z) > 215) {
        p.dirX *= -1; p.dirZ *= -1;
      }

      const col = this.world.resolveCircleCollision(p.pos, 0.35, p.pos.y + 0.8);
      if (col.hit) { p.dirX = col.nx; p.dirZ = col.nz; }

      p.pos.y = this.world.getGroundHeight(p.pos.x, p.pos.z, p.pos.y);
      p.phase += dt * (fleeing ? 14 : 6.2);
      const swing = Math.sin(p.phase) * (fleeing ? 0.78 : 0.38);
      p.leftLeg.rotation.x = swing;
      p.rightLeg.rotation.x = -swing;
      p.leftArm.rotation.x = -swing * 0.7;
      p.rightArm.rotation.x = swing * 0.7;

      p.group.position.copy(p.pos);
      p.group.rotation.y = Math.atan2(p.dirX, p.dirZ);
    }
  }

  /**
   * Smoothly steers AI traffic along curved island road splines with obstacle braking!
   */
  _updateSplineTraffic(v, ai, dt, playerPos, nightFactor) {
    const samples = ai.samples;
    const n = samples.length - 1;
    let wp = samples[ai.idx];
    let tx = wp.x + wp.nx * ai.laneOff;
    let tz = wp.z + wp.nz * ai.laneOff;

    // Advance waypoint smoothly when within lookahead distance
    if (Math.hypot(tx - v.pos.x, tz - v.pos.z) < 15) {
      ai.idx = (ai.idx + ai.dir + n) % n;
      wp = samples[ai.idx];
      tx = wp.x + wp.nx * ai.laneOff;
      tz = wp.z + wp.nz * ai.laneOff;
    }

    let shouldStop = false;
    const fwdX = Math.sin(v.yaw);
    const fwdZ = Math.cos(v.yaw);
    for (let i = 0; i < this.vehicles.length; i++) {
      const other = this.vehicles[i];
      if (other === v) continue;
      const dx = other.pos.x - v.pos.x;
      const dz = other.pos.z - v.pos.z;
      if (dx * dx + dz * dz < 140) {
        const fp = dx * fwdX + dz * fwdZ;
        const sp = Math.abs(dx * fwdZ - dz * fwdX);
        if (fp > 1.5 && fp < 11.5 && sp < 2.6) { shouldStop = true; break; }
      }
    }
    const pdx = playerPos.x - v.pos.x;
    const pdz = playerPos.z - v.pos.z;
    if (pdx * pdx + pdz * pdz < 90) {
      const fp = pdx * fwdX + pdz * fwdZ;
      const sp = Math.abs(pdx * fwdZ - pdz * fwdX);
      if (fp > 1.2 && fp < 9.5 && sp < 2.2) shouldStop = true;
    }

    const desiredYaw = Math.atan2(tx - v.pos.x, tz - v.pos.z);
    let yawDiff = desiredYaw - v.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(yawDiff * 1.9, -1, 1);
    const throttle = shouldStop ? -0.9 : (v.speed < ai.cruiseSpeed ? 0.62 : 0.08);
    v.updatePhysics(dt, { throttle, steer, handbrake: shouldStop && v.speed < 2 }, this.world, nightFactor);
  }

  _updatePoliceChase(v, ai, dt, playerPos, nightFactor) {
    const dx = playerPos.x - v.pos.x;
    const dz = playerPos.z - v.pos.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 240) {
      const s = this.world.ringHighwaySamples[Math.floor(Math.random() * this.world.ringHighwaySamples.length)];
      v.pos.set(s.x, 0.2, s.z);
      v.vel.set(0, 0, 0);
    }

    const desiredYaw = Math.atan2(dx, dz);
    let yawDiff = desiredYaw - v.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const steer = THREE.MathUtils.clamp(yawDiff * 2.1, -1, 1);
    const maxChaseSpeed = 24 + this.wantedLevel * 4.5;
    const throttle = dist < 8 ? 0.25 : (v.speed < maxChaseSpeed ? 0.92 : 0.2);

    v.updatePhysics(dt, { throttle, steer, handbrake: Math.abs(yawDiff) > 1.3 && v.speed > 12 }, this.world, nightFactor);
  }
}
