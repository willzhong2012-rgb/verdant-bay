/**
 * Fast, deterministic 2D Gradient/Value Fractal Noise, Domain Warping,
 * and Ridged Multifractal utilities — zero regular sine-wave artifacts!
 */

function hash2(ix, iz) {
  let n = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function valueNoise2D(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fade(fx);
  const v = fade(fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

/**
 * Multi-octave Fractal Brownian Motion (fBm) in [-1, 1]
 */
export function fbm2D(x, z, octaves = 5, lacunarity = 2.04, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    // Rotate each octave slightly to eliminate any axis-aligned grid artifacts!
    const rx = x * freq * 0.8 - z * freq * 0.6;
    const rz = x * freq * 0.6 + z * freq * 0.8;
    sum += valueNoise2D(rx + i * 17.3, rz - i * 11.7) * amp;
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }
  return sum / norm;
}

/**
 * Ridged Multifractal Noise for realistic eroded geological mountain ridges & canyons [0, 1]
 */
export function ridged2D(x, z, octaves = 4) {
  let sum = 0;
  let amp = 0.55;
  let freq = 1.0;
  let weight = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const rx = x * freq * 0.8 - z * freq * 0.6;
    const rz = x * freq * 0.6 + z * freq * 0.8;
    let n = 1.0 - Math.abs(valueNoise2D(rx - i * 23.1, rz + i * 19.4));
    n = n * n * weight;
    weight = Math.max(0.15, Math.min(1.0, n * 1.8));
    sum += n * amp;
    norm += amp;
    freq *= 2.12;
    amp *= 0.48;
  }
  return sum / norm;
}

/**
 * Domain-warped fBm for organic natural landforms, warped coastlines, and erosion valleys
 */
export function warpedFbm2D(x, z, warpAmp = 0.85) {
  const wx = fbm2D(x * 0.6 + 5.2, z * 0.6 + 1.3, 3);
  const wz = fbm2D(x * 0.6 - 2.8, z * 0.6 + 8.7, 3);
  return fbm2D(x + wx * warpAmp, z + wz * warpAmp, 4);
}
