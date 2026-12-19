import * as THREE from 'three';

export interface WorldTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  dirtMap: THREE.CanvasTexture;
  dirtBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  terrainMap: THREE.CanvasTexture;
  terrainBump: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  buildingMap: THREE.CanvasTexture;
  buildingEmissiveMap: THREE.CanvasTexture;
  rampMap: THREE.CanvasTexture;
  chevronMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokeMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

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

export function createWorldTextures(maxAnisotropy: number): WorldTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Crisp High-Contrast Highway Asphalt
  const aS = 512;
  const [aColC, aCol] = makeCanvas(aS, aS);
  const [aBmpC, aBmp] = makeCanvas(aS, aS);
  const [aRghC, aRgh] = makeCanvas(aS, aS);
  const rA = mulberry32(104729);

  aCol.fillStyle = '#2d3036';
  aCol.fillRect(0, 0, aS, aS);
  aBmp.fillStyle = '#808080';
  aBmp.fillRect(0, 0, aS, aS);
  aRgh.fillStyle = '#dcdcdc'; // matte comfortable road (~0.86 roughness, NO blinding glare)
  aRgh.fillRect(0, 0, aS, aS);

  // Subtle tire wear tracks
  for (const tp of [0.22, 0.36, 0.64, 0.78]) {
    const gx = tp * aS;
    const g = aCol.createLinearGradient(gx - 28, 0, gx + 28, 0);
    g.addColorStop(0, 'rgba(18,20,24,0)');
    g.addColorStop(0.5, 'rgba(18,20,24,0.28)');
    g.addColorStop(1, 'rgba(18,20,24,0)');
    aCol.fillStyle = g;
    aCol.fillRect(gx - 28, 0, 56, aS);
  }
  for (let i = 0; i < 14000; i++) {
    const x = rA() * aS;
    const y = rA() * aS;
    const v = 38 + Math.floor(rA() * 16);
    aCol.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    aCol.fillRect(x, y, 2, 1);
    const bv = 112 + Math.floor(rA() * 34);
    aBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    aBmp.fillRect(x, y, 2, 1);
  }
  // Crisp outer solid lines & dashed center divider
  aCol.fillStyle = 'rgba(238,236,230,0.92)';
  aCol.fillRect(14, 0, 9, aS);
  aCol.fillRect(aS - 23, 0, 9, aS);
  aCol.fillStyle = 'rgba(240,180,72,0.88)';
  aCol.fillRect(aS / 2 - 4, 24, 8, 175);
  aCol.fillRect(aS / 2 - 4, 280, 8, 175);

  const asphaltMap = new THREE.CanvasTexture(aColC);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = aniso;

  const asphaltBump = new THREE.CanvasTexture(aBmpC);
  asphaltBump.wrapS = asphaltBump.wrapT = THREE.RepeatWrapping;
  asphaltBump.anisotropy = aniso;

  const asphaltRoughness = new THREE.CanvasTexture(aRghC);
  asphaltRoughness.wrapS = asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = aniso;

  // 2. Dirt / Gravel Forest Backroad
  const [dColC, dCol] = makeCanvas(256, 256);
  const [dBmpC, dBmp] = makeCanvas(256, 256);
  const rD = mulberry32(4421);
  dCol.fillStyle = '#8b6a4b';
  dCol.fillRect(0, 0, 256, 256);
  dBmp.fillStyle = '#808080';
  dBmp.fillRect(0, 0, 256, 256);

  // Subtle darker tire ruts along the trail
  for (const tp of [0.28, 0.72]) {
    const gx = tp * 256;
    const g = dCol.createLinearGradient(gx - 28, 0, gx + 28, 0);
    g.addColorStop(0, 'rgba(72,49,30,0)');
    g.addColorStop(0.5, 'rgba(72,49,30,0.45)');
    g.addColorStop(1, 'rgba(72,49,30,0)');
    dCol.fillStyle = g;
    dCol.fillRect(gx - 28, 0, 56, 256);
  }
  for (let i = 0; i < 6500; i++) {
    const x = rD() * 256;
    const y = rD() * 256;
    const tone = 95 + Math.floor(rD() * 85);
    dCol.fillStyle = `rgba(${tone},${Math.floor(tone * 0.74)},${Math.floor(tone * 0.5)},0.55)`;
    dCol.fillRect(x, y, 2, 2);
    const bv = 70 + Math.floor(rD() * 115);
    dBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    dBmp.fillRect(x, y, 2, 2);
  }
  const dirtMap = new THREE.CanvasTexture(dColC);
  dirtMap.colorSpace = THREE.SRGBColorSpace;
  dirtMap.wrapS = dirtMap.wrapT = THREE.RepeatWrapping;
  dirtMap.anisotropy = aniso;

  const dirtBump = new THREE.CanvasTexture(dBmpC);
  dirtBump.wrapS = dirtBump.wrapT = THREE.RepeatWrapping;

  // 3. Red & White Curbs
  const [cColC, cCol] = makeCanvas(128, 256);
  cCol.fillStyle = '#e8e5df';
  cCol.fillRect(0, 0, 128, 256);
  cCol.fillStyle = '#c4312b';
  cCol.fillRect(0, 0, 128, 128);
  const curbMap = new THREE.CanvasTexture(cColC);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = aniso;

  // 4. Natural Terrain Micro-Detail (soft sandstone/grass grain)
  const [tColC, tCol] = makeCanvas(256, 256);
  const [tBmpC, tBmp] = makeCanvas(256, 256);
  const rT = mulberry32(9901);
  tCol.fillStyle = '#d4cabd';
  tCol.fillRect(0, 0, 256, 256);
  tBmp.fillStyle = '#808080';
  tBmp.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const x = rT() * 256;
    const y = rT() * 256;
    const v = 160 + Math.floor(rT() * 70);
    tCol.fillStyle = `rgba(${v},${v - 6},${v - 14},0.22)`;
    tCol.fillRect(x, y, 3, 2);
    const bv = 90 + Math.floor(rT() * 80);
    tBmp.fillStyle = `rgb(${bv},${bv},${bv})`;
    tBmp.fillRect(x, y, 3, 2);
  }
  const terrainMap = new THREE.CanvasTexture(tColC);
  terrainMap.colorSpace = THREE.SRGBColorSpace;
  terrainMap.wrapS = terrainMap.wrapT = THREE.RepeatWrapping;
  terrainMap.repeat.set(36, 36);
  terrainMap.anisotropy = aniso;

  const terrainBump = new THREE.CanvasTexture(tBmpC);
  terrainBump.wrapS = terrainBump.wrapT = THREE.RepeatWrapping;
  terrainBump.repeat.set(36, 36);

  // 5. Carbon Fiber Weave
  const [cbC, cb] = makeCanvas(64, 64);
  cb.fillStyle = '#181a1f';
  cb.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const alt = ((x + y) / 8) % 2 === 0;
      cb.fillStyle = alt ? '#23262d' : '#131418';
      cb.fillRect(x, y, 7, 4);
      cb.fillStyle = alt ? '#15161b' : '#262a32';
      cb.fillRect(x, y + 4, 7, 4);
    }
  }
  const carbonMap = new THREE.CanvasTexture(cbC);
  carbonMap.colorSpace = THREE.SRGBColorSpace;
  carbonMap.wrapS = carbonMap.wrapT = THREE.RepeatWrapping;
  carbonMap.repeat.set(6, 6);

  // 6. Downtown Building Facade + Lit Window Emissive Map
  const [bC, b] = makeCanvas(256, 256);
  const [beC, be] = makeCanvas(256, 256);
  const rB = mulberry32(7731);
  b.fillStyle = '#737982';
  b.fillRect(0, 0, 256, 256);
  be.fillStyle = '#000000';
  be.fillRect(0, 0, 256, 256);

  // Floor horizontal concrete bands & tinted architectural glass
  for (let row = 0; row < 8; row++) {
    const wy = row * 32 + 7;
    b.fillStyle = 'rgba(20,24,30,0.22)';
    b.fillRect(0, row * 32, 256, 3);
    for (let col = 0; col < 6; col++) {
      const wx = col * 42 + 7;
      b.fillStyle = '#25313e';
      b.fillRect(wx, wy, 29, 18);
      b.fillStyle = 'rgba(130,165,195,0.14)';
      b.fillRect(wx + 2, wy + 2, 25, 6);
      const litChance = rB();
      if (litChance > 0.34) {
        const warm = rB() > 0.32;
        be.fillStyle = warm ? 'rgba(255,212,138,0.95)' : 'rgba(182,216,246,0.78)';
        be.fillRect(wx + 2, wy + 2, 25, 14);
      }
    }
  }
  const buildingMap = new THREE.CanvasTexture(bC);
  buildingMap.colorSpace = THREE.SRGBColorSpace;
  buildingMap.wrapS = buildingMap.wrapT = THREE.RepeatWrapping;
  buildingMap.anisotropy = aniso;

  const buildingEmissiveMap = new THREE.CanvasTexture(beC);
  buildingEmissiveMap.colorSpace = THREE.SRGBColorSpace;
  buildingEmissiveMap.wrapS = buildingEmissiveMap.wrapT = THREE.RepeatWrapping;

  // 7. Stunt Ramp Painted Launch Arrows
  const [rpC, rp] = makeCanvas(256, 256);
  rp.fillStyle = '#2d3138';
  rp.fillRect(0, 0, 256, 256);
  rp.fillStyle = '#ff9f0a';
  rp.fillRect(10, 0, 14, 256);
  rp.fillRect(232, 0, 14, 256);
  rp.strokeStyle = '#ff9f0a';
  rp.lineWidth = 18;
  for (const cy of [64, 144, 224]) {
    rp.beginPath();
    rp.moveTo(64, cy + 28);
    rp.lineTo(128, cy - 22);
    rp.lineTo(192, cy + 28);
    rp.stroke();
  }
  const rampMap = new THREE.CanvasTexture(rpC);
  rampMap.colorSpace = THREE.SRGBColorSpace;
  rampMap.anisotropy = aniso;

  // 8. Roadside Corner Chevron Sign
  const [chC, ch] = makeCanvas(128, 128);
  ch.fillStyle = '#181a1e';
  ch.fillRect(0, 0, 128, 128);
  ch.strokeStyle = '#ff9f0a';
  ch.lineWidth = 20;
  ch.beginPath();
  ch.moveTo(34, 24);
  ch.lineTo(86, 64);
  ch.lineTo(34, 104);
  ch.stroke();
  const chevronMap = new THREE.CanvasTexture(chC);
  chevronMap.colorSpace = THREE.SRGBColorSpace;

  // 9. Contact Shadow Disc & Smoke Puff
  const [shC, sh] = makeCanvas(256, 256);
  const sg = sh.createRadialGradient(128, 128, 18, 128, 128, 120);
  sg.addColorStop(0, 'rgba(0,0,0,0.82)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.48)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sh.fillStyle = sg;
  sh.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shC);

  const [smC, sm] = makeCanvas(128, 128);
  const smg = sm.createRadialGradient(64, 64, 6, 64, 64, 60);
  smg.addColorStop(0, 'rgba(255,255,255,0.88)');
  smg.addColorStop(0.45, 'rgba(242,238,232,0.45)');
  smg.addColorStop(1, 'rgba(242,238,232,0)');
  sm.fillStyle = smg;
  sm.fillRect(0, 0, 128, 128);
  const smokeMap = new THREE.CanvasTexture(smC);

  const all = [
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    dirtMap,
    dirtBump,
    curbMap,
    terrainMap,
    terrainBump,
    carbonMap,
    buildingMap,
    buildingEmissiveMap,
    rampMap,
    chevronMap,
    contactShadowMap,
    smokeMap,
  ];

  return {
    asphaltMap,
    asphaltBump,
    asphaltRoughness,
    dirtMap,
    dirtBump,
    curbMap,
    terrainMap,
    terrainBump,
    carbonMap,
    buildingMap,
    buildingEmissiveMap,
    rampMap,
    chevronMap,
    contactShadowMap,
    smokeMap,
    dispose: () => all.forEach((t) => t.dispose()),
  };
}
