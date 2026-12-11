import * as THREE from 'three';
import { createTextureLibrary } from './world/textures.js';
import { AtmosphereSystem } from './world/atmosphere.js';
import { OceanSystem } from './world/ocean.js';
import { buildTerrain } from './world/terrain.js';
import { CityWorld } from './world/city.js';
import { Vehicle } from './entities/vehicles.js';
import { PlayerCharacter } from './entities/player.js';
import { WorldAIManager } from './entities/worldAI.js';
import { SoundEngine } from './audio/soundEngine.js';
import { HUDController } from './ui/hud.js';

/**
 * Ultra-lightweight Instanced Particle Pool (tire drift smoke, nitro flames,
 * hydrant water sprays, crash sparks) — 1 single draw call for all particles!
 */
class ParticleSystem {
  constructor(scene, maxCount = 180) {
    this.maxCount = maxCount;
    this.cursor = 0;
    this.particles = [];
    const geo = new THREE.IcosahedronGeometry(0.42, 0);
    const mat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72 });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color('#ffffff');
    for (let i = 0; i < maxCount; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        scale: 1,
        grow: 1,
        gravity: 0,
      });
      this.mesh.setMatrixAt(i, zero);
      this.mesh.setColorAt(i, white);
    }
    scene.add(this.mesh);
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
  }

  emit(x, y, z, vx, vy, vz, colorHex, scale = 0.7, life = 0.7, grow = 1.6, gravity = 0) {
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxCount;
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.life = life;
    p.maxLife = life;
    p.scale = scale;
    p.grow = grow;
    p.gravity = gravity;
    this._color.set(colorHex);
    this.mesh.setColorAt(this.cursor === 0 ? this.maxCount - 1 : this.cursor - 1, this._color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    let anyActive = false;
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyActive = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.pos.addScaledVector(p.vel, dt);
      const ratio = 1 - p.life / p.maxLife;
      const sc = p.scale * (1 + ratio * p.grow) * (1 - ratio * 0.75);
      this._dummy.position.copy(p.pos);
      this._dummy.scale.set(sc, sc, sc);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyActive) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// Island Grand Prix Race Circuit (Curved Coastal Freeway -> Sweeping S-Curve Viaduct -> Roundabout -> Finish!)
const RACE_ROUTE = [
  { x: 78, z: 184 },
  { x: 154, z: 158 },
  { x: 212, z: 18 },
  { x: 194, z: -24 },
  { x: 48, z: -22, hintY: 10 },
  { x: -76, z: -52, hintY: 10 },
  { x: -194, z: -18 },
  { x: -158, z: -112 },
  { x: 0, z: -152 },
  { x: 0, z: 54 },
  { x: -32, z: 186 },
];

const RESPRAY_COLORS = [
  '#e11d48', '#0ea5e9', '#f59e0b', '#10b981', '#f8fafc', '#6366f1', '#14b8a6', '#ea580c',
];

function bootstrap() {
  const root = document.getElementById('canvas-root');

  // 1. Renderer Setup (ACES Filmic Tone Mapping + Feather-light DPR cap)
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.25, 1600);

  // 2. Build World & Systems
  const textures = createTextureLibrary(renderer.capabilities.getMaxAnisotropy());
  const atmosphere = new AtmosphereSystem(scene, renderer);
  const ocean = new OceanSystem(scene);
  buildTerrain(scene, textures);
  const world = new CityWorld(scene, textures);
  const particles = new ParticleSystem(scene, 180);
  const sound = new SoundEngine();

  // Dynamic Headlight SpotLight pooled solely for active player vehicle (dramatic night driving, 0 wasted lights!)
  const playerHeadlight = new THREE.SpotLight('#fff4d8', 0, 58, Math.PI * 0.28, 0.55, 1.4);
  scene.add(playerHeadlight);
  scene.add(playerHeadlight.target);

  // 3. Entities: Player, Vehicles, Living AI World
  const vehicles = [];
  const player = new PlayerCharacter(scene, -4, 152, textures);
  player.pos.y = world.getGroundHeight(player.pos.x, player.pos.z);
  const aiManager = new WorldAIManager(scene, world, vehicles, textures.glow, textures.contactShadow);

  // 4. Street Race Checkpoint Visual Ring
  const cpMesh = new THREE.Mesh(
    new THREE.TorusGeometry(4.6, 0.35, 12, 32),
    new THREE.MeshBasicMaterial({ color: '#f5a623' })
  );
  cpMesh.visible = false;
  scene.add(cpMesh);

  // 5. Game State
  let gameStarted = false;
  let cash = 2500;
  let camMode = 0; // 0 = Chase, 1 = Wide Cinematic, 2 = Hood
  let camYaw = -0.35;
  let camPitch = 0.22;
  let pointerLocked = false;
  let mouseDragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;
  let manualOrbitTimer = 0;

  // Race state
  let raceActive = false;
  let raceIndex = 0;
  let raceTime = 0;
  let resprayCooldown = 0;

  // Input state
  const keys = new Set();
  const keyMap = () => ({
    forward: keys.has('KeyW') || keys.has('ArrowUp'),
    backward: keys.has('KeyS') || keys.has('ArrowDown'),
    left: keys.has('KeyA') || keys.has('ArrowLeft'),
    right: keys.has('KeyD') || keys.has('ArrowRight'),
    jump: keys.has('Space'),
    sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
  });

  // HUD & Quick Menu bindings
  const hud = new HUDController({
    onStartGame: () => {
      gameStarted = true;
      sound.init();
      hud.showToast('欢迎来到翠湾岛 · 点击画面旋转视角 · 靠近红跑车按 F 上车', 4.2);
    },
    onMenuToggle: (open) => {
      if (open && document.pointerLockElement) {
        document.exitPointerLock();
      } else if (!open && gameStarted) {
        requestPointerLockSafe();
      }
    },
    onSetTime: (h) => {
      atmosphere.autoCycle = false;
      atmosphere.setTimeOfDay(h, true);
    },
    onSpawnVehicle: (type) => {
      const origin = player.inVehicle ? player.inVehicle.pos : player.pos;
      const heading = player.inVehicle ? player.inVehicle.yaw : player.yaw;
      const sx = origin.x + Math.sin(heading) * 6.5;
      const sz = origin.z + Math.cos(heading) * 6.5;
      const v = new Vehicle(type, sx, sz, heading, null, textures.glow, textures.contactShadow);
      v.pos.y = world.getGroundHeight(sx, sz);
      v.group.position.copy(v.pos);
      scene.add(v.group);
      vehicles.push(v);
      sound.playChime(true);
      hud.showToast(`已召唤 ${v.name}`);
    },
    onToggleQuality: (high) => {
      renderer.setPixelRatio(high ? Math.min(window.devicePixelRatio || 1, 1.5) : 1.0);
      atmosphere.setQuality(high);
      hud.showToast(high ? '高画质：2K软阴影 + 高清渲染' : '流畅模式：极低渲染负载');
    },
    onToggleAudio: (muted) => {
      sound.setMuted(muted);
    },
    onClearWanted: () => {
      aiManager.clearWanted();
      hud.showToast('通缉等级已清除');
    },
    onTeleport: (x, z) => {
      const y = world.getGroundHeight(x, z);
      if (player.inVehicle) {
        player.inVehicle.pos.set(x, y + 0.3, z);
        player.inVehicle.vel.set(0, 0, 0);
      } else {
        player.pos.set(x, y + 0.2, z);
        player.vel.set(0, 0, 0);
      }
      sound.playChime(false);
    },
    onCancelRace: () => {
      raceActive = false;
      cpMesh.visible = false;
      hud.showToast('已退出街头竞速');
    },
  });

  function requestPointerLockSafe() {
    try {
      if (renderer.domElement.requestPointerLock) {
        renderer.domElement.requestPointerLock();
      }
    } catch {
      // Ignore if sandboxed iframe blocks pointer lock — drag fallback works seamlessly!
    }
  }

  let bankCooldown = 0;
  let jewelryCooldown = 0;

  function tryVenueInteraction() {
    const pos = player.inVehicle ? player.inVehicle.pos : player.pos;
    if (bankCooldown <= 0 && Math.hypot(pos.x - world.bankZone.x, pos.z - world.bankZone.z) < world.bankZone.radius) {
      bankCooldown = 45;
      cash += 5000;
      aiManager.addWanted(3);
      sound.playChime(true);
      hud.showToast('翠湾中央银行金库得手！+$5,000 · 3★ 警车追捕！', 4.0);
      return true;
    }
    if (jewelryCooldown <= 0 && Math.hypot(pos.x - world.jewelryZone.x, pos.z - world.jewelryZone.z) < world.jewelryZone.radius) {
      jewelryCooldown = 35;
      cash += 3000;
      aiManager.addWanted(2);
      sound.playChime(true);
      hud.showToast('奥蕾莉亚珠宝行洗劫成功！+$3,000 · 2★ 通缉！', 3.8);
      return true;
    }
    return false;
  }

  // Input Listeners
  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (!gameStarted) return;

    if (e.code === 'Tab' || e.code === 'Escape') {
      e.preventDefault();
      hud.toggleMenu();
      return;
    }
    if (hud.menuOpen) return;

    if (e.code === 'KeyE') {
      if (!tryVenueInteraction()) handleVehicleToggle();
    } else if (e.code === 'KeyF') {
      handleVehicleToggle();
    } else if (e.code === 'KeyC') {
      camMode = (camMode + 1) % 3;
      const labels = ['追尾视角', '广角电影视角', '引擎盖视角'];
      hud.showToast(labels[camMode], 1.5);
    } else if (e.code === 'KeyH' && player.inVehicle) {
      sound.playHorn();
      aiManager.scarePedestriansNear(player.inVehicle.pos, 18);
    } else if (e.code === 'KeyL' && player.inVehicle) {
      player.inVehicle.headlightsOn = !player.inVehicle.headlightsOn;
      hud.showToast(player.inVehicle.headlightsOn ? '车灯已开启' : '车灯已关闭', 1.4);
    } else if (e.code === 'KeyQ' && player.inVehicle && player.inVehicle.type === 'police') {
      player.inVehicle.sirenOn = !player.inVehicle.sirenOn;
      hud.showToast(player.inVehicle.sirenOn ? '警笛已开启' : '警笛已关闭', 1.4);
    } else if (e.code === 'KeyR' && player.inVehicle) {
      player.inVehicle.pos.y = world.getGroundHeight(player.inVehicle.pos.x, player.inVehicle.pos.z, player.inVehicle.pos.y) + 0.5;
      player.inVehicle.vel.set(0, 0, 0);
      hud.showToast('载具已扶正', 1.4);
    } else if (e.code === 'KeyM') {
      sound.setMuted(!sound.muted);
      hud.setAudioLabel(sound.muted);
      hud.showToast(sound.muted ? '已静音' : '音效已开启', 1.4);
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));

  renderer.domElement.addEventListener('mousedown', (e) => {
    if (!gameStarted || hud.menuOpen) return;
    sound.init();
    if (!pointerLocked) {
      mouseDragging = true;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
      if (e.button === 0) requestPointerLockSafe();
    }
  });
  window.addEventListener('mouseup', () => { mouseDragging = false; });

  window.addEventListener('mousemove', (e) => {
    if (!gameStarted || hud.menuOpen) return;
    let dx = 0, dy = 0;
    if (pointerLocked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (mouseDragging) {
      dx = e.clientX - lastMouseX;
      dy = e.clientY - lastMouseY;
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    } else {
      return;
    }
    camYaw -= dx * 0.0026;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0022, -0.05, 1.15);
    manualOrbitTimer = 2.2;
  });

  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === renderer.domElement;
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  function findNearestVehicle(maxDist = 5.2) {
    let best = null;
    let bestDist = maxDist;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const d = player.pos.distanceTo(v.pos);
      if (d < bestDist) {
        bestDist = d;
        best = v;
      }
    }
    return best;
  }

  function handleVehicleToggle() {
    if (player.inVehicle) {
      player.exitVehicle(world);
      sound.playFootstep(false);
    } else {
      const nearest = findNearestVehicle(5.2);
      if (nearest) {
        const wasPolice = nearest.type === 'police';
        const wasAI = nearest.isAI;
        player.enterVehicle(nearest);
        camYaw = nearest.yaw + Math.PI; // Smoothly orient camera behind car
        sound.playChime(false);
        if (wasPolice) {
          aiManager.addWanted(2);
          hud.showToast('警车劫持 · 2★ 通缉！', 3.0);
        } else if (wasAI) {
          aiManager.addWanted(1);
          hud.showToast(`已征用 ${nearest.name} · 1★ 通缉`, 2.6);
        } else {
          hud.showToast(`正在驾驶 ${nearest.name}`, 2.0);
        }
      }
    }
  }

  function startStreetRace() {
    raceActive = true;
    raceIndex = 0;
    raceTime = 0;
    cpMesh.visible = true;
    placeCheckpointVisual();
    sound.playChime(true);
    hud.showToast('翠湾街头竞速开始！冲向金色光环', 3.2);
  }

  function placeCheckpointVisual() {
    const pt = RACE_ROUTE[raceIndex];
    const y = world.getGroundHeight(pt.x, pt.z, pt.hintY || 0);
    cpMesh.position.set(pt.x, y + 4.4, pt.z);
  }

  // FPS tracker
  let frameCount = 0;
  let fpsTimer = 0;
  let currentFps = 60;
  let elapsed = 0;
  let lastTime = performance.now();

  // Particle callback helpers
  const emitDriftSmoke = (x, y, z) => {
    particles.emit(
      x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8,
      (Math.random() - 0.5) * 1.4, 0.9 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4,
      '#d8dee6', 0.65, 0.55, 1.8, -0.4
    );
  };
  const emitNitroFlame = (x, y, z, vel) => {
    particles.emit(
      x, y, z,
      vel.x * 0.25 + (Math.random() - 0.5) * 1.2, 0.4, vel.z * 0.25 + (Math.random() - 0.5) * 1.2,
      Math.random() < 0.5 ? '#38d9c0' : '#60a5fa', 0.52, 0.22, -0.4, 0
    );
  };
  const emitWaterJet = (x, y, z) => {
    particles.emit(
      x + (Math.random() - 0.5) * 0.2, y + 0.3, z + (Math.random() - 0.5) * 0.2,
      (Math.random() - 0.5) * 2.2, 9.5 + Math.random() * 3.5, (Math.random() - 0.5) * 2.2,
      '#bae6fd', 0.42, 0.72, 0.9, 18
    );
  };
  const emitSparks = (pos) => {
    for (let i = 0; i < 6; i++) {
      particles.emit(
        pos.x, pos.y + 0.8, pos.z,
        (Math.random() - 0.5) * 9, 3 + Math.random() * 5, (Math.random() - 0.5) * 9,
        '#fde047', 0.26, 0.42, -0.2, 16
      );
    }
  };

  // Smooth camera vectors (zero per-frame allocations)
  const camTarget = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  const smoothCamPos = new THREE.Vector3(-42, 34, 215);

  function animate(now) {
    requestAnimationFrame(animate);

    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    elapsed += dt;

    // FPS Counter
    frameCount++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.5) {
      currentFps = Math.round(frameCount / fpsTimer);
      frameCount = 0;
      fpsTimer = 0;
    }

    const inp = keyMap();
    const activeVeh = player.inVehicle;

    // 1. Update Player or Active Vehicle
    if (gameStarted && !hud.menuOpen) {
      if (activeVeh) {
        const vInput = {
          throttle: (inp.forward ? 1 : 0) - (inp.backward ? 1 : 0),
          steer: (inp.left ? 1 : 0) - (inp.right ? 1 : 0),
          handbrake: inp.jump,
          boost: inp.sprint,
        };
        activeVeh.updatePhysics(dt, vInput, world, atmosphere.nightFactor, {
          onDriftSmoke: emitDriftSmoke,
          onNitroFlame: emitNitroFlame,
          onImpact: (spd, pos) => {
            sound.playImpact(spd);
            emitSparks(pos);
          },
          onPropSmash: (type) => {
            sound.playImpact(9);
            if (type === 'hydrant') {
              hud.showToast('消防栓爆裂！', 1.6);
            }
          },
          onStuntLanding: (dist) => {
            const reward = dist * 8;
            cash += reward;
            sound.playChime(true);
            hud.showToast(`飞车特技 ${dist}m · +$${reward}`, 3.0);
          },
          onWaterReset: (v) => {
            v.pos.set(0, 1.85, 184);
            v.vel.set(0, 0, 0);
            hud.showToast('载具落水 · 已拖回海滨大道', 2.4);
          },
        });
        player.pos.copy(activeVeh.pos);
      } else {
        player.update(dt, inp, camYaw, world, vehicles, (sprint) => sound.playFootstep(sprint));
      }
    }

    // 2. Update Living World AI (Traffic, Pedestrians, Police Chase)
    aiManager.update(dt, player.pos, activeVeh, atmosphere.nightFactor, (impact, otherVeh) => {
      sound.playImpact(impact);
      emitSparks(player.pos);
      if (impact > 11) {
        aiManager.addWanted(otherVeh.type === 'police' ? 2 : 1);
      }
    });

    // 3. World Activities (Cash Pickups, Pay 'n' Spray, Street Race)
    const pPos = activeVeh ? activeVeh.pos : player.pos;

    // Collectible Cash Briefcases
    for (let i = 0; i < world.cashPickups.length; i++) {
      const cp = world.cashPickups[i];
      if (!cp.collected && Math.hypot(pPos.x - cp.x, pPos.z - cp.z) < (activeVeh ? 3.5 : 2.1)) {
        cp.collected = true;
        cp.mesh.visible = false;
        cash += cp.value;
        sound.playChime(true);
        hud.showToast(`发现现金手提箱 · +$${cp.value}`, 2.6);
      }
    }

    // Pay 'n' Spray Garage (drive through to repaint & clear Wanted!)
    resprayCooldown = Math.max(0, resprayCooldown - dt);
    if (activeVeh && resprayCooldown <= 0) {
      const rs = world.resprayZone;
      if (Math.hypot(activeVeh.pos.x - rs.x, activeVeh.pos.z - rs.z) < rs.radius) {
        resprayCooldown = 5.0;
        const newColor = RESPRAY_COLORS[Math.floor(Math.random() * RESPRAY_COLORS.length)];
        activeVeh.setPaintColor(newColor);
        activeVeh.nitro = 1.0;
        aiManager.clearWanted();
        sound.playChime(true);
        hud.showToast('翠湾涂装完成 · 通缉已消除 & 氮气补满', 3.2);
      }
    }

    // Street Race Beacon & Checkpoints
    if (!raceActive && activeVeh) {
      const rz = world.raceStartZone;
      if (Math.hypot(activeVeh.pos.x - rz.x, activeVeh.pos.z - rz.z) < rz.radius) {
        startStreetRace();
      }
    } else if (raceActive) {
      raceTime += dt;
      cpMesh.rotation.y = elapsed * 2.2;
      const pt = RACE_ROUTE[raceIndex];
      if (Math.hypot(pPos.x - pt.x, pPos.z - pt.z) < 9.5) {
        raceIndex++;
        sound.playChime(true);
        if (raceIndex >= RACE_ROUTE.length) {
          raceActive = false;
          cpMesh.visible = false;
          cash += 1500;
          hud.showToast(`竞速完成！用时 ${raceTime.toFixed(1)}s · 奖金 +$1,500`, 4.2);
        } else {
          placeCheckpointVisual();
        }
      }
    }

    // 4. Update Dynamic Camera
    if (!gameStarted) {
      // Sweeping golden-hour aerial showcase over Verdant Bay skyline & coast
      const angle = elapsed * 0.11;
      camera.position.set(Math.sin(angle) * 145, 56 + Math.sin(elapsed * 0.25) * 8, 120 + Math.cos(angle) * 125);
      camera.lookAt(0, 14, 20);
    } else {
      manualOrbitTimer = Math.max(0, manualOrbitTimer - dt);

      // Gentle auto-align behind car heading while driving
      if (activeVeh && Math.abs(activeVeh.speed) > 3.5 && manualOrbitTimer <= 0) {
        const behindYaw = activeVeh.yaw + Math.PI;
        let diff = behindYaw - camYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camYaw += diff * Math.min(1, dt * 3.6);
      }

      if (activeVeh && camMode === 2) {
        // Hood / Bumper thrilling high-speed perspective
        const fwdX = Math.sin(activeVeh.yaw);
        const fwdZ = Math.cos(activeVeh.yaw);
        camera.position.set(
          activeVeh.pos.x + fwdX * 0.9,
          activeVeh.pos.y + activeVeh.spec.roofHeight + 0.12,
          activeVeh.pos.z + fwdZ * 0.9
        );
        camera.lookAt(
          activeVeh.pos.x + fwdX * 35,
          activeVeh.pos.y + 1.2,
          activeVeh.pos.z + fwdZ * 35
        );
      } else {
        const dist = activeVeh ? (camMode === 1 ? 11.2 : 7.8) : 4.6;
        const heightOffset = activeVeh ? 1.85 : 1.55;
        camTarget.set(pPos.x, pPos.y + heightOffset, pPos.z);

        const horiz = Math.cos(camPitch) * dist;
        desiredCamPos.set(
          camTarget.x + Math.sin(camYaw) * horiz,
          camTarget.y + Math.sin(camPitch) * dist + 0.65,
          camTarget.z + Math.cos(camYaw) * horiz
        );

        // Keep camera cleanly above ground/hills
        const camGround = world.getGroundHeight(desiredCamPos.x, desiredCamPos.z) + 0.9;
        if (desiredCamPos.y < camGround) desiredCamPos.y = camGround;

        smoothCamPos.lerp(desiredCamPos, Math.min(1, dt * 11));
        camera.position.copy(smoothCamPos);
        camera.lookAt(camTarget);
      }

      // Dynamic speed-reactive FOV for exhilarating sense of speed!
      const speedKmh = activeVeh ? activeVeh.getDisplayKmh() : 0;
      const targetFov = 62 + Math.min(16, (speedKmh / 180) * 16);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, Math.min(1, dt * 6));
        camera.updateProjectionMatrix();
      }
    }

    // 5. Update Pooled Player Headlight SpotLight
    if (activeVeh && (activeVeh.headlightsOn || atmosphere.nightFactor > 0.35)) {
      const fwdX = Math.sin(activeVeh.yaw);
      const fwdZ = Math.cos(activeVeh.yaw);
      playerHeadlight.intensity = 18 * (0.4 + atmosphere.nightFactor * 1.4);
      playerHeadlight.position.set(activeVeh.pos.x + fwdX * 2.2, activeVeh.pos.y + 1.1, activeVeh.pos.z + fwdZ * 2.2);
      playerHeadlight.target.position.set(activeVeh.pos.x + fwdX * 28, activeVeh.pos.y, activeVeh.pos.z + fwdZ * 28);
    } else {
      playerHeadlight.intensity = 0;
    }

    // 6. Update World Atmosphere, Ocean, Props, Particles, Sound & Minimalist HUD
    atmosphere.update(dt, pPos, camera.position);
    ocean.update(dt, atmosphere);
    world.update(dt, elapsed, atmosphere.nightFactor, emitWaterJet);
    particles.update(dt);
    sound.updateContinuous(dt, activeVeh, aiManager.policeAlertNearby);

    bankCooldown = Math.max(0, bankCooldown - dt);
    jewelryCooldown = Math.max(0, jewelryCooldown - dt);

    // Context prompt (only shown when relevant)
    let prompt = '';
    if (gameStarted) {
      if (bankCooldown <= 0 && Math.hypot(pPos.x - world.bankZone.x, pPos.z - world.bankZone.z) < world.bankZone.radius) {
        prompt = '[E] 劫掠翠湾中央银行金库 (+$5,000)';
      } else if (jewelryCooldown <= 0 && Math.hypot(pPos.x - world.jewelryZone.x, pPos.z - world.jewelryZone.z) < world.jewelryZone.radius) {
        prompt = '[E] 劫掠奥蕾莉亚珠宝行 (+$3,000)';
      } else if (!activeVeh) {
        const nearVeh = findNearestVehicle(5.2);
        if (nearVeh) prompt = `[F] 驾驶 ${nearVeh.name}`;
      } else if (activeVeh && !raceActive && Math.hypot(activeVeh.pos.x - world.raceStartZone.x, activeVeh.pos.z - world.raceStartZone.z) < 15) {
        prompt = '驶入金色光柱开始环岛高架竞速';
      }
    }

    hud.update(dt, {
      cash,
      clockText: atmosphere.getFormattedTime(),
      phaseLabel: atmosphere.getPhaseLabel(),
      timeOfDay: atmosphere.timeOfDay,
      fps: currentFps,
      wantedLevel: aiManager.wantedLevel,
      district: world.getDistrictName(pPos.x, pPos.z, pPos.y),
      prompt,
      vehicle: activeVeh,
      stamina: player.stamina,
      raceActive,
      raceIndex,
      raceTotal: RACE_ROUTE.length,
      raceTime,
      raceNextCheckpoint: raceActive ? RACE_ROUTE[raceIndex] : null,
      playerPos: pPos,
      cameraYaw: camYaw,
      world,
      vehicles,
    });

    renderer.render(scene, camera);
  }

  // Expose lightweight runtime diagnostics for verification
  window.__GAME__ = {
    getStats: () => ({
      fps: currentFps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      vehicles: vehicles.length,
      timeOfDay: atmosphere.getFormattedTime(),
      inVehicle: player.inVehicle ? player.inVehicle.name : null,
      pos: { x: Math.round(player.pos.x), y: Math.round(player.pos.y), z: Math.round(player.pos.z) },
    }),
    setTime: (h) => { atmosphere.autoCycle = false; atmosphere.setTimeOfDay(h, true); },
    enterNearest: () => handleVehicleToggle(),
  };

  requestAnimationFrame(animate);
}

bootstrap();
