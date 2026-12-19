import * as THREE from 'three';
import {
  OpenWorldMap,
  type RoadDefinition,
} from './openWorldMap';
import type { WorldTextureSet } from '../engine/worldTextures';

export interface ReactiveProp {
  mesh: THREE.Mesh;
  homeX: number;
  homeY: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  vrx: number;
  vrz: number;
  knocked: boolean;
}

export interface BuiltOpenWorld {
  group: THREE.Group;
  oceanMat: THREE.MeshStandardMaterial;
  oceanUniforms: { uTime: { value: number } };
  lampHeadMat: THREE.MeshStandardMaterial;
  buildingMat: THREE.MeshStandardMaterial;
  lighthouseBeacon: THREE.Group;
  eventBeacons: { id: string; group: THREE.Group; ring: THREE.Mesh }[];
  reactiveProps: ReactiveProp[];
  dispose: () => void;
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

export function buildOpenWorldScene(
  map: OpenWorldMap,
  textures: WorldTextureSet,
  isSoftwareGl: boolean,
): BuiltOpenWorld {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const tg = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const tm = <T extends THREE.Material>(m: T): T => (mats.push(m), m);

  // 1. Animated Coastal Ocean (clean matte-gloss Pacific blue — no blinding glare)
  const oceanUniforms = { uTime: { value: 0 } };
  const oceanGeo = tg(new THREE.PlaneGeometry(2400, 2400, isSoftwareGl ? 32 : 64, isSoftwareGl ? 32 : 64));
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x205975,
      roughness: 0.28,
      metalness: 0.45,
      envMapIntensity: 0.9,
    }),
  );
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(position.x * 0.04 + uTime * 1.0) * 0.28 + cos(position.z * 0.036 - uTime * 0.8) * 0.26;`,
      );
  };
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -0.8;
  ocean.receiveShadow = true;
  group.add(ocean);

  // 2. Sculpted Open-World Terrain with Depressed Troughs under ALL 4 Roads
  const terrainSize = 1120;
  const segs = isSoftwareGl ? 88 : 116;
  const terrainGeo = tg(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const tCols = new Float32Array(tPos.count * 3);

  const cSand = new THREE.Color(0xc2b294);
  const cGrass = new THREE.Color(0x5c7349);
  const cForest = new THREE.Color(0x455c3c);
  const cRock = new THREE.Color(0x8e7762);
  const cTemp = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const q = map.queryNearestRoad(x, z);
    const h = map.sampleTerrainHeight(x, z, q);
    tPos.setXYZ(i, x, h, z);

    if (h < 1.2) {
      cTemp.copy(cSand);
    } else if (x > 95 && z < 85 && z > -245) {
      cTemp.lerpColors(cGrass, cForest, Math.min(1, (h - 2) / 14));
    } else if (h > 12) {
      cTemp.lerpColors(cGrass, cRock, Math.min(1, (h - 12) / 16));
    } else {
      cTemp.copy(cGrass);
    }
    const v = Math.sin(x * 0.04) * Math.cos(z * 0.04) * 0.04;
    tCols[i * 3 + 0] = THREE.MathUtils.clamp(cTemp.r + v, 0, 1);
    tCols[i * 3 + 1] = THREE.MathUtils.clamp(cTemp.g + v, 0, 1);
    tCols[i * 3 + 2] = THREE.MathUtils.clamp(cTemp.b + v, 0, 1);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures.terrainMap,
      bumpMap: textures.terrainBump,
      bumpScale: 0.35,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.25,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. Interconnected Road Ribbons (Asphalt Highway/Downtown/Canyon + Dirt Forest Trail)
  const asphaltMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.055,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const dirtMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.dirtMap,
      bumpMap: textures.dirtBump,
      bumpScale: 0.09,
      roughness: 0.97,
      metalness: 0.01,
    }),
  );
  const curbMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      roughness: 0.85,
      metalness: 0.03,
    }),
  );
  const skirtMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x625d56,
      roughness: 0.92,
      side: THREE.DoubleSide,
    }),
  );
  const railMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x8e959f,
      roughness: 0.48,
      metalness: 0.65,
      side: THREE.DoubleSide,
    }),
  );

  for (const road of map.roads) {
    // Slight Y offset per road priority so junctions never z-fight
    const yLift = road.id === 'highway' ? 0.08 : road.id === 'downtown' ? 0.06 : road.id === 'canyon' ? 0.05 : 0.03;
    const roadGeo = buildRoadRibbon(road, -road.halfWidth, road.halfWidth, yLift, road.surface === 'dirt' ? 0.09 : 0.07);
    tg(roadGeo);
    const mesh = new THREE.Mesh(roadGeo, road.surface === 'dirt' ? dirtMat : asphaltMat);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Concrete embankments along both sides so elevation changes look rock-solid
    for (const side of [-1, 1]) {
      const skGeo = buildWallRibbon(road, side * (road.halfWidth + 0.35), yLift + 0.02, -4.5);
      tg(skGeo);
      group.add(new THREE.Mesh(skGeo, skirtMat));
    }

    // Curbs & guardrails on asphalt highway & canyon pass (cut out cleanly at junctions!)
    if (road.surface === 'asphalt' && road.id !== 'downtown') {
      const lCurb = buildRoadRibbon(road, -(road.halfWidth + 1.05), -road.halfWidth, yLift + 0.03, 0.2);
      const rCurb = buildRoadRibbon(road, road.halfWidth, road.halfWidth + 1.05, yLift + 0.03, 0.2);
      tg(lCurb); tg(rCurb);
      group.add(new THREE.Mesh(lCurb, curbMat), new THREE.Mesh(rCurb, curbMat));

      for (const side of [-1, 1]) {
        const railGeo = buildGuardrailRibbon(road, map.roads, side * (road.halfWidth + 1.25), yLift + 0.72, yLift + 0.36);
        tg(railGeo);
        group.add(new THREE.Mesh(railGeo, railMat));
      }
    }
  }

  // 4. Downtown Harbor Buildings (with emissive window map for Blue Hour / Night!)
  const buildingMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xd0d4da,
      map: textures.buildingMap,
      emissive: 0xffd28f,
      emissiveMap: textures.buildingEmissiveMap,
      emissiveIntensity: 0.08,
      roughness: 0.72,
      metalness: 0.18,
    }),
  );
  const roofMat = tm(new THREE.MeshStandardMaterial({ color: 0x3b3f47, roughness: 0.85 }));
  const rand = mulberry32(20261);

  // Place clean city blocks inside the Downtown Loop (-95..95 X, 0..150 Z) away from roads
  const buildingSpots: [number, number, number, number, number][] = [
    [-46, 52, 26, 26, 38],
    [-48, 108, 28, 24, 24],
    [12, 48, 30, 26, 48],
    [16, 106, 26, 24, 30],
    [66, 48, 24, 24, 22],
    [68, 114, 24, 22, 18],
    [-4, 128, 20, 16, 16],
    [-16, 6, 22, 18, 28],
  ];
  for (const [bx, bz, bw, bd, bh] of buildingSpots) {
    const q = map.queryNearestRoad(bx, bz);
    if (q.distFromCenter < q.sample.halfWidth + 14) continue;
    const by = map.sampleTerrainHeight(bx, bz, q);
    const bGeo = tg(new THREE.BoxGeometry(bw, bh, bd));
    const bMesh = new THREE.Mesh(bGeo, buildingMat);
    bMesh.position.set(bx, by + bh * 0.5 - 0.8, bz);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    group.add(bMesh);

    // Rooftop mechanical crown
    const cap = new THREE.Mesh(tg(new THREE.BoxGeometry(bw * 0.62, 2.2, bd * 0.62)), roofMat);
    cap.position.set(bx, by + bh - 0.1, bz);
    group.add(cap);
  }

  // 5. Scenic Landmark #1: Coastal Lighthouse on North-East Headland Bluff
  const lhGroup = new THREE.Group();
  const lhX = 368;
  const lhZ = -195;
  const lhY = Math.max(4.5, map.sampleTerrainHeight(lhX, lhZ));
  lhGroup.position.set(lhX, lhY, lhZ);

  const lhTower = new THREE.Mesh(
    tg(new THREE.CylinderGeometry(2.6, 4.6, 28, 16)),
    tm(new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.72 })),
  );
  lhTower.position.y = 14;
  lhTower.castShadow = true;
  lhGroup.add(lhTower);

  const lhStripe = new THREE.Mesh(
    tg(new THREE.CylinderGeometry(3.2, 3.8, 7.5, 16)),
    tm(new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.7 })),
  );
  lhStripe.position.y = 16;
  lhGroup.add(lhStripe);

  const lhCap = new THREE.Mesh(
    tg(new THREE.ConeGeometry(3.4, 4.5, 16)),
    tm(new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.55 })),
  );
  lhCap.position.y = 31.5;
  lhGroup.add(lhCap);

  const lighthouseBeacon = new THREE.Group();
  lighthouseBeacon.position.y = 28.4;
  const lhLamp = new THREE.Mesh(
    tg(new THREE.SphereGeometry(1.5, 12, 12)),
    tm(new THREE.MeshBasicMaterial({ color: 0xffe4ad })),
  );
  lighthouseBeacon.add(lhLamp);
  const lhBeamGeo = tg(new THREE.ConeGeometry(9, 85, 14, 1, true).rotateX(Math.PI / 2));
  const lhBeamMat = tm(
    new THREE.MeshBasicMaterial({
      color: 0xffe8b8,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const lhBeam = new THREE.Mesh(lhBeamGeo, lhBeamMat);
  lhBeam.position.z = 42.5;
  lighthouseBeacon.add(lhBeam);
  lhGroup.add(lighthouseBeacon);
  group.add(lhGroup);

  // 6. Scenic Landmark #2: Canyon Summit Overlook Arch
  const archPt = map.getRoadPoint('canyon', 0.65);
  const archG = new THREE.Group();
  archG.position.set(archPt.x, archPt.y, archPt.z);
  archG.rotation.y = Math.atan2(archPt.tx, archPt.tz);
  const archMat = tm(new THREE.MeshStandardMaterial({ color: 0x7d6552, roughness: 0.92 }));
  const archGeo = tg(new THREE.TorusGeometry(9.2, 1.5, 10, 24, Math.PI));
  const archMesh = new THREE.Mesh(archGeo, archMat);
  archMesh.position.y = 0.2;
  archMesh.castShadow = true;
  archG.add(archMesh);
  group.add(archG);

  // 7. World-Space Glowing Event Start Arches & Speed Trap Gates
  const eventBeacons: { id: string; group: THREE.Group; ring: THREE.Mesh }[] = [];
  for (const ev of map.events) {
    const eg = new THREE.Group();
    eg.position.set(ev.x, ev.y, ev.z);
    eg.rotation.y = ev.yaw;

    const eColor = new THREE.Color(ev.color);
    const pillarMat = tm(
      new THREE.MeshStandardMaterial({
        color: eColor,
        emissive: eColor,
        emissiveIntensity: 1.45,
        roughness: 0.3,
      }),
    );
    const darkMat = tm(new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.5, metalness: 0.7 }));

    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(tg(new THREE.BoxGeometry(0.45, 6.2, 0.45)), darkMat);
      p.position.set(s * 7.6, 3.1, 0);
      eg.add(p);
      const glowStrip = new THREE.Mesh(tg(new THREE.BoxGeometry(0.22, 5.6, 0.5)), pillarMat);
      glowStrip.position.set(s * 7.35, 3.1, 0);
      eg.add(glowStrip);
    }
    const bar = new THREE.Mesh(tg(new THREE.BoxGeometry(15.6, 0.42, 0.55)), pillarMat);
    bar.position.y = 6.2;
    eg.add(bar);

    const ringGeo = tg(new THREE.RingGeometry(2.6, 3.1, 28).rotateX(-Math.PI / 2));
    const ringMat = tm(
      new THREE.MeshBasicMaterial({
        color: eColor,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.14;
    eg.add(ring);

    group.add(eg);
    eventBeacons.push({ id: ev.id, group: eg, ring });
  }

  // Speed Trap slim glowing pylons
  const trapMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x32ade6,
      emissive: 0x32ade6,
      emissiveIntensity: 1.6,
    }),
  );
  for (const st of map.speedTraps) {
    const sg = new THREE.Group();
    sg.position.set(st.x, st.y, st.z);
    sg.rotation.y = st.yaw;
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(tg(new THREE.CylinderGeometry(0.18, 0.24, 4.4, 8)), trapMat);
      p.position.set(s * (st.width * 0.5), 2.2, 0);
      sg.add(p);
    }
    group.add(sg);
  }

  // 8. Stunt Ramps with Painted Launch Arrows
  const rampSideMat = tm(new THREE.MeshStandardMaterial({ color: 0x32353c, roughness: 0.72 }));
  const rampTopMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.rampMap,
      roughness: 0.65,
      metalness: 0.1,
    }),
  );
  for (const r of map.stuntRamps) {
    const rg = new THREE.Group();
    rg.position.set(r.x, r.y + 0.06, r.z);
    rg.rotation.y = r.yaw;

    const shape = new THREE.Shape();
    shape.moveTo(-r.length * 0.5, 0);
    shape.lineTo(r.length * 0.5, 0);
    shape.lineTo(r.length * 0.5, r.height);
    shape.closePath();

    const rGeo = tg(new THREE.ExtrudeGeometry(shape, { depth: r.width, bevelEnabled: false }));
    rGeo.translate(0, 0, -r.width * 0.5);
    rGeo.rotateY(-Math.PI / 2);
    rg.add(new THREE.Mesh(rGeo, rampSideMat));

    const deckLen = Math.hypot(r.length, r.height);
    const deck = new THREE.Mesh(tg(new THREE.PlaneGeometry(r.width, deckLen).rotateX(-Math.PI / 2)), rampTopMat);
    deck.position.set(0, r.height * 0.5 + 0.04, 0);
    deck.rotation.x = -Math.atan2(r.height, r.length);
    rg.add(deck);

    group.add(rg);
  }

  // 9. Highway Streetlamps (warm amber glow in Dusk & Night!)
  const lampHeadMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xfff0d0,
      emissive: 0xffb347,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    }),
  );
  const poleMat = tm(new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.5, metalness: 0.72 }));
  const lampPositions: { x: number; y: number; z: number; yaw: number; side: number }[] = [];

  for (const road of map.roads) {
    if (road.surface === 'dirt') continue;
    const stride = road.id === 'downtown' ? 14 : 18;
    for (let i = 4; i < road.samples.length; i += stride) {
      const s = road.samples[i];
      const side = 1;
      lampPositions.push({
        x: s.x + s.rx * side * (s.halfWidth + 1.55),
        y: s.y,
        z: s.z + s.rz * side * (s.halfWidth + 1.55),
        yaw: Math.atan2(s.tx, s.tz),
        side,
      });
    }
  }
  if (lampPositions.length > 0) {
    const poleInst = new THREE.InstancedMesh(tg(new THREE.CylinderGeometry(0.08, 0.13, 7.2, 6)), poleMat, lampPositions.length);
    const armInst = new THREE.InstancedMesh(tg(new THREE.BoxGeometry(1.7, 0.11, 0.12)), poleMat, lampPositions.length);
    const headInst = new THREE.InstancedMesh(tg(new THREE.BoxGeometry(0.58, 0.12, 0.28)), lampHeadMat, lampPositions.length);
    const dObj = new THREE.Object3D();
    lampPositions.forEach((lp, idx) => {
      dObj.position.set(lp.x, lp.y + 3.6, lp.z);
      dObj.rotation.set(0, lp.yaw, 0);
      dObj.scale.set(1, 1, 1);
      dObj.updateMatrix();
      poleInst.setMatrixAt(idx, dObj.matrix);

      const rx = Math.cos(lp.yaw);
      const rz = -Math.sin(lp.yaw);
      dObj.position.set(lp.x - rx * 0.78, lp.y + 7.15, lp.z - rz * 0.78);
      dObj.updateMatrix();
      armInst.setMatrixAt(idx, dObj.matrix);

      dObj.position.set(lp.x - rx * 1.45, lp.y + 7.05, lp.z - rz * 1.45);
      dObj.updateMatrix();
      headInst.setMatrixAt(idx, dObj.matrix);
    });
    poleInst.computeBoundingSphere();
    armInst.computeBoundingSphere();
    headInst.computeBoundingSphere();
    group.add(poleInst, armInst, headInst);
  }

  // 10. Instanced Trees (Palms along coast/downtown + Pines along canyon/forest) & Boulders
  const palms: { x: number; y: number; z: number; s: number; yaw: number; tint: number }[] = [];
  const pines: { x: number; y: number; z: number; s: number; yaw: number; tint: number }[] = [];
  const rocks: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number }[] = [];

  for (let i = 0; i < 650; i++) {
    const x = (rand() - 0.5) * 780;
    const z = (rand() - 0.5) * 620 - 40;
    const q = map.queryNearestRoad(x, z);
    if (q.distFromCenter < q.sample.halfWidth + 4.8) continue;
    // Skip downtown core block area
    if (x > -80 && x < 95 && z > -5 && z < 145) continue;
    const y = map.sampleTerrainHeight(x, z, q);
    if (y < 0.8) continue;

    const r = rand();
    if (z > 60 && x > -250 && r < 0.55) {
      palms.push({ x, y, z, s: 0.82 + rand() * 0.45, yaw: rand() * Math.PI * 2, tint: 0.85 + rand() * 0.25 });
    } else if (r < 0.78) {
      pines.push({ x, y, z, s: 0.85 + rand() * 0.65, yaw: rand() * Math.PI * 2, tint: 0.8 + rand() * 0.3 });
    } else {
      rocks.push({ x, y: y - 0.5, z, sx: 1.6 + rand() * 4.2, sy: 1.2 + rand() * 3.2, sz: 1.6 + rand() * 4.2, yaw: rand() * Math.PI * 2 });
    }
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  if (palms.length > 0) {
    const tGeo = tg(new THREE.CylinderGeometry(0.16, 0.34, 8.6, 8).translate(0, 4.3, 0));
    const tp = tGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < tp.count; v++) {
      const py = Math.max(0, tp.getY(v));
      tp.setX(v, tp.getX(v) + Math.pow(py / 8.6, 1.8) * 1.0);
    }
    tGeo.computeVertexNormals();
    const fGeos: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 8; f++) {
      const leaf = new THREE.PlaneGeometry(0.75, 4.1, 2, 5);
      const lp = leaf.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < lp.count; v++) {
        const y0 = lp.getY(v) + 2.05; // 0 at crown -> 4.1 at tip
        const u = Math.max(0, Math.min(1, y0 / 4.1));
        const taper = Math.sin(u * Math.PI) * (1 - u * 0.25);
        const x = lp.getX(v) * taper;
        const droop = Math.sin(u * 1.3) * 0.75 - Math.pow(u, 2.0) * 1.9;
        lp.setXYZ(v, x, droop, y0 * 0.92);
      }
      leaf.computeVertexNormals();
      leaf.rotateY((f / 8) * Math.PI * 2);
      fGeos.push(leaf);
    }
    const cGeo = tg(mergeSimple(fGeos));
    fGeos.forEach((g) => g.dispose());

    const trInst = new THREE.InstancedMesh(tGeo, tm(new THREE.MeshStandardMaterial({ color: 0x6e533d, roughness: 0.95, envMapIntensity: 0.2 })), palms.length);
    const crInst = new THREE.InstancedMesh(cGeo, tm(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, envMapIntensity: 0.2, side: THREE.DoubleSide })), palms.length);
    palms.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      trInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.x + Math.cos(-p.yaw) * 1.0 * p.s, p.y - 0.15 + 8.35 * p.s, p.z + Math.sin(-p.yaw) * 1.0 * p.s);
      dummy.updateMatrix();
      crInst.setMatrixAt(idx, dummy.matrix);
      col.setRGB(0.16 * p.tint, 0.34 * p.tint, 0.13 * p.tint);
      crInst.setColorAt(idx, col);
    });
    trInst.computeBoundingSphere();
    crInst.computeBoundingSphere();
    if (crInst.instanceColor) crInst.instanceColor.needsUpdate = true;
    group.add(trInst, crInst);
  }

  if (pines.length > 0) {
    const ptGeo = tg(new THREE.CylinderGeometry(0.18, 0.34, 3.0, 6).translate(0, 1.5, 0));
    const pcGeos = [
      new THREE.ConeGeometry(2.35, 4.4, 7).translate(0, 3.7, 0),
      new THREE.ConeGeometry(1.75, 3.9, 7).translate(0, 5.9, 0),
      new THREE.ConeGeometry(1.12, 3.2, 7).translate(0, 7.8, 0),
    ];
    const pcGeo = tg(mergeSimple(pcGeos));
    pcGeos.forEach((g) => g.dispose());
    const ptInst = new THREE.InstancedMesh(ptGeo, tm(new THREE.MeshStandardMaterial({ color: 0x4d3828, roughness: 0.96, envMapIntensity: 0.2 })), pines.length);
    const pcInst = new THREE.InstancedMesh(pcGeo, tm(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, envMapIntensity: 0.18 })), pines.length);
    pines.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      ptInst.setMatrixAt(idx, dummy.matrix);
      pcInst.setMatrixAt(idx, dummy.matrix);
      col.setRGB(0.11 * p.tint, 0.23 * p.tint, 0.12 * p.tint);
      pcInst.setColorAt(idx, col);
    });
    ptInst.computeBoundingSphere();
    pcInst.computeBoundingSphere();
    if (pcInst.instanceColor) pcInst.instanceColor.needsUpdate = true;
    group.add(ptInst, pcInst);
  }

  if (rocks.length > 0) {
    const rGeo = tg(new THREE.DodecahedronGeometry(1.0, 1));
    const rInst = new THREE.InstancedMesh(rGeo, tm(new THREE.MeshStandardMaterial({ color: 0x8e7c6a, roughness: 0.94, flatShading: true })), rocks.length);
    rocks.forEach((r, idx) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0.15 * idx, r.yaw, 0.08 * idx);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rInst.setMatrixAt(idx, dummy.matrix);
    });
    rInst.computeBoundingSphere();
    group.add(rInst);
  }

  // 11. Reactive Breakable Cones along Event Edges & Plaza
  const reactiveProps: ReactiveProp[] = [];
  const coneGeo = tg(new THREE.ConeGeometry(0.24, 0.72, 8).translate(0, 0.36, 0));
  const coneMat = tm(new THREE.MeshStandardMaterial({ color: 0xf26419, roughness: 0.55 }));
  for (const ev of map.events) {
    const rx = Math.cos(ev.yaw);
    const rz = -Math.sin(ev.yaw);
    for (const side of [-1, 1]) {
      for (const back of [-3.5, 3.5]) {
        const cx = ev.x + rx * side * 6.4 - Math.sin(ev.yaw) * back;
        const cz = ev.z + rz * side * 6.4 - Math.cos(ev.yaw) * back;
        const mesh = new THREE.Mesh(coneGeo, coneMat);
        mesh.position.set(cx, ev.y + 0.06, cz);
        mesh.castShadow = true;
        group.add(mesh);
        reactiveProps.push({
          mesh,
          homeX: cx,
          homeY: ev.y + 0.06,
          homeZ: cz,
          x: cx,
          y: ev.y + 0.06,
          z: cz,
          vx: 0,
          vy: 0,
          vz: 0,
          rx: 0,
          rz: 0,
          vrx: 0,
          vrz: 0,
          knocked: false,
        });
      }
    }
  }

  return {
    group,
    oceanMat,
    oceanUniforms,
    lampHeadMat,
    buildingMat,
    lighthouseBeacon,
    eventBeacons,
    reactiveProps,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

function buildRoadRibbon(
  road: RoadDefinition,
  offsetLeft: number,
  offsetRight: number,
  yLift: number,
  vScale: number,
): THREE.BufferGeometry {
  const n = road.samples.length;
  const segCount = road.closed ? n : n - 1;
  const positions = new Float32Array((segCount + 1) * 2 * 3);
  const uvs = new Float32Array((segCount + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= segCount; i++) {
    const s = road.samples[i % n];
    const v = (i / Math.max(1, segCount)) * road.length * vScale;

    const pIdx = i * 6;
    positions[pIdx + 0] = s.x + s.rx * offsetLeft;
    positions[pIdx + 1] = s.y + yLift;
    positions[pIdx + 2] = s.z + s.rz * offsetLeft;
    positions[pIdx + 3] = s.x + s.rx * offsetRight;
    positions[pIdx + 4] = s.y + yLift;
    positions[pIdx + 5] = s.z + s.rz * offsetRight;

    const uIdx = i * 4;
    uvs[uIdx + 0] = 0;
    uvs[uIdx + 1] = v;
    uvs[uIdx + 2] = 1;
    uvs[uIdx + 3] = v;

    if (i < segCount) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      // Right-hand +Y upward normal: (b-a) x (c-a) = right x tangent = (0, +1, 0)
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildGuardrailRibbon(
  road: RoadDefinition,
  allRoads: RoadDefinition[],
  lateralOffset: number,
  topY: number,
  bottomY: number,
): THREE.BufferGeometry {
  const n = road.samples.length;
  const segCount = road.closed ? n : n - 1;
  const positions = new Float32Array((segCount + 1) * 2 * 3);
  const blocked = new Uint8Array(segCount + 1);
  const indices: number[] = [];

  for (let i = 0; i <= segCount; i++) {
    const s = road.samples[i % n];
    const x = s.x + s.rx * lateralOffset;
    const z = s.z + s.rz * lateralOffset;
    const pIdx = i * 6;
    positions[pIdx + 0] = x;
    positions[pIdx + 1] = s.y + topY;
    positions[pIdx + 2] = z;
    positions[pIdx + 3] = x;
    positions[pIdx + 4] = s.y + bottomY;
    positions[pIdx + 5] = z;

    // Cut out guardrail wherever another road intersects or passes tightly adjacent
    for (const other of allRoads) {
      if (other.id === road.id) continue;
      const maxD = other.halfWidth + 4.8;
      const maxDSq = maxD * maxD;
      for (let j = 0; j < other.samples.length; j += 2) {
        const os = other.samples[j];
        const dx = x - os.x;
        const dz = z - os.z;
        if (dx * dx + dz * dz < maxDSq && Math.abs(s.y - os.y) < 3.6) {
          blocked[i] = 1;
          break;
        }
      }
      if (blocked[i]) break;
    }

    if (i < segCount && !blocked[i] && (i === 0 || !blocked[i - 1])) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildWallRibbon(
  road: RoadDefinition,
  lateralOffset: number,
  topY: number,
  bottomY: number,
): THREE.BufferGeometry {
  const n = road.samples.length;
  const segCount = road.closed ? n : n - 1;
  const positions = new Float32Array((segCount + 1) * 2 * 3);
  const indices: number[] = [];
  for (let i = 0; i <= segCount; i++) {
    const s = road.samples[i % n];
    const x = s.x + s.rx * lateralOffset;
    const z = s.z + s.rz * lateralOffset;
    const pIdx = i * 6;
    positions[pIdx + 0] = x;
    positions[pIdx + 1] = s.y + topY;
    positions[pIdx + 2] = z;
    positions[pIdx + 3] = x;
    positions[pIdx + 4] = s.y + bottomY;
    positions[pIdx + 5] = z;
    if (i < segCount) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function mergeSimple(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const non = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of non) total += g.attributes.position.count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let off = 0;
  for (const g of non) {
    if (!g.attributes.normal) g.computeVertexNormals();
    pos.set(g.attributes.position.array as Float32Array, off * 3);
    nor.set(g.attributes.normal.array as Float32Array, off * 3);
    off += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  non.forEach((g, i) => {
    if (g !== list[i]) g.dispose();
  });
  return merged;
}
