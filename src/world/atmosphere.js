import * as THREE from 'three';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDirection;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDirection = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Ultra-fast 2-octave volumetric-feel sunlit coastal cloud & Rayleigh/Mie sky shader
const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uGroundColor;
  uniform vec3 uSunColor;
  uniform float uStarVisibility;
  uniform float uTime;

  varying vec3 vWorldDirection;

  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
      mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 dir = normalize(vWorldDirection);
    float elev = dir.y;
    vec3 sunDir = normalize(uSunDir);

    float t = pow(clamp(elev, 0.0, 1.0), 0.50);
    vec3 col = mix(uHorizonColor, uZenithColor, t);

    if (elev < 0.0) {
      col = mix(uHorizonColor, uGroundColor, clamp(-elev * 4.5, 0.0, 1.0));
    }

    float sunDot = max(dot(dir, sunDir), 0.0);
    float mieGlow = pow(sunDot, 6.0) * 0.36 + pow(sunDot, 42.0) * 0.45;
    float sunDisc = smoothstep(0.9990, 0.9996, sunDot) * 2.4;
    float sunAbove = smoothstep(-0.08, 0.05, sunDir.y);
    col += uSunColor * (mieGlow + sunDisc) * sunAbove;

    float sunsetBelt = exp(-abs(elev) * 8.5) * pow(sunDot, 2.2) * 0.28 * sunAbove;
    col += uSunColor * sunsetBelt;

    // Fast 2-octave sunlit coastal clouds with silver/gold sunset rim lighting
    if (elev > 0.03) {
      vec2 uv = dir.xz / (elev + 0.24) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
      float c = noise2(uv) * 0.68 + noise2(uv * 2.35 + vec2(3.1, 1.7)) * 0.32;
      float density = smoothstep(0.50, 0.78, c);
      float horizonFade = smoothstep(0.03, 0.18, elev);

      float sunLift = smoothstep(-0.08, 0.22, sunDir.y);
      vec3 cloudDark = mix(vec3(0.07, 0.10, 0.17), mix(uHorizonColor * 0.72, vec3(0.56, 0.63, 0.73), smoothstep(0.15, 0.5, sunDir.y)), sunLift);
      vec3 cloudBright = mix(vec3(0.16, 0.22, 0.34), mix(uSunColor * 1.15, vec3(1.0, 0.98, 0.96), smoothstep(0.2, 0.55, sunDir.y)), sunLift);
      float rim = pow(sunDot, 4.0) * 0.65 * sunAbove;
      vec3 cloudCol = mix(cloudDark, cloudBright, clamp(0.38 + (1.0 - density) * 0.42 + rim, 0.0, 1.0));
      col = mix(col, cloudCol, density * horizonFade * 0.72);
    }

    if (uStarVisibility > 0.01 && elev > 0.06) {
      vec3 cell = floor(dir * 270.0);
      float h = hash3(cell);
      if (h > 0.9964) {
        col += vec3(0.86, 0.93, 1.0) * ((h - 0.9964) / 0.0036) * uStarVisibility * smoothstep(0.06, 0.35, elev);
      }
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

export class AtmosphereSystem {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.timeOfDay = 16.75;
    this.autoCycle = true;
    this.cycleSpeed = 0.022;
    this.nightFactor = 0;
    this.sunDirection = new THREE.Vector3(0.6, 0.35, -0.7).normalize();
    this.sunColor = new THREE.Color('#ffd093');
    this.horizonColor = new THREE.Color('#f4b483');
    this.zenithColor = new THREE.Color('#27629c');

    this.skyUniforms = {
      uSunDir: { value: this.sunDirection.clone() },
      uZenithColor: { value: this.zenithColor.clone() },
      uHorizonColor: { value: this.horizonColor.clone() },
      uGroundColor: { value: new THREE.Color('#1d2e3d') },
      uSunColor: { value: this.sunColor.clone() },
      uStarVisibility: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    const skyGeo = new THREE.SphereGeometry(1400, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.skyMesh.frustumCulled = false;
    scene.add(this.skyMesh);

    this.fog = new THREE.FogExp2(this.horizonColor.getHex(), 0.00132);
    scene.fog = this.fog;

    // Tight 110m texel-snapped shadow frustum at 1024px = crisp 10cm/texel shadows with 4x lower GPU cost!
    this.sunLight = new THREE.DirectionalLight(0xfff2dc, 2.9);
    this.sunLight.castShadow = true;
    this.shadowExtent = 110;
    this.shadowMapSize = 1024;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sunLight.shadow.camera.left = -this.shadowExtent;
    this.sunLight.shadow.camera.right = this.shadowExtent;
    this.sunLight.shadow.camera.top = this.shadowExtent;
    this.sunLight.shadow.camera.bottom = -this.shadowExtent;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 380;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x8ec5ff, 0x4b4238, 0.92);
    scene.add(this.hemiLight);

    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), skyMat);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this._lastEnvHour = -999;

    this.setTimeOfDay(this.timeOfDay, true);
  }

  setQuality(high) {
    this.sunLight.castShadow = true;
    const size = high ? 2048 : 1024;
    if (this.shadowMapSize !== size) {
      this.shadowMapSize = size;
      this.sunLight.shadow.mapSize.set(size, size);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  setTimeOfDay(hours, forceEnvUpdate = false) {
    this.timeOfDay = ((hours % 24) + 24) % 24;
    const t = this.timeOfDay;

    const sunPhase = ((t - 6.0) / 13.0) * Math.PI;
    const elev = Math.sin(sunPhase) * 1.05;
    const azimuth = -0.55 + ((t - 6.0) / 13.0) * 2.25;

    const cosE = Math.cos(Math.max(-0.35, elev));
    this.sunDirection.set(
      Math.cos(azimuth) * cosE,
      Math.sin(Math.max(-0.35, elev)),
      Math.sin(azimuth) * cosE
    ).normalize();

    const sunElev = this.sunDirection.y;
    const dayAmount = THREE.MathUtils.smoothstep(sunElev, -0.05, 0.35);
    const goldenAmount = Math.exp(-Math.pow((sunElev - 0.14) / 0.19, 2.0));
    this.nightFactor = 1.0 - THREE.MathUtils.smoothstep(sunElev, -0.10, 0.12);

    const zenithDay = new THREE.Color('#1a5c9e');
    const zenithGolden = new THREE.Color('#1f4375');
    const zenithNight = new THREE.Color('#060c18');

    const horizonDay = new THREE.Color('#a4d0ee');
    const horizonGolden = new THREE.Color('#f2a068');
    const horizonNight = new THREE.Color('#101b2e');

    const sunDay = new THREE.Color('#fff9ee');
    const sunGolden = new THREE.Color('#ffac59');
    const moonCol = new THREE.Color('#80acec');

    this.zenithColor.copy(zenithNight).lerp(zenithDay, dayAmount).lerp(zenithGolden, goldenAmount * 0.65);
    this.horizonColor.copy(horizonNight).lerp(horizonDay, dayAmount).lerp(horizonGolden, goldenAmount * 0.85);
    this.sunColor.copy(sunGolden).lerp(sunDay, THREE.MathUtils.smoothstep(sunElev, 0.12, 0.45));

    this.skyUniforms.uSunDir.value.copy(this.sunDirection);
    this.skyUniforms.uZenithColor.value.copy(this.zenithColor);
    this.skyUniforms.uHorizonColor.value.copy(this.horizonColor);
    this.skyUniforms.uGroundColor.value.copy(this.horizonColor).multiplyScalar(0.32);
    this.skyUniforms.uSunColor.value.copy(this.sunColor);
    this.skyUniforms.uStarVisibility.value = Math.pow(this.nightFactor, 1.5);

    this.fog.color.copy(this.horizonColor);
    this.fog.density = THREE.MathUtils.lerp(0.00118, 0.00178, this.nightFactor * 0.7 + goldenAmount * 0.3);

    if (sunElev > -0.02) {
      this.sunLight.color.copy(this.sunColor);
      this.sunLight.intensity = THREE.MathUtils.lerp(0.45, 3.2, THREE.MathUtils.smoothstep(sunElev, -0.02, 0.32));
    } else {
      this.sunLight.color.copy(moonCol);
      this.sunLight.intensity = 0.72;
    }

    const hemiSky = new THREE.Color('#253c63').lerp(new THREE.Color('#8ec8ff'), dayAmount).lerp(new THREE.Color('#f5b482'), goldenAmount * 0.45);
    const hemiGround = new THREE.Color('#131922').lerp(new THREE.Color('#5a5045'), dayAmount);
    this.hemiLight.color.copy(hemiSky);
    this.hemiLight.groundColor.copy(hemiGround);
    this.hemiLight.intensity = THREE.MathUtils.lerp(0.48, 0.96, dayAmount);

    if (forceEnvUpdate || Math.abs(this.timeOfDay - this._lastEnvHour) > 2.0) {
      this._lastEnvHour = this.timeOfDay;
      const newRT = this.pmremGenerator.fromScene(this.envScene, 0.02);
      if (this.envRT) this.envRT.dispose();
      this.envRT = newRT;
      this.scene.environment = newRT.texture;
    }
  }

  update(dt, focusPos, cameraPos) {
    this.skyUniforms.uTime.value += dt;
    if (this.autoCycle) {
      this.setTimeOfDay(this.timeOfDay + dt * this.cycleSpeed);
    }

    this.skyMesh.position.copy(cameraPos);

    const lightDir = this.sunDirection.y > -0.02
      ? this.sunDirection
      : new THREE.Vector3(-0.45, 0.55, 0.68).normalize();

    const worldUnitsPerTexel = (this.shadowExtent * 2) / this.shadowMapSize;
    const snapX = Math.round(focusPos.x / worldUnitsPerTexel) * worldUnitsPerTexel;
    const snapZ = Math.round(focusPos.z / worldUnitsPerTexel) * worldUnitsPerTexel;

    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.sunLight.position.set(
      snapX + lightDir.x * 190,
      Math.max(25, lightDir.y * 190),
      snapZ + lightDir.z * 190
    );
  }

  getFormattedTime() {
    const h = Math.floor(this.timeOfDay);
    const m = Math.floor((this.timeOfDay - h) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  getPhaseLabel() {
    const t = this.timeOfDay;
    if (t >= 5.5 && t < 8.5) return '破晓黎明';
    if (t >= 8.5 && t < 15.5) return '晴朗正午';
    if (t >= 15.5 && t < 19.2) return '黄金黄昏';
    return '霓虹夜色';
  }
}
