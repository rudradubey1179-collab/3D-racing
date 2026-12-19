import * as THREE from 'three';
import type { ProceduralTextureSet } from './proceduralTextures';

export interface BuiltCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group; // pitches, rolls, and bounces on suspension
  wheelPivots: THREE.Group[]; // [FL, FR] steer on Y
  wheelSpinners: THREE.Group[]; // [FL, FR, RL, RR] spin on X
  brakeLightMat: THREE.MeshStandardMaterial;
  boostFlameGroup: THREE.Group;
  paintMat: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export interface CarVisualOptions {
  bodyColor: string;
  caliperColor: string;
  accentColor: string;
  textures: ProceduralTextureSet;
}

/**
 * Builds a sleek, sculpted composite GT supercar oriented facing +Z with
 * bottom-center pivot flush with the road (y = 0). Length ~4.52m, width ~1.98m.
 */
export function buildGtCar(options: CarVisualOptions): BuiltCarRig {
  const { bodyColor, caliperColor, accentColor, textures } = options;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // Clearcoat metallic automotive paint
  const paintMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(bodyColor),
      metalness: 0.68,
      roughness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.25,
    }),
  );

  // Dark tinted cockpit glass
  const glassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x0d1117,
      metalness: 0.15,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.45,
    }),
  );

  // Brushed carbon fiber aero kit
  const carbonMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      roughness: 0.42,
      metalness: 0.35,
    }),
  );

  // Matte dark underbody / vents / diffuser
  const matteTrimMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentColor),
      roughness: 0.82,
      metalness: 0.12,
    }),
  );

  // Machined alloy / exhaust titanium
  const alloyMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd0d4dc,
      roughness: 0.22,
      metalness: 0.92,
    }),
  );

  const brakeDiscMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6c727c,
      roughness: 0.38,
      metalness: 0.85,
    }),
  );

  const caliperMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(caliperColor),
      roughness: 0.32,
      metalness: 0.45,
    }),
  );

  const tireMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x16171a,
      roughness: 0.92,
      metalness: 0.05,
    }),
  );

  const headlightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff7e6,
      emissive: 0xffe8bf,
      emissiveIntensity: 2.0,
      roughness: 0.15,
    }),
  );

  const brakeLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x8f0d0d,
      emissive: 0xd91010,
      emissiveIntensity: 1.65,
      roughness: 0.18,
    }),
  );

  // 1. Primary Sculpted Chassis Lower Body (ExtrudeGeometry side profile centered on X)
  // Shape lies in XY where X = car Z-axis (+X = front +Z after rotateY(-PI/2))
  const chassisShape = new THREE.Shape();
  chassisShape.moveTo(-2.12, 0.22); // rear diffuser edge
  chassisShape.lineTo(-2.18, 0.56); // rear vertical fascia
  chassisShape.quadraticCurveTo(-2.10, 0.82, -1.78, 0.86); // rear decklid edge
  chassisShape.lineTo(-1.05, 0.88); // rear fender haunch
  chassisShape.lineTo(0.78, 0.78);  // beltline slope toward hood
  chassisShape.quadraticCurveTo(1.55, 0.72, 2.02, 0.52); // sculpted low nose
  chassisShape.quadraticCurveTo(2.26, 0.40, 2.24, 0.24); // front bumper curve
  chassisShape.lineTo(2.12, 0.18);  // splitter base
  chassisShape.lineTo(-2.12, 0.20); // flat floor
  chassisShape.closePath();

  const mainBodyGeo = trackGeo(
    new THREE.ExtrudeGeometry(chassisShape, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.14,
      bevelSize: 0.08,
      bevelSegments: 4,
      curveSegments: 16,
    }),
  );
  // Center extruded Z and orient so +X of shape becomes +Z (front)
  mainBodyGeo.translate(0, 0, -0.83);
  mainBodyGeo.rotateY(-Math.PI / 2);

  const mainBodyMesh = new THREE.Mesh(mainBodyGeo, paintMat);
  mainBodyMesh.castShadow = true;
  mainBodyMesh.receiveShadow = true;
  bodyGroup.add(mainBodyMesh);

  // 2. Sculpted Teardrop Roofline & Cockpit Canopy
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-1.26, 0.78);
  canopyShape.quadraticCurveTo(-0.72, 1.18, -0.05, 1.21); // fastback slope to peak
  canopyShape.quadraticCurveTo(0.45, 1.20, 0.96, 0.76);    // steep raked windshield
  canopyShape.lineTo(-1.26, 0.78);
  canopyShape.closePath();

  const canopyGeo = trackGeo(
    new THREE.ExtrudeGeometry(canopyShape, {
      depth: 1.18,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.05,
      bevelSegments: 3,
      curveSegments: 14,
    }),
  );
  canopyGeo.translate(0, 0, -0.59);
  canopyGeo.rotateY(-Math.PI / 2);
  const canopyMesh = new THREE.Mesh(canopyGeo, glassMat);
  canopyMesh.castShadow = true;
  bodyGroup.add(canopyMesh);

  // Body-colored roof crown cap over glass for authentic GT silhouette
  const roofCapGeo = trackGeo(new THREE.BoxGeometry(1.06, 0.055, 0.92));
  const roofCap = new THREE.Mesh(roofCapGeo, paintMat);
  roofCap.position.set(0, 1.21, -0.18);
  roofCap.rotation.x = 0.04;
  roofCap.castShadow = true;
  bodyGroup.add(roofCap);

  // Rear louver deck panel (painted fastback ribs)
  const deckGeo = trackGeo(new THREE.BoxGeometry(0.98, 0.04, 0.62));
  const deckMesh = new THREE.Mesh(deckGeo, matteTrimMat);
  deckMesh.position.set(0, 0.96, -1.16);
  deckMesh.rotation.x = -0.34;
  bodyGroup.add(deckMesh);

  // 3. Flared Wheel Arch Haunches (4 muscular shoulder fenders)
  const archGeo = trackGeo(new THREE.CylinderGeometry(0.42, 0.44, 0.34, 18, 1, false, 0, Math.PI));
  archGeo.rotateZ(Math.PI / 2);
  const archCoords: [number, number, number][] = [
    [-0.86, 0.34, 1.38],
    [0.86, 0.34, 1.38],
    [-0.89, 0.36, -1.36],
    [0.89, 0.36, -1.36],
  ];
  for (const [ax, ay, az] of archCoords) {
    const arch = new THREE.Mesh(archGeo, paintMat);
    arch.position.set(ax, ay, az);
    arch.castShadow = true;
    bodyGroup.add(arch);
  }

  // Dark wheel-well inner liners so wheels never see sky through body
  const wellGeo = trackGeo(new THREE.CylinderGeometry(0.39, 0.39, 0.36, 16));
  wellGeo.rotateZ(Math.PI / 2);
  for (const [ax, ay, az] of archCoords) {
    const well = new THREE.Mesh(wellGeo, matteTrimMat);
    well.position.set(ax * 0.88, ay, az);
    bodyGroup.add(well);
  }

  // 4. Front Carbon Splitter & Side Canards
  const splitterGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.045, 0.56));
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.17, 2.06);
  splitter.castShadow = true;
  bodyGroup.add(splitter);

  // Recessed front intake mouth
  const grilleGeo = trackGeo(new THREE.BoxGeometry(1.42, 0.22, 0.16));
  const grille = new THREE.Mesh(grilleGeo, matteTrimMat);
  grille.position.set(0, 0.31, 2.22);
  bodyGroup.add(grille);

  // Side Carbon Rocker Skirts
  const skirtGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.07, 2.05));
  for (const sx of [-0.94, 0.94]) {
    const skirt = new THREE.Mesh(skirtGeo, carbonMat);
    skirt.position.set(sx, 0.19, 0.02);
    skirt.castShadow = true;
    bodyGroup.add(skirt);
  }

  // Side Air Intakes (sculpted dark scoops ahead of rear wheels)
  const intakeGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.62));
  for (const sx of [-0.94, 0.94]) {
    const intake = new THREE.Mesh(intakeGeo, matteTrimMat);
    intake.position.set(sx, 0.56, -0.58);
    bodyGroup.add(intake);
  }

  // 5. Rear Carbon Diffuser + Vertical Aero Strakes
  const diffuserGeo = trackGeo(new THREE.BoxGeometry(1.68, 0.18, 0.24));
  const diffuser = new THREE.Mesh(diffuserGeo, carbonMat);
  diffuser.position.set(0, 0.26, -2.14);
  bodyGroup.add(diffuser);

  const strakeGeo = trackGeo(new THREE.BoxGeometry(0.03, 0.19, 0.32));
  for (const fx of [-0.56, -0.28, 0.28, 0.56]) {
    const strake = new THREE.Mesh(strakeGeo, carbonMat);
    strake.position.set(fx, 0.25, -2.16);
    bodyGroup.add(strake);
  }

  // 6. Sculpted Rear GT Wing + Twin Swan-Neck Pylons + Endplates
  const wingBladeGeo = trackGeo(new THREE.BoxGeometry(1.94, 0.055, 0.34));
  const wingBlade = new THREE.Mesh(wingBladeGeo, carbonMat);
  wingBlade.position.set(0, 1.15, -1.98);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  bodyGroup.add(wingBlade);

  const pylonGeo = trackGeo(new THREE.BoxGeometry(0.05, 0.32, 0.2));
  for (const px of [-0.46, 0.46]) {
    const pylon = new THREE.Mesh(pylonGeo, matteTrimMat);
    pylon.position.set(px, 0.98, -1.94);
    pylon.rotation.x = -0.18;
    pylon.castShadow = true;
    bodyGroup.add(pylon);
  }

  const endplateGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.22, 0.42));
  for (const ex of [-0.97, 0.97]) {
    const ep = new THREE.Mesh(endplateGeo, paintMat);
    ep.position.set(ex, 1.15, -1.98);
    ep.castShadow = true;
    bodyGroup.add(ep);
  }

  // 7. Side Wing Mirrors
  const mirrorStemGeo = trackGeo(new THREE.BoxGeometry(0.18, 0.03, 0.05));
  const mirrorCapGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.09, 0.14));
  for (const s of [-1, 1]) {
    const stem = new THREE.Mesh(mirrorStemGeo, matteTrimMat);
    stem.position.set(s * 0.86, 0.84, 0.56);
    bodyGroup.add(stem);
    const cap = new THREE.Mesh(mirrorCapGeo, paintMat);
    cap.position.set(s * 0.98, 0.87, 0.54);
    bodyGroup.add(cap);
  }

  // 8. Signature LED Headlights & Full-Width Rear Lightbar
  const hlHousingGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.09, 0.24));
  const hlBladeGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.045, 0.08));
  for (const s of [-1, 1]) {
    const housing = new THREE.Mesh(hlHousingGeo, matteTrimMat);
    housing.position.set(s * 0.66, 0.56, 2.02);
    housing.rotation.y = s * 0.22;
    housing.rotation.x = 0.24;
    bodyGroup.add(housing);

    const blade = new THREE.Mesh(hlBladeGeo, headlightMat);
    blade.position.set(s * 0.67, 0.57, 2.12);
    blade.rotation.y = s * 0.22;
    bodyGroup.add(blade);
  }

  // Rear full-width LED tail-light bar
  const tailBarGeo = trackGeo(new THREE.BoxGeometry(1.66, 0.065, 0.08));
  const tailBar = new THREE.Mesh(tailBarGeo, brakeLightMat);
  tailBar.position.set(0, 0.69, -2.24);
  bodyGroup.add(tailBar);

  // Side tail corner accents
  const tailCornerGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.11, 0.12));
  for (const s of [-1, 1]) {
    const corner = new THREE.Mesh(tailCornerGeo, brakeLightMat);
    corner.position.set(s * 0.72, 0.69, -2.22);
    bodyGroup.add(corner);
  }

  // 9. Twin Titanium Exhaust Pipes + Boost Flame Cones
  const pipeGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.072, 0.22, 16));
  pipeGeo.rotateX(Math.PI / 2);
  const boostFlameGroup = new THREE.Group();
  const flameMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffb336,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const flameCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfff5d6,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const flameGeo = trackGeo(new THREE.ConeGeometry(0.085, 0.75, 10));
  flameGeo.rotateX(-Math.PI / 2);
  const flameCoreGeo = trackGeo(new THREE.ConeGeometry(0.048, 0.48, 8));
  flameCoreGeo.rotateX(-Math.PI / 2);

  for (const ex of [-0.22, 0.22]) {
    const pipe = new THREE.Mesh(pipeGeo, alloyMat);
    pipe.position.set(ex, 0.32, -2.24);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ex, 0.32, -2.62);
    boostFlameGroup.add(flame);

    const core = new THREE.Mesh(flameCoreGeo, flameCoreMat);
    core.position.set(ex, 0.32, -2.48);
    boostFlameGroup.add(core);
  }
  boostFlameGroup.visible = false;
  bodyGroup.add(boostFlameGroup);

  // 10. Four Sculpted Wheels (Lathe tires, twin-spoke rims, brake discs, calipers)
  const tireProfile = [
    new THREE.Vector2(0.24, -0.14),
    new THREE.Vector2(0.32, -0.145),
    new THREE.Vector2(0.345, -0.11),
    new THREE.Vector2(0.345, 0.11),
    new THREE.Vector2(0.32, 0.145),
    new THREE.Vector2(0.24, 0.14),
  ];
  const tireGeo = trackGeo(new THREE.LatheGeometry(tireProfile, 24));
  tireGeo.rotateZ(Math.PI / 2);

  const rimBarrelGeo = trackGeo(new THREE.CylinderGeometry(0.235, 0.235, 0.24, 20));
  rimBarrelGeo.rotateZ(Math.PI / 2);

  const spokeGeo = trackGeo(new THREE.BoxGeometry(0.035, 0.41, 0.032));
  const hubGeo = trackGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.27, 12));
  hubGeo.rotateZ(Math.PI / 2);
  const discGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 16));
  discGeo.rotateZ(Math.PI / 2);
  const caliperGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.14, 0.09));

  const wheelCoords: [number, number, number, boolean][] = [
    [-0.92, 0.34, 1.38, true],   // FL
    [0.92, 0.34, 1.38, true],    // FR
    [-0.95, 0.34, -1.36, false], // RL
    [0.95, 0.34, -1.36, false],  // RR
  ];

  const wheelPivots: THREE.Group[] = [];
  const wheelSpinners: THREE.Group[] = [];

  for (const [wx, wy, wz, isFront] of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wy, wz);
    root.add(pivot);

    // Non-spinning brake caliper attached to steer pivot
    const cal = new THREE.Mesh(caliperGeo, caliperMat);
    cal.position.set(wx > 0 ? 0.03 : -0.03, 0.06, -0.14);
    pivot.add(cal);

    const spinner = new THREE.Group();
    pivot.add(spinner);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinner.add(tire);

    const barrel = new THREE.Mesh(rimBarrelGeo, matteTrimMat);
    spinner.add(barrel);

    const disc = new THREE.Mesh(discGeo, brakeDiscMat);
    spinner.add(disc);

    const hub = new THREE.Mesh(hubGeo, alloyMat);
    spinner.add(hub);

    // 5-spoke machined alloy star
    const sideOffset = wx > 0 ? 0.115 : -0.115;
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.position.x = sideOffset;
      spoke.rotation.x = (s / 5) * Math.PI * 2;
      spinner.add(spoke);
    }

    if (isFront) {
      wheelPivots.push(pivot);
    }
    wheelSpinners.push(spinner);
  }

  // 11. Soft Grounded Contact Shadow Plane beneath the car
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(2.85, 5.45));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.035;
  root.add(shadowMesh);

  return {
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinners,
    brakeLightMat,
    boostFlameGroup,
    paintMat,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
