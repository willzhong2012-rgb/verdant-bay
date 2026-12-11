import * as THREE from 'three';

const WATER_VERTEX = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float w1 = sin(wp.x * 0.042 + uTime * 1.15) * 0.15;
    float w2 = cos(wp.z * 0.056 - uTime * 0.95 + wp.x * 0.018) * 0.11;
    wp.y += (w1 + w2);
    vWaveHeight = w1 + w2;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogDensity;

  varying vec3 vWorldPos;
  varying float vWaveHeight;

  void main() {
    vec2 p = vWorldPos.xz;

    float nx =
      cos(p.x * 0.24 + uTime * 1.6 + sin(p.y * 0.11)) * 0.07 +
      cos(p.x * 0.62 - p.y * 0.41 + uTime * 2.3) * 0.045 +
      sin(p.x * 1.35 + p.y * 0.9 - uTime * 3.1) * 0.025;
    float nz =
      sin(p.y * 0.28 - uTime * 1.4 + cos(p.x * 0.13)) * 0.07 +
      sin(p.y * 0.58 + p.x * 0.37 - uTime * 2.1) * 0.045 +
      cos(p.y * 1.42 - p.x * 0.85 + uTime * 2.9) * 0.025;

    vec3 N = normalize(vec3(nx, 1.0, nz));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);

    float NdotV = max(dot(N, V), 0.001);
    float fresnel = clamp(0.06 + pow(1.0 - NdotV, 4.0) * 0.88, 0.0, 1.0);

    // 360° Island radial shallow-to-deep ocean transition (turquoise reef all around the island!)
    float islandR = length(vec2(p.x / 318.0, (p.y + 8.0) / 268.0));
    float shoreFactor = smoothstep(1.38, 0.90, islandR);
    vec3 deepColor = vec3(0.018, 0.11, 0.21);
    vec3 shallowColor = vec3(0.05, 0.38, 0.44);
    vec3 waterBase = mix(deepColor, shallowColor, shoreFactor);

    float sunLift = smoothstep(-0.08, 0.25, uSunDir.y);
    waterBase *= mix(0.28, 1.06, sunLift);

    vec3 R = reflect(-V, N);
    vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.55));
    vec3 col = mix(waterBase, skyRefl, fresnel);

    // Sparkling sun specular path
    vec3 H = normalize(L + V);
    float specBroad = pow(max(dot(N, H), 0.0), 48.0) * 0.35;
    float specSharp = pow(max(dot(N, H), 0.0), 360.0) * 2.3;
    col += uSunColor * (specBroad + specSharp) * smoothstep(-0.04, 0.08, uSunDir.y);

    // 360° Island shoreline surf foam ring!
    float foamRing = smoothstep(1.09, 0.98, islandR) * smoothstep(0.84, 0.96, islandR);
    float foamWave = smoothstep(0.18, 0.76, sin(islandR * 48.0 - uTime * 2.2 + sin(p.x * 0.04)) * 0.5 + 0.5 + vWaveHeight * 2.2);
    col = mix(col, vec3(0.88, 0.94, 0.97) * mix(0.35, 1.0, sunLift), foamRing * foamWave * 0.42);

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

    gl_FragColor = vec4(col, 0.95);
  }
`;

export class OceanSystem {
  constructor(scene) {
    this.waterLevel = -1.65;
    this.uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.5, 0.3, -0.7) },
      uSunColor: { value: new THREE.Color('#ffd093') },
      uSkyZenith: { value: new THREE.Color('#1d5fa3') },
      uSkyHorizon: { value: new THREE.Color('#f4a269') },
      uFogColor: { value: new THREE.Color('#f4a269') },
      uFogDensity: { value: 0.00132 },
    };

    // Vast 3400x3400 ocean completely encircling Verdant Island on all 360°!
    const geo = new THREE.PlaneGeometry(3400, 3400, 80, 80);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERTEX,
      fragmentShader: WATER_FRAGMENT,
      uniforms: this.uniforms,
      transparent: true,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(0, this.waterLevel, 0);
    this.mesh.receiveShadow = false;
    scene.add(this.mesh);
  }

  update(dt, atmosphere) {
    this.uniforms.uTime.value += dt;
    this.uniforms.uSunDir.value.copy(atmosphere.sunDirection);
    this.uniforms.uSunColor.value.copy(atmosphere.sunColor);
    this.uniforms.uSkyZenith.value.copy(atmosphere.zenithColor);
    this.uniforms.uSkyHorizon.value.copy(atmosphere.horizonColor);
    this.uniforms.uFogColor.value.copy(atmosphere.fog.color);
    this.uniforms.uFogDensity.value = atmosphere.fog.density;
  }
}
