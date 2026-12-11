import * as THREE from 'three';
import { fbm2D } from './noise.js';

function createCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(canvas, { repeatX = 1, repeatY = 1, srgb = true, anisotropy = 8, clamp = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function heightCanvasToNormalCanvas(heightCanvas, strength = 2.6) {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const out = createCanvas(w, h);
  const dstImg = out.ctx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x, y) => {
    const cx = ((x % w) + w) % w;
    const cy = ((y % h) + h) % h;
    return src[(cy * w + cx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hU = sample(x, y - 1);
      const hD = sample(x, y + 1);
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, dz);
      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  out.ctx.putImageData(dstImg, 0, 0);
  return out.canvas;
}

/**
 * Generates weathered urban PBR textures (with fractal dirt/grime, rain streaks,
 * mortar noise, multi-scale terrain grit) AND realistic human skin/face/fabric textures.
 */
export function createTextureLibrary(maxAnisotropy = 8) {
  const aniso = Math.min(8, maxAnisotropy);
  const lib = {};

  // 1. Weathered Asphalt Road (Albedo + Normal + Roughness)
  {
    const W = 512, H = 512;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    const rgh = createCanvas(W, H);

    col.ctx.fillStyle = '#2c3037';
    col.ctx.fillRect(0, 0, W, H);
    hgt.ctx.fillStyle = '#808080';
    hgt.ctx.fillRect(0, 0, W, H);
    rgh.ctx.fillStyle = '#d4d4d4';
    rgh.ctx.fillRect(0, 0, W, H);

    // Subtle organic asphalt patches & oil stains
    for (let p = 0; p < 18; p++) {
      const px = Math.random() * W, py = Math.random() * H;
      const pr = 22 + Math.random() * 55;
      const g = col.ctx.createRadialGradient(px, py, 2, px, py, pr);
      g.addColorStop(0, Math.random() < 0.5 ? 'rgba(18,20,25,0.22)' : 'rgba(65,70,78,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      col.ctx.fillStyle = g;
      col.ctx.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    }

    for (let i = 0; i < 24000; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const v = 30 + Math.floor(Math.random() * 30);
      col.ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      col.ctx.fillRect(x, y, 2, 2);
      const hv = 96 + Math.floor(Math.random() * 62);
      hgt.ctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hgt.ctx.fillRect(x, y, 2, 2);
    }

    // Worn tire tracks
    const drawTrack = (x) => {
      const g = col.ctx.createLinearGradient(x - 34, 0, x + 34, 0);
      g.addColorStop(0, 'rgba(10,12,16,0)');
      g.addColorStop(0.5, 'rgba(10,12,16,0.28)');
      g.addColorStop(1, 'rgba(10,12,16,0)');
      col.ctx.fillStyle = g;
      col.ctx.fillRect(x - 34, 0, 68, H);

      const rg = rgh.ctx.createLinearGradient(x - 32, 0, x + 32, 0);
      rg.addColorStop(0, 'rgba(150,150,150,0)');
      rg.addColorStop(0.5, 'rgba(140,140,140,0.68)');
      rg.addColorStop(1, 'rgba(150,150,150,0)');
      rgh.ctx.fillStyle = rg;
      rgh.ctx.fillRect(x - 32, 0, 64, H);
    };
    drawTrack(104); drawTrack(182); drawTrack(330); drawTrack(408);

    // Tar repair seams
    col.ctx.strokeStyle = 'rgba(12, 14, 18, 0.62)';
    col.ctx.lineWidth = 1.8;
    for (let c = 0; c < 8; c++) {
      let cx = 36 + Math.random() * (W - 72);
      let cy = Math.random() * H;
      col.ctx.beginPath();
      col.ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) {
        cx += (Math.random() - 0.5) * 26;
        cy += 10 + Math.random() * 22;
        col.ctx.lineTo(cx, cy);
      }
      col.ctx.stroke();
    }

    // Slightly weathered road markings
    col.ctx.fillStyle = 'rgba(228, 232, 236, 0.78)';
    col.ctx.fillRect(14, 0, 5, H);
    col.ctx.fillRect(493, 0, 5, H);

    col.ctx.fillStyle = '#dfa834';
    col.ctx.fillRect(247, 0, 6, H);
    col.ctx.fillRect(259, 0, 6, H);

    col.ctx.fillStyle = 'rgba(232, 238, 244, 0.66)';
    for (let y = 18; y < H; y += 92) {
      col.ctx.fillRect(132, y, 4, 42);
      col.ctx.fillRect(376, y, 4, 42);
    }

    lib.road = finalizeTexture(col.canvas, { anisotropy: aniso });
    lib.roadNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 1.9), { srgb: false, anisotropy: aniso });
    lib.roadRough = finalizeTexture(rgh.canvas, { srgb: false, anisotropy: aniso });
  }

  // 2. Intersection Asphalt with Crosswalks & Storm Drain
  {
    const W = 512, H = 512;
    const col = createCanvas(W, H);
    col.ctx.fillStyle = '#2a2e35';
    col.ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 16000; i++) {
      const v = 30 + Math.floor(Math.random() * 26);
      col.ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      col.ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    col.ctx.fillStyle = 'rgba(232, 236, 240, 0.78)';
    for (let i = 42; i <= 462; i += 34) {
      col.ctx.fillRect(i, 10, 16, 48);
      col.ctx.fillRect(i, 454, 16, 48);
      col.ctx.fillRect(10, i, 48, 16);
      col.ctx.fillRect(454, i, 48, 16);
    }
    col.ctx.fillStyle = 'rgba(240, 243, 247, 0.82)';
    col.ctx.fillRect(256, 66, 198, 7);
    col.ctx.fillRect(58, 439, 198, 7);
    col.ctx.fillRect(66, 58, 7, 198);
    col.ctx.fillRect(439, 256, 7, 198);

    col.ctx.fillStyle = '#3b414a';
    col.ctx.beginPath(); col.ctx.arc(210, 220, 12, 0, Math.PI * 2); col.ctx.fill();
    col.ctx.strokeStyle = '#1b1f25'; col.ctx.lineWidth = 2; col.ctx.stroke();

    lib.intersection = finalizeTexture(col.canvas, { anisotropy: aniso });
  }

  // 3. Weathered Concrete Sidewalk Pavers (Albedo + Normal)
  {
    const W = 512, H = 512;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    col.ctx.fillStyle = '#9ca2a8';
    col.ctx.fillRect(0, 0, W, H);
    hgt.ctx.fillStyle = '#d0d0d0';
    hgt.ctx.fillRect(0, 0, W, H);

    for (let ty = 0; ty < 4; ty++) {
      for (let tx = 0; tx < 4; tx++) {
        const shade = 144 + Math.floor(Math.random() * 24);
        col.ctx.fillStyle = `rgb(${shade},${shade + 1},${shade - 2})`;
        col.ctx.fillRect(tx * 128 + 3, ty * 128 + 3, 122, 122);
      }
    }
    for (let i = 0; i < 14000; i++) {
      const v = 122 + Math.floor(Math.random() * 48);
      col.ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      col.ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
    col.ctx.strokeStyle = 'rgba(46, 52, 60, 0.58)';
    col.ctx.lineWidth = 4;
    hgt.ctx.strokeStyle = '#2c2c2c';
    hgt.ctx.lineWidth = 6;
    for (let p = 0; p <= W; p += 128) {
      col.ctx.beginPath(); col.ctx.moveTo(p, 0); col.ctx.lineTo(p, H); col.ctx.stroke();
      col.ctx.beginPath(); col.ctx.moveTo(0, p); col.ctx.lineTo(W, p); col.ctx.stroke();
      hgt.ctx.beginPath(); hgt.ctx.moveTo(p, 0); hgt.ctx.lineTo(p, H); hgt.ctx.stroke();
      hgt.ctx.beginPath(); hgt.ctx.moveTo(0, p); hgt.ctx.lineTo(W, p); hgt.ctx.stroke();
    }
    lib.sidewalk = finalizeTexture(col.canvas, { repeatX: 5, repeatY: 5, anisotropy: aniso });
    lib.sidewalkNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 2.5), { repeatX: 5, repeatY: 5, srgb: false, anisotropy: aniso });
  }

  // 4. Weathered Wood Pier Planks (Albedo + Normal)
  {
    const W = 512, H = 512;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    hgt.ctx.fillStyle = '#c8c8c8';
    hgt.ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 32) {
      const base = 108 + Math.floor(Math.random() * 34);
      col.ctx.fillStyle = `rgb(${base}, ${Math.floor(base * 0.77)}, ${Math.floor(base * 0.56)})`;
      col.ctx.fillRect(0, y, W, 29);
      for (let g = 0; g < 18; g++) {
        col.ctx.fillStyle = 'rgba(42, 26, 14, 0.16)';
        col.ctx.fillRect(0, y + Math.random() * 27, W, 1.5);
      }
      col.ctx.fillStyle = '#24180f';
      col.ctx.fillRect(0, y + 29, W, 3);
      hgt.ctx.fillStyle = '#202020';
      hgt.ctx.fillRect(0, y + 28, W, 4);
    }
    lib.woodPier = finalizeTexture(col.canvas, { repeatX: 2, repeatY: 14, anisotropy: aniso });
    lib.woodPierNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 2.6), { repeatX: 2, repeatY: 14, srgb: false, anisotropy: aniso });
  }

  // 5. 8 Weathered, Organic, Non-Repetitive Architectural Facade Sets (Albedo + Normal + Roughness + Night Emissive)
  const facadeSpecs = [
    // 0: Steel-Blue Reflective Curtain Wall Skyscraper
    { wall: '#304152', trim: '#1e2a36', winTop: '#6c95b0', winBot: '#1b2d3d', winLit: ['#ffe2b0', '#cce8ff', '#fff0cf'], cols: 7, rows: 13, glassRough: 0.08, wallRough: 0.42, litChance: 0.44, metal: 0.48, brick: false, grime: 0.14 },
    // 1: Weathered Limestone / Art Deco Tower
    { wall: '#cabca9', trim: '#9e907c', winTop: '#415b70', winBot: '#18242e', winLit: ['#ffdca0', '#ffce80', '#edf5ff'], cols: 5, rows: 11, glassRough: 0.14, wallRough: 0.80, litChance: 0.48, metal: 0.14, brick: false, grime: 0.28 },
    // 2: Smoked Obsidian & Silver Financial Tower
    { wall: '#232830', trim: '#4b5563', winTop: '#4c677d', winBot: '#141d26', winLit: ['#d6ecff', '#ffe2ad', '#bce0ff'], cols: 8, rows: 14, glassRough: 0.07, wallRough: 0.36, litChance: 0.38, metal: 0.56, brick: false, grime: 0.12 },
    // 3: Sun-Baked Weathered Terracotta Stucco
    { wall: '#c48368', trim: '#9e634a', winTop: '#3a5061', winBot: '#18232c', winLit: ['#ffe0a8', '#ffd085', '#fff2d4'], cols: 4, rows: 7, glassRough: 0.18, wallRough: 0.86, litChance: 0.54, metal: 0.06, brick: false, grime: 0.32 },
    // 4: Modern Coastal Warm White Stucco & Glass
    { wall: '#e2e4e6', trim: '#b4bec7', winTop: '#4a738e', winBot: '#192d3c', winLit: ['#ffebb8', '#d2eeff', '#ffe1a6'], cols: 5, rows: 9, glassRough: 0.10, wallRough: 0.64, litChance: 0.46, metal: 0.18, brick: false, grime: 0.22 },
    // 5: Authentic Weathered Red-Brown Brick Midtown Lofts
    { wall: '#9a5846', trim: '#703d2e', winTop: '#364959', winBot: '#182129', winLit: ['#ffdfa6', '#ffc978', '#fff0cc'], cols: 5, rows: 8, glassRough: 0.18, wallRough: 0.90, litChance: 0.52, metal: 0.06, brick: true, grime: 0.34 },
    // 6: Emerald-Teal Modernist Glass Tower
    { wall: '#28454a', trim: '#1a2e33', winTop: '#4e8a8a', winBot: '#152e33', winLit: ['#d6f5ff', '#ffe6b8', '#eef9ff'], cols: 6, rows: 12, glassRough: 0.07, wallRough: 0.38, litChance: 0.42, metal: 0.52, brick: false, grime: 0.14 },
    // 7: Raw Warm Concrete & Ochre Commercial Block
    { wall: '#b8ac98', trim: '#8a806e', winTop: '#3e5363', winBot: '#1c262e', winLit: ['#ffe0a6', '#ffd28a', '#f0f7ff'], cols: 6, rows: 8, glassRough: 0.16, wallRough: 0.85, litChance: 0.48, metal: 0.10, brick: false, grime: 0.34 },
  ];

  lib.facades = facadeSpecs.map((spec, sIdx) => {
    const W = 512, H = 512;
    const albedo = createCanvas(W, H);
    const height = createCanvas(W, H);
    const rough = createCanvas(W, H);
    const emissive = createCanvas(W, H);

    albedo.ctx.fillStyle = spec.wall;
    albedo.ctx.fillRect(0, 0, W, H);
    height.ctx.fillStyle = '#dcdcdc';
    height.ctx.fillRect(0, 0, W, H);

    const wR = Math.floor(spec.wallRough * 255);
    rough.ctx.fillStyle = `rgb(${wR},${wR},${wR})`;
    rough.ctx.fillRect(0, 0, W, H);
    emissive.ctx.fillStyle = '#000000';
    emissive.ctx.fillRect(0, 0, W, H);

    // Organic fractal concrete/stucco/brick weathering blotches (breaks flat CG look!)
    for (let y = 0; y < H; y += 8) {
      for (let x = 0; x < W; x += 8) {
        const n = fbm2D(x * 0.02 + sIdx * 7.3, y * 0.02 - sIdx * 4.1, 3);
        if (n > 0) {
          albedo.ctx.fillStyle = `rgba(255,250,242,${n * 0.09})`;
        } else {
          albedo.ctx.fillStyle = `rgba(18,16,14,${-n * spec.grime * 0.55})`;
        }
        albedo.ctx.fillRect(x, y, 8, 8);
      }
    }

    // Authentic brick masonry courses for brick lofts
    if (spec.brick) {
      for (let by = 0; by < H; by += 8) {
        const rowShift = ((by / 8) % 2) * 12;
        albedo.ctx.fillStyle = 'rgba(42, 34, 28, 0.32)';
        albedo.ctx.fillRect(0, by, W, 1.5);
        height.ctx.fillStyle = '#909090';
        height.ctx.fillRect(0, by, W, 1.5);
        for (let bx = rowShift; bx < W; bx += 24) {
          const tint = (Math.random() - 0.5) * 30;
          albedo.ctx.fillStyle = tint > 0 ? `rgba(255,220,190,${tint / 255})` : `rgba(25,15,10,${-tint / 220})`;
          albedo.ctx.fillRect(bx + 1, by + 1.5, 22, 6);
          albedo.ctx.fillStyle = 'rgba(42, 34, 28, 0.25)';
          albedo.ctx.fillRect(bx, by, 1.5, 8);
        }
      }
    }

    const cellW = W / spec.cols;
    const cellH = H / spec.rows;
    const padX = cellW * 0.16;
    const padY = cellH * 0.20;
    const gR = Math.floor(spec.glassRough * 255);

    for (let r = 0; r < spec.rows; r++) {
      const y = r * cellH;
      // Floor ledge + organic vertical rain weathering streaks dripping below cornice!
      albedo.ctx.fillStyle = spec.trim;
      albedo.ctx.fillRect(0, y, W, Math.max(3, padY * 0.5));
      height.ctx.fillStyle = '#ffffff';
      height.ctx.fillRect(0, y, W, Math.max(3, padY * 0.45));

      for (let st = 0; st < 18; st++) {
        const sx = Math.random() * W;
        const sh = 6 + Math.random() * (cellH * 0.55);
        const sg = albedo.ctx.createLinearGradient(sx, y + 3, sx, y + 3 + sh);
        sg.addColorStop(0, `rgba(18, 16, 14, ${spec.grime * 0.42})`);
        sg.addColorStop(1, 'rgba(18, 16, 14, 0)');
        albedo.ctx.fillStyle = sg;
        albedo.ctx.fillRect(sx, y + 3, 2 + Math.random() * 4, sh);
      }

      for (let c = 0; c < spec.cols; c++) {
        const x = c * cellW;
        const wx = x + padX;
        const wy = y + padY;
        const ww = cellW - padX * 2;
        const wh = cellH - padY * 1.48;

        height.ctx.fillStyle = '#2d2d2d';
        height.ctx.fillRect(wx, wy, ww, wh);
        height.ctx.fillStyle = '#ffffff';
        height.ctx.fillRect(wx - 2, wy + wh, ww + 4, 3);

        // Varied interior reflection tint per individual pane (never identical!)
        const paneShift = (Math.random() - 0.5) * 0.25;
        const grad = albedo.ctx.createLinearGradient(wx, wy, wx, wy + wh);
        grad.addColorStop(0, spec.winTop);
        grad.addColorStop(0.5 + paneShift * 0.4, Math.random() < 0.35 ? '#3b4f61' : '#243747');
        grad.addColorStop(1, spec.winBot);
        albedo.ctx.fillStyle = grad;
        albedo.ctx.fillRect(wx, wy, ww, wh);

        // Irregular blinds / curtains / AC unit in window
        if (Math.random() < 0.52) {
          albedo.ctx.fillStyle = Math.random() < 0.5 ? 'rgba(235, 232, 224, 0.18)' : 'rgba(190, 210, 225, 0.14)';
          albedo.ctx.fillRect(wx, wy, ww, wh * (0.15 + Math.random() * 0.48));
        }
        // Subtle vertical & horizontal mullion bars
        albedo.ctx.fillStyle = 'rgba(15, 22, 30, 0.58)';
        albedo.ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
        albedo.ctx.fillStyle = 'rgba(0,0,0,0.36)';
        albedo.ctx.fillRect(wx, wy, ww, 3.5);

        rough.ctx.fillStyle = `rgb(${gR},${gR},${gR})`;
        rough.ctx.fillRect(wx, wy, ww, wh);

        if (Math.random() < spec.litChance) {
          const lit = spec.winLit[Math.floor(Math.random() * spec.litChance * 10) % spec.winLit.length];
          const eGrad = emissive.ctx.createLinearGradient(wx, wy, wx, wy + wh);
          eGrad.addColorStop(0, '#ffffff');
          eGrad.addColorStop(0.28, lit);
          eGrad.addColorStop(1, '#8c6536');
          emissive.ctx.fillStyle = eGrad;
          emissive.ctx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
          emissive.ctx.fillStyle = '#000000';
          emissive.ctx.fillRect(wx + ww * 0.5 - 1, wy, 2, wh);
          if (Math.random() < 0.45) {
            emissive.ctx.fillStyle = 'rgba(0,0,0,0.58)';
            emissive.ctx.fillRect(wx + 1, wy + wh * (0.52 + Math.random() * 0.25), ww - 2, wh * 0.48);
          }
        }
      }
    }

    return {
      map: finalizeTexture(albedo.canvas, { anisotropy: aniso }),
      normalMap: finalizeTexture(heightCanvasToNormalCanvas(height.canvas, 3.0), { srgb: false, anisotropy: aniso }),
      roughnessMap: finalizeTexture(rough.canvas, { srgb: false, anisotropy: aniso }),
      emissiveMap: finalizeTexture(emissive.canvas, { anisotropy: aniso }),
      metalness: spec.metal,
    };
  });

  // 6. Feathered Palm Frond Alpha-Cutout Texture
  {
    const W = 256, H = 512;
    const { canvas, ctx } = createCanvas(W, H);
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#5a7033';
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(W * 0.5, H); ctx.lineTo(W * 0.5, 16); ctx.stroke();

    for (let y = 30; y < H - 24; y += 11) {
      const progress = y / H;
      const span = Math.sin(Math.pow(progress, 0.72) * Math.PI) * (W * 0.47);
      if (span < 10) continue;
      for (const side of [-1, 1]) {
        const g = ctx.createLinearGradient(W * 0.5, y, W * 0.5 + side * span, y - 24);
        g.addColorStop(0, '#3a6a2e');
        g.addColorStop(0.65, '#4b8236');
        g.addColorStop(1, '#68943d');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(W * 0.5, y + 2);
        ctx.quadraticCurveTo(W * 0.5 + side * span * 0.55, y - 14, W * 0.5 + side * span, y - 22);
        ctx.quadraticCurveTo(W * 0.5 + side * span * 0.5, y - 4, W * 0.5, y - 4);
        ctx.closePath();
        ctx.fill();
      }
    }
    lib.palmFrond = finalizeTexture(canvas, { clamp: true, anisotropy: aniso });
  }

  // 7. Ringed Palm Bark Texture (Albedo + Normal)
  {
    const W = 128, H = 256;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    col.ctx.fillStyle = '#6f5c49';
    col.ctx.fillRect(0, 0, W, H);
    hgt.ctx.fillStyle = '#909090';
    hgt.ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 14) {
      const shade = 90 + Math.floor(Math.random() * 30);
      col.ctx.fillStyle = `rgb(${shade}, ${Math.floor(shade * 0.84)}, ${Math.floor(shade * 0.70)})`;
      col.ctx.fillRect(0, y, W, 10);
      col.ctx.fillStyle = '#3d3024';
      col.ctx.fillRect(0, y + 10, W, 4);
      hgt.ctx.fillStyle = '#e0e0e0';
      hgt.ctx.fillRect(0, y, W, 9);
      hgt.ctx.fillStyle = '#303030';
      hgt.ctx.fillRect(0, y + 9, W, 5);
    }
    lib.palmBark = finalizeTexture(col.canvas, { repeatX: 1, repeatY: 6, anisotropy: aniso });
    lib.palmBarkNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 2.4), { repeatX: 1, repeatY: 6, srgb: false, anisotropy: aniso });
  }

  // 8. Soft Radial Glow Sprite & Grounded Contact Shadow
  {
    const { canvas, ctx } = createCanvas(128, 128);
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.25, 'rgba(255, 255, 255, 0.52)');
    grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.12)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    lib.glow = finalizeTexture(canvas, { clamp: true, anisotropy: 1 });
  }
  {
    const { canvas, ctx } = createCanvas(128, 128);
    const grad = ctx.createRadialGradient(64, 64, 16, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    lib.contactShadow = finalizeTexture(canvas, { clamp: true, anisotropy: 2 });
  }

  // 9. Multi-Scale Fractal Terrain Albedo Detail & Normal Map (genuine earth/rock/sand grit!)
  {
    const W = 256, H = 256;
    const alb = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    const albImg = alb.ctx.createImageData(W, H);
    const hgtImg = hgt.ctx.createImageData(W, H);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // Tileable multi-frequency organic soil/rock/grass speckle
        const n1 = fbm2D(x * 0.06, y * 0.06, 3);
        const grain = (Math.random() - 0.5) * 0.28;
        const val = 228 + Math.round((n1 * 22 + grain * 30));
        const clampedA = Math.max(175, Math.min(255, val));
        const clampedH = Math.max(20, Math.min(235, 128 + Math.round((n1 * 55 + grain * 75))));

        const idx = (y * W + x) * 4;
        albImg.data[idx] = clampedA;
        albImg.data[idx + 1] = clampedA;
        albImg.data[idx + 2] = Math.max(165, clampedA - 4);
        albImg.data[idx + 3] = 255;

        hgtImg.data[idx] = hgtImg.data[idx + 1] = hgtImg.data[idx + 2] = clampedH;
        hgtImg.data[idx + 3] = 255;
      }
    }
    alb.ctx.putImageData(albImg, 0, 0);
    hgt.ctx.putImageData(hgtImg, 0, 0);
    lib.terrainAlbedoDetail = finalizeTexture(alb.canvas, { repeatX: 64, repeatY: 64, anisotropy: aniso });
    lib.terrainNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 2.3), { repeatX: 64, repeatY: 64, srgb: false, anisotropy: aniso });
  }

  // 10. Realistic Character Textures (Natural Face + Leather Jacket + Woven Denim!)
  {
    // A. Realistic Human Head UV Texture (equirectangular sphere mapping: front face centered at u=0.25 or u=0.5)
    // We orient head so UV u = 0.5 faces +Z (front face)!
    const W = 256, H = 256;
    const { canvas, ctx } = createCanvas(W, H);
    // Warm natural skin base with subtle ambient cheek/jaw shading
    const skinGrad = ctx.createLinearGradient(0, 0, 0, H);
    skinGrad.addColorStop(0, '#c99371');
    skinGrad.addColorStop(0.5, '#dfa986');
    skinGrad.addColorStop(0.85, '#c48d6b');
    skinGrad.addColorStop(1, '#a97455');
    ctx.fillStyle = skinGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle beard stubble / warm jaw contour around lower face (u ~ 0.5, v ~ 0.6..0.76)
    const jawG = ctx.createRadialGradient(128, 178, 8, 128, 174, 34);
    jawG.addColorStop(0, 'rgba(65, 45, 34, 0.28)');
    jawG.addColorStop(1, 'rgba(65, 45, 34, 0.0)');
    ctx.fillStyle = jawG;
    ctx.fillRect(88, 144, 80, 62);

    // Natural eyebrows
    ctx.strokeStyle = '#2c211a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(108, 114); ctx.quadraticCurveTo(116, 111, 122, 115); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(148, 114); ctx.quadraticCurveTo(140, 111, 134, 115); ctx.stroke();

    // Realistic eyes (sclera + dark iris + subtle eyelid crease)
    for (const ex of [116, 140]) {
      ctx.fillStyle = '#f2ede8';
      ctx.beginPath(); ctx.ellipse(ex, 123, 5.2, 2.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2d2018';
      ctx.beginPath(); ctx.arc(ex, 123, 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(ex + 0.8, 122.2, 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(72, 46, 34, 0.75)';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(ex, 124, 5.5, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }

    // Subtle nose bridge highlight & nostril shadow
    ctx.fillStyle = 'rgba(255, 232, 214, 0.25)';
    ctx.fillRect(126, 122, 4, 18);
    ctx.fillStyle = 'rgba(110, 68, 48, 0.42)';
    ctx.beginPath(); ctx.ellipse(128, 142, 5.5, 2.2, 0, 0, Math.PI * 2); ctx.fill();

    // Natural muted lips
    ctx.fillStyle = '#b47462';
    ctx.beginPath(); ctx.ellipse(128, 155, 8.2, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(85, 45, 36, 0.65)';
    ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(120, 155); ctx.lineTo(136, 155); ctx.stroke();

    // Hairline fade at back/sides/top
    const hairTop = ctx.createLinearGradient(0, 0, 0, 96);
    hairTop.addColorStop(0, '#1e1916');
    hairTop.addColorStop(0.75, '#251f1b');
    hairTop.addColorStop(1, 'rgba(37,31,27,0)');
    ctx.fillStyle = hairTop;
    ctx.fillRect(0, 0, W, 96);

    lib.charFace = finalizeTexture(canvas, { clamp: true, anisotropy: 4 });
  }

  {
    // B. Textured Dark Leather / Bomber Jacket (Albedo + Normal with stitch seams & grain)
    const W = 256, H = 256;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    col.ctx.fillStyle = '#20262e';
    col.ctx.fillRect(0, 0, W, H);
    hgt.ctx.fillStyle = '#808080';
    hgt.ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      const v = 24 + Math.floor(Math.random() * 20);
      col.ctx.fillStyle = `rgb(${v},${v + 4},${v + 9})`;
      col.ctx.fillRect(x, y, 2, 2);
      const hv = 105 + Math.floor(Math.random() * 48);
      hgt.ctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hgt.ctx.fillRect(x, y, 2, 2);
    }
    // Tailored vertical jacket back/shoulder seams
    col.ctx.strokeStyle = 'rgba(10,12,16,0.55)';
    col.ctx.lineWidth = 2;
    hgt.ctx.strokeStyle = '#383838';
    hgt.ctx.lineWidth = 3;
    for (const sx of [64, 128, 192]) {
      col.ctx.beginPath(); col.ctx.moveTo(sx, 0); col.ctx.lineTo(sx, H); col.ctx.stroke();
      hgt.ctx.beginPath(); hgt.ctx.moveTo(sx, 0); hgt.ctx.lineTo(sx, H); hgt.ctx.stroke();
    }
    lib.charJacket = finalizeTexture(col.canvas, { anisotropy: 4 });
    lib.charJacketNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 1.8), { srgb: false, anisotropy: 4 });
  }

  {
    // C. Woven Indigo Denim Texture (Albedo + Normal)
    const W = 128, H = 128;
    const col = createCanvas(W, H);
    const hgt = createCanvas(W, H);
    col.ctx.fillStyle = '#26384d';
    col.ctx.fillRect(0, 0, W, H);
    hgt.ctx.fillStyle = '#808080';
    hgt.ctx.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const twill = ((x + y) % 6 === 0) ? 16 : -6;
        const r = 36 + twill + Math.floor(Math.random() * 10);
        const g = 54 + twill + Math.floor(Math.random() * 10);
        const b = 76 + twill + Math.floor(Math.random() * 12);
        col.ctx.fillStyle = `rgb(${r},${g},${b})`;
        col.ctx.fillRect(x, y, 2, 2);
        const hv = 128 + twill * 2;
        hgt.ctx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hgt.ctx.fillRect(x, y, 2, 2);
      }
    }
    lib.charDenim = finalizeTexture(col.canvas, { repeatX: 2, repeatY: 3, anisotropy: 4 });
    lib.charDenimNormal = finalizeTexture(heightCanvasToNormalCanvas(hgt.canvas, 1.4), { repeatX: 2, repeatY: 3, srgb: false, anisotropy: 4 });
  }

  return lib;
}
