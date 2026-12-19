import * as THREE from 'three';
import type { CarSpec, PaintSwatch } from '../game/carRoster';
import type { WorldTextureSet } from './worldTextures';

export interface OpenCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpinners: THREE.Group[];
  paintMat: THREE.MeshPhysicalMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.Group;
  boostFlameGroup: THREE.Group;
  dispose: () => void;
}

/**
 * Builds 6 genuinely distinct sculpted multi-part procedural car classes
 * oriented facing +Z with bottom-center pivot flush with road (y = 0).
 */
export function buildCarModel(
  spec: CarSpec,
  paint: PaintSwatch,
  textures: WorldTextureSet,
  isTraffic = false,
): OpenCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const tg = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const tm = <T extends THREE.Material>(m: T): T => (mats.push(m), m);

  // Refined PBR clearcoat paint (balanced roughness so it gleams cleanly without blinding glare)
  const paintMat = tm(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paint.hex),
      metalness: isTraffic ? 0.35 : 0.62,
      roughness: isTraffic ? 0.42 : 0.28,
      clearcoat: isTraffic ? 0.45 : 0.95,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.05,
    }),
  );

  const glassMat = tm(
    new THREE.MeshPhysicalMaterial({
      color: 0x101722,
      metalness: 0.12,
      roughness: 0.08,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.15,
    }),
  );

  const carbonMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      roughness: 0.45,
      metalness: 0.32,
    }),
  );

  const accentMat = tm(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(paint.accent),
      roughness: 0.78,
      metalness: 0.16,
    }),
  );

  const caliperMat = tm(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(paint.caliper),
      roughness: 0.34,
      metalness: 0.45,
    }),
  );

  const alloyMat = tm(
    new THREE.MeshStandardMaterial({
      color: spec.id === 'rally' ? 0xd9a82b : 0xcbd0d8,
      roughness: 0.26,
      metalness: 0.88,
    }),
  );

  const tireMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x17181c,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );

  const headlightMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xfff8eb,
      emissive: 0xffeccf,
      emissiveIntensity: 1.5,
      roughness: 0.18,
    }),
  );

  const brakeLightMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x8a0d0d,
      emissive: 0xe01616,
      emissiveIntensity: 1.35,
      roughness: 0.2,
    }),
  );

  // Per-class proportions & silhouettes
  const halfLen = spec.lengthM * 0.5;
  const halfWid = spec.widthM * 0.5;
  const isRally = spec.id === 'rally';
  const isHyper = spec.id === 'hypercar';
  const isMuscle = spec.id === 'muscle';
  const isSedan = spec.id === 'gt-sedan';
  const isRetro = spec.id === 'retro-compact';

  const rideH = isRally ? 0.29 : isHyper ? 0.18 : isRetro ? 0.24 : 0.22;
  const beltH = isRally ? 0.94 : isHyper ? 0.72 : isMuscle ? 0.88 : isRetro ? 0.88 : 0.84;
  const roofH = isRally ? 1.44 : isHyper ? 1.12 : isMuscle ? 1.24 : isRetro ? 1.38 : isSedan ? 1.32 : 1.22;
  const wheelR = isRally ? 0.37 : isRetro ? 0.29 : 0.34;
  const wheelZFront = halfLen * (isRetro ? 0.62 : 0.61);
  const wheelZRear = -halfLen * (isRetro ? 0.62 : 0.60);

  // 1. Primary sculpted side profile (ExtrudeGeometry)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-halfLen + 0.1, rideH);
  bodyShape.lineTo(-halfLen, beltH * 0.72);
  bodyShape.quadraticCurveTo(-halfLen + 0.1, beltH + 0.04, -halfLen + 0.45, beltH + 0.04);
  if (isRetro || isRally) {
    // Classic hatch / rally boxy shoulder
    bodyShape.lineTo(-halfLen + 0.35, roofH - 0.08);
    bodyShape.quadraticCurveTo(-halfLen + 0.55, roofH, 0.22, roofH);
    bodyShape.lineTo(0.82, beltH - 0.02);
  } else {
    bodyShape.lineTo(0.76, beltH - 0.04);
  }
  bodyShape.quadraticCurveTo(halfLen - 0.55, beltH - (isHyper ? 0.14 : 0.08), halfLen - 0.12, rideH + 0.28);
  bodyShape.quadraticCurveTo(halfLen + 0.04, rideH + 0.15, halfLen, rideH + 0.02);
  bodyShape.lineTo(-halfLen + 0.1, rideH);
  bodyShape.closePath();

  const bodyDepth = spec.widthM - 0.24;
  const bodyGeo = tg(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: bodyDepth,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.065,
      bevelSegments: isTraffic ? 2 : 5,
      curveSegments: isTraffic ? 10 : 20,
    }),
  );
  bodyGeo.translate(0, 0, -bodyDepth * 0.5);
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.computeVertexNormals();
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // 2. Sculpted Cabin Glass Greenhouse
  const cabShape = new THREE.Shape();
  if (isRetro || isRally) {
    cabShape.moveTo(-halfLen + 0.42, beltH);
    cabShape.lineTo(-halfLen + 0.54, roofH - 0.05);
    cabShape.lineTo(0.18, roofH - 0.04);
    cabShape.lineTo(0.72, beltH - 0.02);
  } else if (isSedan) {
    cabShape.moveTo(-halfLen + 0.92, beltH);
    cabShape.quadraticCurveTo(-0.95, roofH, -0.35, roofH);
    cabShape.lineTo(0.32, roofH - 0.02);
    cabShape.lineTo(0.95, beltH - 0.04);
  } else if (isHyper) {
    cabShape.moveTo(-1.15, beltH - 0.04);
    cabShape.quadraticCurveTo(-0.55, roofH + 0.02, 0.08, roofH);
    cabShape.quadraticCurveTo(0.65, roofH - 0.04, 1.05, beltH - 0.06);
  } else {
    cabShape.moveTo(-1.32, beltH - 0.02);
    cabShape.quadraticCurveTo(-0.68, roofH, 0.02, roofH);
    cabShape.lineTo(0.78, beltH - 0.04);
  }
  cabShape.closePath();

  const cabDepth = spec.widthM * (isRetro ? 0.74 : isHyper ? 0.66 : 0.70);
  const cabGeo = tg(
    new THREE.ExtrudeGeometry(cabShape, {
      depth: cabDepth,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.04,
      bevelSegments: 2,
      curveSegments: 10,
    }),
  );
  cabGeo.translate(0, 0, -cabDepth * 0.5);
  cabGeo.rotateY(-Math.PI / 2);
  const cabMesh = new THREE.Mesh(cabGeo, glassMat);
  cabMesh.castShadow = true;
  bodyGroup.add(cabMesh);

  // Body-colored roof crown cap tucked flush onto curved glass
  const roofCapLen = isRetro || isRally ? 1.48 : isSedan ? 1.05 : 0.78;
  const roofCap = new THREE.Mesh(
    tg(new THREE.BoxGeometry(cabDepth - 0.14, 0.04, roofCapLen)),
    paintMat,
  );
  roofCap.position.set(0, roofH - 0.015, isRetro || isRally ? -0.35 : -0.18);
  bodyGroup.add(roofCap);

  // 3. Class-Specific Hero Signature Details!
  if (isMuscle) {
    // Bold hood blower / scoop + twin center stripes
    const scoop = new THREE.Mesh(tg(new THREE.BoxGeometry(0.62, 0.14, 0.92)), accentMat);
    scoop.position.set(0, beltH + 0.04, halfLen * 0.36);
    bodyGroup.add(scoop);

    const stripeGeo = tg(new THREE.BoxGeometry(0.18, 0.02, spec.lengthM - 0.35));
    for (const sx of [-0.22, 0.22]) {
      const st = new THREE.Mesh(stripeGeo, accentMat);
      st.position.set(sx, beltH + 0.055, 0);
      bodyGroup.add(st);
    }

    // Rear deck ducktail lip spoiler
    const lip = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.24, 0.12, 0.18)), accentMat);
    lip.position.set(0, beltH + 0.10, -halfLen + 0.12);
    lip.rotation.x = -0.35;
    bodyGroup.add(lip);
  } else if (isHyper) {
    // Sculpted rear GT swan-neck wing + deep side aero scoops + carbon splitter
    const wing = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.04, 0.055, 0.36)), carbonMat);
    wing.position.set(0, roofH - 0.02, -halfLen + 0.22);
    wing.rotation.x = 0.12;
    wing.castShadow = true;
    bodyGroup.add(wing);

    const pylonGeo = tg(new THREE.BoxGeometry(0.05, 0.38, 0.18));
    for (const px of [-0.46, 0.46]) {
      const py = new THREE.Mesh(pylonGeo, accentMat);
      py.position.set(px, beltH + 0.18, -halfLen + 0.26);
      bodyGroup.add(py);
    }

    const splitter = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM + 0.04, 0.045, 0.56)), carbonMat);
    splitter.position.set(0, rideH - 0.02, halfLen - 0.14);
    bodyGroup.add(splitter);
  } else if (spec.id === 'jdm-coupe') {
    // Street Tuner mid-height curved GT wing + front intercooler grille
    const wing = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.18, 0.05, 0.28)), carbonMat);
    wing.position.set(0, beltH + 0.28, -halfLen + 0.24);
    wing.rotation.x = 0.08;
    bodyGroup.add(wing);
    for (const px of [-0.52, 0.52]) {
      const py = new THREE.Mesh(tg(new THREE.BoxGeometry(0.045, 0.28, 0.16)), accentMat);
      py.position.set(px, beltH + 0.14, -halfLen + 0.26);
      bodyGroup.add(py);
    }
    const intercooler = new THREE.Mesh(tg(new THREE.BoxGeometry(1.18, 0.20, 0.08)), alloyMat);
    intercooler.position.set(0, rideH + 0.12, halfLen + 0.02);
    bodyGroup.add(intercooler);
  } else if (isRally) {
    // Roof rack light bar + front tubular skid bullbar + chunky hatch wing
    const wing = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.14, 0.07, 0.34)), accentMat);
    wing.position.set(0, roofH + 0.08, -halfLen + 0.35);
    wing.rotation.x = 0.18;
    bodyGroup.add(wing);

    const podBar = new THREE.Mesh(tg(new THREE.BoxGeometry(1.18, 0.07, 0.16)), accentMat);
    podBar.position.set(0, roofH + 0.08, 0.06);
    bodyGroup.add(podBar);
    const podGeo = tg(new THREE.CylinderGeometry(0.085, 0.085, 0.08, 12));
    podGeo.rotateX(Math.PI / 2);
    for (const px of [-0.36, -0.12, 0.12, 0.36]) {
      const pod = new THREE.Mesh(podGeo, headlightMat);
      pod.position.set(px, roofH + 0.09, 0.16);
      bodyGroup.add(pod);
    }

    const bullbar = new THREE.Mesh(tg(new THREE.BoxGeometry(1.22, 0.16, 0.18)), accentMat);
    bullbar.position.set(0, rideH + 0.2, halfLen + 0.08);
    bodyGroup.add(bullbar);
  } else if (isSedan) {
    // Subtle luxury ducktail lip & sleek lower side chrome trim
    const lip = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.32, 0.06, 0.12)), accentMat);
    lip.position.set(0, beltH + 0.06, -halfLen + 0.14);
    bodyGroup.add(lip);
    const trimGeo = tg(new THREE.BoxGeometry(0.04, 0.045, spec.lengthM * 0.54));
    for (const sx of [-halfWid + 0.02, halfWid - 0.02]) {
      const tr = new THREE.Mesh(trimGeo, alloyMat);
      tr.position.set(sx, rideH + 0.08, 0);
      bodyGroup.add(tr);
    }
  } else if (isRetro) {
    // Charming retro roof hatch visor + black rubber bumperettes
    const visor = new THREE.Mesh(tg(new THREE.BoxGeometry(cabDepth, 0.05, 0.22)), accentMat);
    visor.position.set(0, roofH + 0.01, -halfLen + 0.38);
    bodyGroup.add(visor);
    const fBumper = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM + 0.04, 0.12, 0.16)), accentMat);
    fBumper.position.set(0, rideH + 0.08, halfLen + 0.04);
    bodyGroup.add(fBumper);
  }

  // 4. Shared Mirrors, Rear Diffuser, Dual Exhausts
  const mirrorGeo = tg(new THREE.BoxGeometry(0.18, 0.08, 0.12));
  for (const s of [-1, 1]) {
    const mir = new THREE.Mesh(mirrorGeo, paintMat);
    mir.position.set(s * (halfWid - 0.02), beltH + 0.06, 0.45);
    bodyGroup.add(mir);
  }

  const diff = new THREE.Mesh(tg(new THREE.BoxGeometry(spec.widthM - 0.36, 0.16, 0.18)), accentMat);
  diff.position.set(0, rideH + 0.04, -halfLen - 0.01);
  bodyGroup.add(diff);

  const pipeGeo = tg(new THREE.CylinderGeometry(0.062, 0.068, 0.22, 12));
  pipeGeo.rotateX(Math.PI / 2);
  const boostFlameGroup = new THREE.Group();
  const flameMat = tm(
    new THREE.MeshBasicMaterial({
      color: 0xffb336,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const fGeo = tg(new THREE.ConeGeometry(0.08, 0.72, 10));
  fGeo.rotateX(-Math.PI / 2);
  for (const ex of [-0.28, 0.28]) {
    const p = new THREE.Mesh(pipeGeo, alloyMat);
    p.position.set(ex, rideH + 0.06, -halfLen - 0.08);
    bodyGroup.add(p);

    const flame = new THREE.Mesh(fGeo, flameMat);
    flame.position.set(ex, rideH + 0.06, -halfLen - 0.45);
    boostFlameGroup.add(flame);
  }
  boostFlameGroup.visible = false;
  bodyGroup.add(boostFlameGroup);

  // 5. Headlights + Soft Volumetric Ground Light Cones (for Dusk & Night!)
  const hlGeo = isRetro
    ? tg(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14).rotateX(Math.PI / 2))
    : tg(new THREE.BoxGeometry(0.42, 0.075, 0.1));
  for (const s of [-1, 1]) {
    const hl = new THREE.Mesh(hlGeo, headlightMat);
    hl.position.set(s * (halfWid - 0.34), beltH - 0.24, halfLen + 0.02);
    bodyGroup.add(hl);
  }

  // Soft feathered ground-projected headlight pool (zero harsh cone geometry!)
  const headlightBeams = new THREE.Group();
  const beamCanvas = document.createElement('canvas');
  beamCanvas.width = 256;
  beamCanvas.height = 256;
  const bCtx = beamCanvas.getContext('2d')!;
  const grad = bCtx.createRadialGradient(128, 224, 6, 128, 120, 138);
  grad.addColorStop(0, 'rgba(255, 240, 205, 0.58)');
  grad.addColorStop(0.35, 'rgba(255, 232, 188, 0.24)');
  grad.addColorStop(0.7, 'rgba(255, 224, 175, 0.06)');
  grad.addColorStop(1, 'rgba(255, 224, 175, 0)');
  bCtx.fillStyle = grad;
  bCtx.fillRect(0, 0, 256, 256);
  const beamTex = new THREE.CanvasTexture(beamCanvas);
  beamTex.colorSpace = THREE.SRGBColorSpace;

  const beamPoolGeo = tg(new THREE.PlaneGeometry(7.2, 19).rotateX(-Math.PI / 2));
  const beamPoolMat = tm(
    new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  const beamPool = new THREE.Mesh(beamPoolGeo, beamPoolMat);
  beamPool.position.set(0, 0.06, halfLen + 8.6);
  headlightBeams.add(beamPool);
  headlightBeams.visible = false;
  bodyGroup.add(headlightBeams);

  // 6. Signature Rear Tail-Lights
  const tailGeo = isHyper
    ? tg(new THREE.BoxGeometry(spec.widthM - 0.24, 0.065, 0.08))
    : tg(new THREE.BoxGeometry(0.46, 0.09, 0.08));
  if (isHyper) {
    const tb = new THREE.Mesh(tailGeo, brakeLightMat);
    tb.position.set(0, beltH - 0.12, -halfLen - 0.02);
    bodyGroup.add(tb);
  } else {
    for (const s of [-1, 1]) {
      const tl = new THREE.Mesh(tailGeo, brakeLightMat);
      tl.position.set(s * (halfWid - 0.36), beltH - 0.14, -halfLen - 0.02);
      bodyGroup.add(tl);
    }
  }

  // 7. Four Articulated Wheel Assemblies (Lathe tire + rim + spokes + brake caliper)
  const tireProfile = [
    new THREE.Vector2(wheelR * 0.68, -0.14),
    new THREE.Vector2(wheelR * 0.94, -0.145),
    new THREE.Vector2(wheelR, -0.105),
    new THREE.Vector2(wheelR, 0.105),
    new THREE.Vector2(wheelR * 0.94, 0.145),
    new THREE.Vector2(wheelR * 0.68, 0.14),
  ];
  const tireGeo = tg(new THREE.LatheGeometry(tireProfile, 22));
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = tg(new THREE.CylinderGeometry(wheelR * 0.66, wheelR * 0.66, 0.22, 16).rotateZ(Math.PI / 2));
  const spokeGeo = tg(new THREE.BoxGeometry(0.032, wheelR * 1.18, 0.032));
  const calGeo = tg(new THREE.BoxGeometry(0.08, 0.14, 0.09));

  const wheelPositions: [number, number, number, boolean][] = [
    [-halfWid - 0.01, wheelR, wheelZFront, true],
    [halfWid + 0.01, wheelR, wheelZFront, true],
    [-halfWid - 0.01, wheelR, wheelZRear, false],
    [halfWid + 0.01, wheelR, wheelZRear, false],
  ];

  const wheelPivots: THREE.Group[] = [];
  const wheelSpinners: THREE.Group[] = [];

  for (const [wx, wy, wz, isFront] of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    root.add(pivot);

    if (!isTraffic) {
      const cal = new THREE.Mesh(calGeo, caliperMat);
      cal.position.set(wx > 0 ? 0.03 : -0.03, 0.06, -0.12);
      pivot.add(cal);
    }

    const spinner = new THREE.Group();
    pivot.add(spinner);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const barrel = new THREE.Mesh(rimGeo, accentMat);
    spinner.add(barrel);

    const sideOff = wx > 0 ? 0.11 : -0.11;
    const spokeCount = isRally ? 6 : isMuscle ? 5 : 5;
    for (let k = 0; k < spokeCount; k++) {
      const sp = new THREE.Mesh(spokeGeo, alloyMat);
      sp.position.x = sideOff;
      sp.rotation.x = (k / spokeCount) * Math.PI * 2;
      spinner.add(sp);
    }

    if (isFront) wheelPivots.push(pivot);
    wheelSpinners.push(spinner);
  }

  // 8. Soft Grounded Contact Shadow Plane
  const shadowMesh = new THREE.Mesh(
    tg(new THREE.PlaneGeometry(spec.widthM + 0.9, spec.lengthM + 1.0).rotateX(-Math.PI / 2)),
    tm(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    ),
  );
  shadowMesh.position.y = 0.03;
  root.add(shadowMesh);

  return {
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinners,
    paintMat,
    caliperMat,
    accentMat,
    brakeLightMat,
    headlightMat,
    headlightBeams,
    boostFlameGroup,
    dispose: () => {
      beamTex.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
