import { getIslandNormalizedRadius } from '../world/terrain.js';

/**
 * Minimalist HUD & live rotating 360° Curved-Road Island Radar Minimap controller.
 */
export class HUDController {
  constructor(actions) {
    this.actions = actions;

    this.titleOverlay = document.getElementById('title-overlay');
    this.hudRoot = document.getElementById('hud');
    this.menuDrawer = document.getElementById('menu-drawer');

    this.elCash = document.getElementById('hud-cash');
    this.elClock = document.getElementById('hud-clock');
    this.elFps = document.getElementById('hud-fps');
    this.elWanted = document.getElementById('wanted-stars');

    this.elDistrict = document.getElementById('district-banner');
    this.elToast = document.getElementById('event-toast');
    this.elPrompt = document.getElementById('prompt-pill');

    this.elSpeedoWrap = document.getElementById('speedo-wrap');
    this.elSpeedVal = document.getElementById('speed-val');
    this.elVehName = document.getElementById('veh-name');
    this.elVehGear = document.getElementById('veh-gear');
    this.elNitroFill = document.getElementById('nitro-fill');

    this.elFootWrap = document.getElementById('foot-wrap');
    this.elStaminaFill = document.getElementById('stamina-fill');

    this.elRaceHud = document.getElementById('race-hud');
    this.elRaceCp = document.getElementById('race-cp');
    this.elRaceTimer = document.getElementById('race-timer');

    this.sliderTime = document.getElementById('slider-time');
    this.elTimeReadout = document.getElementById('time-readout');
    this.btnQuality = document.getElementById('btn-quality');
    this.btnAudio = document.getElementById('btn-audio');

    this.mapCanvas = document.getElementById('minimap');
    this.mapCtx = this.mapCanvas.getContext('2d');
    this.elNorth = document.getElementById('minimap-north');

    this.toastTimer = 0;
    this.districtTimer = 0;
    this.lastDistrict = '';
    this.menuOpen = false;
    this.highQuality = true;
    this.audioOn = true;

    this.islandOutline = this._computeIslandContour();
    this._bindEvents();
  }

