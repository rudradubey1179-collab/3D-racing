import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  curbBump: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokeMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

// Deterministic PRNG so textures always render identically
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Worn Highway Asphalt (Albedo, Bump, Roughness)
  const aSize = 512;
  const [aColC, aCol] = makeCanvas(aSize, aSize);
  const [aBmpC, aBmp] = makeCanvas(aSize, aSize);
  const [aRghC, aRgh] = makeCanvas(aSize, aSize);
  const randA = mulberry32(104729);

  aCol.fillStyle = '#2d2f34';
  aCol.fillRect(0, 0, aSize, aSize);
  aBmp.fillStyle = '#808080';
  aBmp.fillRect(0, 0, aSize, aSize);
  aRgh.fillStyle = '#c8c8c8'; // ~0.78 roughness
  aRgh.fillRect(0, 0, aSize, aSize);

  // Subtle darker rubberized tire tracks in both lanes
  const trackPositions = [0.22, 0.36, 0.64, 0.78];
  for (const tp of trackPositions) {
    const gx = tp * aSize;
    const grad = aCol.createLinearGradient(gx - 28, 0, gx + 28, 0);
    grad.addColorStop(0, 'rgba(18,19,22,0)');
    grad.addColorStop(0.5, 'rgba(18,19,22,0.38)');
    grad.addColorStop(1, 'rgba(18,19,22,0)');
    aCol.fillStyle = grad;
    aCol.fillRect(gx - 28, 0, 56, aSize);

    // Slightly smoother polished asphalt inside tire tracks
    const rGrad = aRgh.createLinearGradient(gx - 24, 0, gx + 24, 0);
    rGrad.addColorStop(0, 'rgba(140,140,140,0)');
    rGrad.addColorStop(0.5, 'rgba(120,120,120,0.45)');
    rGrad.addColorStop(1, 'rgba(140,140,140,0)');
    aRgh.fillStyle = rGrad;
    aRgh.fillRect(gx - 24, 0, 48, aSize);
  }

  // Fine mineral aggregate speckle
  for (let i = 0; i < 18000; i++) {
    const x = randA() * aSize;
    const y = randA() * aSize;
    const v = 30 + Math.floor(randA() * 48);
    const sz = randA() > 0.85 ? 2 : 1;
    aCol.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    aCol.fillRect(x, y, sz, sz);
    const bv = 90 + Math.floor(randA() * 80);
    aBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    aBmp.fillRect(x, y, sz, sz);
  }

  // Subtle asphalt tar seam patches
  aCol.strokeStyle = 'rgba(14,15,17,0.45)';
  aCol.lineWidth = 1.5;
  for (let k = 0; k < 4; k++) {
    aCol.beginPath();
    let py = randA() * aSize;
    aCol.moveTo(0, py);
    for (let px = 32; px <= aSize; px += 32) {
      py += (randA() - 0.5) * 10;
      aCol.lineTo(px, py);
    }
    aCol.stroke();
  }

  // Crisp highway outer edge lines (warm ivory)
  aCol.fillStyle = 'rgba(242, 236, 224, 0.9)';
  aCol.fillRect(14, 0, 8, aSize);
  aCol.fillRect(aSize - 22, 0, 8, aSize);
  aRgh.fillStyle = '#999999';
  aRgh.fillRect(14, 0, 8, aSize);
  aRgh.fillRect(aSize - 22, 0, 8, aSize);

  // Subtle dashed golden-amber center divider
  aCol.fillStyle = 'rgba(240, 172, 62, 0.85)';
  aCol.fillRect(aSize / 2 - 4, 24, 8, 180);
  aCol.fillRect(aSize / 2 - 4, 280, 8, 180);

  const asphaltMap = new THREE.CanvasTexture(aColC);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = aniso;

  const asphaltBump = new THREE.CanvasTexture(aBmpC);
  asphaltBump.wrapS = THREE.RepeatWrapping;
  asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = aniso;

  const asphaltRoughness = new THREE.CanvasTexture(aRghC);
  asphaltRoughness.wrapS = THREE.RepeatWrapping;
  asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = aniso;

  // 2. Red & White Racing Rumble Curbs
  const [cColC, cCol] = makeCanvas(128, 256);
  const [cBmpC, cBmp] = makeCanvas(128, 256);
  cCol.fillStyle = '#ebe7e0';
  cCol.fillRect(0, 0, 128, 256);
  cCol.fillStyle = '#c83028';
  cCol.fillRect(0, 0, 128, 128);
  // Subtle concrete grime along edge
  const randC = mulberry32(319);
  for (let i = 0; i < 1200; i++) {
    cCol.fillStyle = randC() > 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.06)';
    cCol.fillRect(randC() * 128, randC() * 256, 3, 2);
  }
  cBmp.fillStyle = '#808080';
  cBmp.fillRect(0, 0, 128, 256);
  cBmp.fillStyle = '#c0c0c0';
  for (let y = 0; y < 256; y += 32) {
    cBmp.fillRect(0, y, 128, 6);
  }
  const curbMap = new THREE.CanvasTexture(cColC);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.RepeatWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = aniso;

  const curbBump = new THREE.CanvasTexture(cBmpC);
  curbBump.wrapS = THREE.RepeatWrapping;
  curbBump.wrapT = THREE.RepeatWrapping;

  // 3. Coastal Canyon Sandstone Rock / Terrain Micro-detail
  const [rColC, rCol] = makeCanvas(256, 256);
  const [rBmpC, rBmp] = makeCanvas(256, 256);
  const randR = mulberry32(887);
  rCol.fillStyle = '#c9a684';
  rCol.fillRect(0, 0, 256, 256);
  rBmp.fillStyle = '#808080';
  rBmp.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    const shade = Math.sin(y * 0.09) * 14 + (randR() - 0.5) * 12;
    const rr = Math.round(188 + shade);
    const gg = Math.round(145 + shade * 0.85);
    const bb = Math.round(108 + shade * 0.7);
    rCol.fillStyle = `rgba(${rr},${gg},${bb},0.55)`;
    rCol.fillRect(0, y, 256, 5);
    const bv = Math.round(128 + shade * 2.2);
    rBmp.fillStyle = `rgba(${bv},${bv},${bv},0.65)`;
    rBmp.fillRect(0, y, 256, 5);
  }
  for (let i = 0; i < 4500; i++) {
    const x = randR() * 256;
    const y = randR() * 256;
    rCol.fillStyle = randR() > 0.5 ? 'rgba(92,62,38,0.16)' : 'rgba(235,205,165,0.16)';
    rCol.fillRect(x, y, 2, 2);
    rBmp.fillStyle = randR() > 0.5 ? 'rgba(60,60,60,0.22)' : 'rgba(210,210,210,0.22)';
    rBmp.fillRect(x, y, 2, 2);
  }
  const rockMap = new THREE.CanvasTexture(rColC);
  rockMap.colorSpace = THREE.SRGBColorSpace;
  rockMap.wrapS = THREE.RepeatWrapping;
  rockMap.wrapT = THREE.RepeatWrapping;
  rockMap.anisotropy = aniso;

  const rockBump = new THREE.CanvasTexture(rBmpC);
  rockBump.wrapS = THREE.RepeatWrapping;
  rockBump.wrapT = THREE.RepeatWrapping;

  // 4. Brushed Carbon Fiber Weave
  const [cbC, cb] = makeCanvas(64, 64);
  cb.fillStyle = '#181a1f';
  cb.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cb.fillStyle = alt ? '#23262d' : '#121317';
      cb.fillRect(x, y, 7, 4);
      cb.fillStyle = alt ? '#14151a' : '#262a32';
      cb.fillRect(x, y + 4, 7, 4);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cbC);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = THREE.RepeatWrapping;
  carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(6, 6);

  // 5. Overhead Start/Finish Gantry Banner
  const [gC, g] = makeCanvas(1024, 192);
  g.fillStyle = '#14151a';
  g.fillRect(0, 0, 1024, 192);
  // Subtle checkered end caps
  const chk = 24;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 4; c++) {
      g.fillStyle = (r + c) % 2 === 0 ? '#f5f5f7' : '#14151a';
      g.fillRect(c * chk, r * chk, chk, chk);
      g.fillRect(1024 - 4 * chk + c * chk, r * chk, chk, chk);
    }
  }
  // Golden-amber hairline trim
  g.fillStyle = '#ff9f0a';
  g.fillRect(96, 18, 832, 6);
  g.fillRect(96, 168, 832, 6);
  g.fillStyle = '#f5f5f7';
  g.font = '700 84px -apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('SOLARIS GT', 512, 99);
  const gantryBannerMap = new THREE.CanvasTexture(gC);
  gantryBannerMap.colorSpace = THREE.SRGBColorSpace;
  gantryBannerMap.anisotropy = aniso;

  // 6. Start/Finish Checkered Line Decal
  const [sC, s] = makeCanvas(512, 128);
  const sq = 32;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 16; c++) {
      s.fillStyle = (r + c) % 2 === 0 ? 'rgba(244,242,236,0.92)' : 'rgba(22,23,27,0.88)';
      s.fillRect(c * sq, r * sq, sq, sq);
    }
  }
  const startLineMap = new THREE.CanvasTexture(sC);
  startLineMap.colorSpace = THREE.SRGBColorSpace;
  startLineMap.anisotropy = aniso;

  // 7. Radial Contact Shadow Disc (for grounded cars)
  const [shC, sh] = makeCanvas(256, 256);
  const sg = sh.createRadialGradient(128, 128, 18, 128, 128, 120);
  sg.addColorStop(0, 'rgba(0,0,0,0.82)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.52)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sh.fillStyle = sg;
  sh.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shC);

  // 8. Soft Radial Smoke / Dust Puff Texture
  const [smC, sm] = makeCanvas(128, 128);
  const smg = sm.createRadialGradient(64, 64, 6, 64, 64, 60);
  smg.addColorStop(0, 'rgba(255,255,255,0.9)');
  smg.addColorStop(0.45, 'rgba(245,240,235,0.48)');
  smg.addColorStop(1, 'rgba(245,240,235,0)');
  sm.fillStyle = smg;
  sm.fillRect(0, 0, 128, 128);
  const smokeMap = new THREE.CanvasTexture(smC);

  // 9. Corner Chevron Marker Sign
  const [chC, ch] = makeCanvas(128, 128);
  ch.fillStyle = '#18191d';
  ch.fillRect(0, 0, 128, 128);
  ch.strokeStyle = '#ff9f0a';
  ch.lineWidth = 22;
  ch.lineCap = 'square';
  ch.lineJoin = 'miter';
  ch.beginPath();
  ch.moveTo(34, 22);
  ch.lineTo(86, 64);
  ch.lineTo(34, 106);
  ch.stroke();
  const chevronMap = new THREE.CanvasTexture(chC);
  chevronMap.colorSpace = THREE.SRGBColorSpace;
  chevronMap.anisotropy = aniso;

  const all = [
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    curbMap,
    curbBump,
    rockMap,
    rockBump,
    carbonMap,
    gantryBannerMap,
    startLineMap,
    contactShadowMap,
    smokeMap,
    chevronMap,
  ];

  return {
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    curbMap,
    curbBump,
    rockMap,
    rockBump,
    carbonMap,
    gantryBannerMap,
    startLineMap,
    contactShadowMap,
    smokeMap,
    chevronMap,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