  _computeIslandContour() {
    const pts = [];
    const steps = 64;
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      let lo = 160, hi = 430;
      for (let it = 0; it < 8; it++) {
        const mid = (lo + hi) * 0.5;
        if (getIslandNormalizedRadius(cos * mid, sin * mid - 6) < 0.99) lo = mid;
        else hi = mid;
      }
      pts.push([cos * lo, sin * lo - 6]);
    }
    return pts;
  }

  _bindEvents() {
    document.getElementById('btn-play').addEventListener('click', () => {
      this.titleOverlay.classList.remove('overlay-visible');
      this.titleOverlay.classList.add('overlay-hidden');
      this.hudRoot.classList.remove('hud-hidden');
      this.actions.onStartGame();
    });

    document.getElementById('btn-menu').addEventListener('click', () => this.toggleMenu(true));
    document.getElementById('btn-close-menu').addEventListener('click', () => this.toggleMenu(false));
    document.getElementById('btn-resume').addEventListener('click', () => this.toggleMenu(false));
    document.getElementById('btn-cancel-race').addEventListener('click', () => this.actions.onCancelRace());

    this.sliderTime.addEventListener('input', (e) => {
      const h = parseFloat(e.target.value);
      this.actions.onSetTime(h);
      this._highlightTimeChip(-1);
    });

    document.querySelectorAll('[data-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const h = parseFloat(btn.dataset.time);
        this.sliderTime.value = h;
        this.actions.onSetTime(h);
        this._highlightTimeChip(h);
      });
    });

    document.querySelectorAll('[data-spawn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.actions.onSpawnVehicle(btn.dataset.spawn);
        this.toggleMenu(false);
      });
    });

    document.querySelectorAll('[data-tp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [x, z] = btn.dataset.tp.split(',').map(Number);
        this.actions.onTeleport(x, z);
        this.toggleMenu(false);
      });
    });

    this.btnQuality.addEventListener('click', () => {
      this.highQuality = !this.highQuality;
      this.btnQuality.textContent = this.highQuality ? '画质: 高 (光影全开)' : '画质: 流畅 (极低负载)';
      this.actions.onToggleQuality(this.highQuality);
    });

    this.btnAudio.addEventListener('click', () => {
      this.audioOn = !this.audioOn;
      this.btnAudio.textContent = this.audioOn ? '音效: 开启' : '音效: 静音';
      this.actions.onToggleAudio(!this.audioOn);
    });

    document.getElementById('btn-clear-wanted').addEventListener('click', () => {
      this.actions.onClearWanted();
      this.toggleMenu(false);
    });
  }

  _highlightTimeChip(hour) {
    document.querySelectorAll('[data-time]').forEach((btn) => {
      btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.time) - hour) < 0.1);
    });
  }

  toggleMenu(forceState = null) {
    this.menuOpen = forceState !== null ? forceState : !this.menuOpen;
    this.menuDrawer.classList.toggle('menu-hidden', !this.menuOpen);
    this.actions.onMenuToggle(this.menuOpen);
  }

  setAudioLabel(muted) {
    this.audioOn = !muted;
    this.btnAudio.textContent = this.audioOn ? '音效: 开启' : '音效: 静音';
  }

  showToast(text, duration = 2.6) {
    this.elToast.textContent = text;
    this.elToast.classList.remove('toast-hidden');
    this.toastTimer = duration;
  }

  update(dt, state) {
    this.elCash.textContent = `$${state.cash.toLocaleString()}`;
    this.elClock.textContent = state.clockText;
    this.elFps.textContent = `${state.fps} FPS`;
    if (this.menuOpen) {
      this.elTimeReadout.textContent = `${state.clockText} · ${state.phaseLabel}`;
      this.sliderTime.value = state.timeOfDay;
    }

    if (state.wantedLevel > 0) {
      this.elWanted.classList.remove('wanted-hidden');
      let html = '';
      for (let i = 1; i <= 5; i++) {
        html += `<span class="${i <= state.wantedLevel ? 'star-active' : 'star-dim'}">★</span>`;
      }
      this.elWanted.innerHTML = html;
    } else {
      this.elWanted.classList.add('wanted-hidden');
    }

    if (state.district !== this.lastDistrict) {
      this.lastDistrict = state.district;
      this.elDistrict.textContent = state.district;
      this.elDistrict.classList.remove('banner-hidden');
      this.districtTimer = 3.2;
    }
    if (this.districtTimer > 0) {
      this.districtTimer -= dt;
      if (this.districtTimer <= 0) this.elDistrict.classList.add('banner-hidden');
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.elToast.classList.add('toast-hidden');
    }

    if (state.prompt) {
      this.elPrompt.textContent = state.prompt;
      this.elPrompt.classList.remove('prompt-hidden');
    } else {
      this.elPrompt.classList.add('prompt-hidden');
    }

    if (state.vehicle) {
      this.elSpeedoWrap.classList.remove('speedo-hidden');
      this.elFootWrap.classList.add('foot-hidden');
      this.elSpeedVal.textContent = state.vehicle.getDisplayKmh();
      this.elVehName.textContent = state.vehicle.name;
      this.elVehGear.textContent = state.vehicle.getGearLabel();
      this.elNitroFill.style.width = `${Math.round(state.vehicle.nitro * 100)}%`;
    } else {
      this.elSpeedoWrap.classList.add('speedo-hidden');
      this.elFootWrap.classList.remove('foot-hidden');
      this.elStaminaFill.style.width = `${Math.round(state.stamina * 100)}%`;
    }

    if (state.raceActive) {
      this.elRaceHud.classList.remove('race-hidden');
      this.elRaceCp.textContent = `${state.raceIndex} / ${state.raceTotal}`;
      const mins = Math.floor(state.raceTime / 60);
      const secs = (state.raceTime % 60).toFixed(1).padStart(4, '0');
      this.elRaceTimer.textContent = `${String(mins).padStart(2, '0')}:${secs}`;
    } else {
      this.elRaceHud.classList.add('race-hidden');
    }

    this._drawMinimap(state);
  }

  _strokePolyline(ctx, samples, width, color, closed = false) {
    if (!samples || samples.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(samples[0].x, samples[0].z);
    for (let i = 1; i < samples.length; i += 2) ctx.lineTo(samples[i].x, samples[i].z);
    if (closed) ctx.closePath();
    ctx.stroke();
  }

  _drawMinimap(state) {
    const ctx = this.mapCtx;
    const W = this.mapCanvas.width;
    const H = this.mapCanvas.height;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const scale = 0.44;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx, 0, Math.PI * 2);
    ctx.clip();

    // 360° Deep Ocean background
    ctx.fillStyle = '#0c2f45';
    ctx.fillRect(0, 0, W, H);

    ctx.translate(cx, cy);
    ctx.rotate(state.cameraYaw);
    ctx.scale(scale, scale);
    ctx.translate(-state.playerPos.x, -state.playerPos.z);

    // 1. Organic 360° Island Landmass Silhouette
    ctx.fillStyle = '#243038';
    ctx.beginPath();
    this.islandOutline.forEach(([x, z], i) => (i === 0 ? ctx.moveTo(x, z) : ctx.lineTo(x, z)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#7c6f58';
    ctx.lineWidth = 8;
    ctx.stroke();

    // Wooden Pier
    ctx.fillStyle = '#8b6b4d';
    ctx.fillRect(-7.5, 198, 15, 95);

    // Grand Circular Civic Plaza
    ctx.fillStyle = '#365c40';
    ctx.beginPath();
    ctx.arc(state.world.plazaCenter.x, state.world.plazaCenter.z, 29, 0, Math.PI * 2);
    ctx.fill();

    // 2. Curved Ring Coastal Highway + Radial Boulevards + Roundabout!
    this._strokePolyline(ctx, state.world.ringHighwaySamples, 18, '#536070', true);
    for (const road of state.world.arterialRoads) {
      this._strokePolyline(ctx, road, 12.5, '#3b4757', false);
    }
    this._strokePolyline(ctx, state.world.roundaboutSamples, 13.5, '#475569', true);

    // 3. Sweeping S-Curve Elevated Viaduct Overpass!
    this._strokePolyline(ctx, state.world.viaductSamples, 14, '#8b7355', false);
    this._strokePolyline(ctx, state.world.viaductSamples, 2.4, '#f5a623', false);

    // 4. Irregular Polygonal & Circular Building Footprints!
    for (const sh of state.world.minimapShapes) {
      ctx.fillStyle = sh.tag === 'P' ? 'rgba(59, 130, 246, 0.42)' : 'rgba(203, 213, 225, 0.24)';
      if (sh.kind === 'circle') {
        ctx.beginPath();
        ctx.arc(sh.x, sh.z, sh.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (sh.pts) {
        ctx.save();
        ctx.translate(sh.x, sh.z);
        ctx.rotate(-sh.rot);
        ctx.beginPath();
        sh.pts.forEach(([px, pz], i) => (i === 0 ? ctx.moveTo(px, -pz) : ctx.lineTo(px, -pz)));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 5. Landmark Pins (Bank Gold, Jewelry Pink, Respray Cyan, Race Amber)
    const drawPin = (x, z, color, r = 8.5) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#0b1018'; ctx.lineWidth = 2; ctx.stroke();
    };
    drawPin(state.world.bankZone.x, state.world.bankZone.z, '#f5c24b', 9);
    drawPin(state.world.jewelryZone.x, state.world.jewelryZone.z, '#f472b6', 9);
    drawPin(state.world.resprayZone.x, state.world.resprayZone.z, '#38d9c0', 8);

    const targetRacePt = state.raceActive ? state.raceNextCheckpoint : state.world.raceStartZone;
    if (targetRacePt) drawPin(targetRacePt.x, targetRacePt.z, '#f5a623', 9);

    ctx.fillStyle = '#5ce08a';
    for (const cp of state.world.cashPickups) {
      if (!cp.collected) {
        ctx.beginPath(); ctx.arc(cp.x, cp.z, 4.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    const flashBlue = Math.floor(performance.now() / 220) % 2 === 0;
    for (const v of state.vehicles) {
      if (v.isPlayerControlled) continue;
      if (v.type === 'police' && v.sirenOn) {
        ctx.fillStyle = flashBlue ? '#3b82f6' : '#ef4444';
        ctx.beginPath(); ctx.arc(v.pos.x, v.pos.z, 6.5, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(241, 245, 249, 0.55)';
        ctx.beginPath(); ctx.arc(v.pos.x, v.pos.z, 3.6, 0, Math.PI * 2); ctx.fill();
      }
    }

    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7); ctx.lineTo(5.5, 6); ctx.lineTo(0, 3.2); ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const northAngle = state.cameraYaw - Math.PI * 0.5;
    const nr = 68;
    this.elNorth.style.left = `${78 + Math.cos(northAngle) * nr}px`;
    this.elNorth.style.top = `${78 + Math.sin(northAngle) * nr}px`;
    this.elNorth.style.transform = 'translate(-50%, -50%)';
  }
}
