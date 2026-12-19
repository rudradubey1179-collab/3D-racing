import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  CoastalTrack,
  TRACK_BARRIER_HALF_WIDTH,
  TRACK_CURB_WIDTH,
  TRACK_HALF_WIDTH,
  TRACK_ROAD_WIDTH,
  TRACK_SAMPLES,
} from '../game/trackMath';
import type { ProceduralTextureSet } from './proceduralTextures';

export interface BuiltWorld {
  group: THREE.Group;
  sunDirection: THREE.Vector3;
  oceanMaterial: THREE.MeshStandardMaterial;
  oceanUniforms: { uTime: { value: number } };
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

export function buildCoastalWorld(
  track: CoastalTrack,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): BuiltWorld {
  const group = new THREE.Group();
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

  // 1. Golden-Hour Sky Dome (positioned low toward -Z / -X so start straight faces glorious sunset!)
  const sky = new Sky();
  sky.scale.setScalar(2600);
  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 8.5;
  skyUniforms['rayleigh'].value = 3.2;
  skyUniforms['mieCoefficient'].value = 0.012;
  skyUniforms['mieDirectionalG'].value = 0.88;

  const phi = THREE.MathUtils.degToRad(83.2); // rich low 6.8 deg golden sunset over the ocean
  const theta = THREE.MathUtils.degToRad(202); // ahead-left down the coastal straight
  const sunDirection = new THREE.Vector3().setFromSphericalCoords(1, phi, theta).normalize();
  skyUniforms['sunPosition'].value.copy(sunDirection);
  group.add(sky);

  // Subtle glowing sun disc mesh sitting on the horizon aligned with sunDirection
  const sunDiscGeo = trackGeo(new THREE.CircleGeometry(62, 32));
  const sunDiscMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xffd28a,
      fog: false,
      depthWrite: false,
    }),
  );
  const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
  sunDisc.position.copy(sunDirection).multiplyScalar(1150);
  sunDisc.lookAt(0, 0, 0);
  group.add(sunDisc);

  // 2. Animated Coastal Ocean (Deep Pacific indigo-teal catching golden sun glints)
  const oceanUniforms = { uTime: { value: 0 } };
  const oceanGeo = trackGeo(new THREE.PlaneGeometry(2400, 2400, isSoftwareGl ? 32 : 72, isSoftwareGl ? 32 : 72));
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x113d57,
      roughness: 0.16,
      metalness: 0.65,
      envMapIntensity: 1.4,
    }),
  );
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float w1 = sin(position.x * 0.045 + uTime * 1.1) * 0.35;
         float w2 = cos(position.z * 0.038 - uTime * 0.85) * 0.32;
         transformed.y += w1 + w2;`,
      );
  };

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.6;
  oceanMesh.receiveShadow = true;
  group.add(oceanMesh);

  // 3. Sculpted Coastal Canyon Terrain with Vertex Color Strata (sand -> terracotta rock -> golden sage grass)
  const terrainSize = 980;
  const terrainSegs = isSoftwareGl ? 96 : 128;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs));
  terrainGeo.rotateX(-Math.PI / 2);

  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const tColors = new Float32Array(tPos.count * 3);
  const cSand = new THREE.Color(0xc49f73);
  const cRock = new THREE.Color(0x9e6f4f);
  const cDeepRock = new THREE.Color(0x74513d);
  const cScrub = new THREE.Color(0x6e7346);
  const cTemp = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i) - 80; // center terrain over the track bbox
    const z = tPos.getZ(i) + 10;
    const h = track.sampleTerrainHeight(x, z);
    tPos.setXYZ(i, x, h, z);

    if (h < 1.8) {
      cTemp.copy(cSand);
    } else if (h < 11) {
      cTemp.lerpColors(cSand, cRock, (h - 1.8) / 9.2);
    } else if (h < 28) {
      cTemp.lerpColors(cRock, cScrub, (h - 11) / 17);
    } else {
      cTemp.lerpColors(cDeepRock, cRock, Math.min(1, (h - 28) / 22));
    }
    // Subtle slope/patch tint
    const variation = (Math.sin(x * 0.05) * Math.cos(z * 0.05)) * 0.06;
    tColors[i * 3 + 0] = THREE.MathUtils.clamp(cTemp.r + variation, 0, 1);
    tColors[i * 3 + 1] = THREE.MathUtils.clamp(cTemp.g + variation * 0.8, 0, 1);
    tColors[i * 3 + 2] = THREE.MathUtils.clamp(cTemp.b + variation * 0.6, 0, 1);
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
  terrainGeo.computeVertexNormals();

  // Tile rock map across terrain
  const tRockMap = textures.rockMap.clone();
  tRockMap.needsUpdate = true;
  tRockMap.repeat.set(28, 28);
  const tRockBump = textures.rockBump.clone();
  tRockBump.needsUpdate = true;
  tRockBump.repeat.set(28, 28);

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: tRockMap,
      bumpMap: tRockBump,
      bumpScale: 0.45,
      roughness: 0.94,
      metalness: 0.02,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 4. Asphalt Highway Ribbon Geometry
  const roadGeo = buildRibbonGeometry(track, -TRACK_HALF_WIDTH, TRACK_HALF_WIDTH, 0.06, 0.075);
  trackGeo(roadGeo);
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBump,
      bumpScale: 0.07,
      roughnessMap: textures.asphaltRoughness,
      roughness: 0.92,
      metalness: 0.08,
    }),
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Road concrete foundation skirt underneath edges so banking never reveals gaps
  const skirtMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x6f685f,
      roughness: 0.9,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );
  for (const side of [-1, 1]) {
    const skirtGeo = buildSideWallGeometry(
      track,
      side * (TRACK_HALF_WIDTH + TRACK_CURB_WIDTH),
      0.06,
      -5.5,
    );
    trackGeo(skirtGeo);
    const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
    skirtMesh.receiveShadow = true;
    group.add(skirtMesh);
  }

  // 5. Red & White Racing Rumble Curbs (Left & Right)
  const curbMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.curbMap,
      bumpMap: textures.curbBump,
      bumpScale: 0.08,
      roughness: 0.85,
      metalness: 0.04,
      side: THREE.DoubleSide,
    }),
  );
  const leftCurbGeo = buildRibbonGeometry(
    track,
    -(TRACK_HALF_WIDTH + TRACK_CURB_WIDTH),
    -TRACK_HALF_WIDTH,
    0.07,
    0.22,
  );
  const rightCurbGeo = buildRibbonGeometry(
    track,
    TRACK_HALF_WIDTH,
    TRACK_HALF_WIDTH + TRACK_CURB_WIDTH,
    0.07,
    0.22,
  );
  trackGeo(leftCurbGeo);
  trackGeo(rightCurbGeo);
  const lCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  lCurb.receiveShadow = true;
  rCurb.receiveShadow = true;
  group.add(lCurb, rCurb);

  // 6. Galvanized Steel Highway Guardrails + Instanced Support Posts
  const railMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xbec2c8,
      roughness: 0.36,
      metalness: 0.78,
      side: THREE.DoubleSide,
    }),
  );
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x52565c,
      roughness: 0.55,
      metalness: 0.72,
    }),
  );

  for (const side of [-1, 1]) {
    const railGeo = buildSideWallGeometry(track, side * TRACK_BARRIER_HALF_WIDTH, 0.92, 0.48);
    trackGeo(railGeo);
    const railMesh = new THREE.Mesh(railGeo, railMat);
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    group.add(railMesh);
  }

  // Instanced guardrail posts
  const postCount = Math.floor(TRACK_SAMPLES / 2) * 2;
  const postGeo = trackGeo(new THREE.BoxGeometry(0.14, 1.05, 0.14));
  const postInst = new THREE.InstancedMesh(postGeo, postMat, postCount);
  postInst.castShadow = true;
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += 2) {
    const s = track.samples[i];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const ox = s.right.x * side * (TRACK_BARRIER_HALF_WIDTH + 0.12);
      const oy = s.right.y * side * (TRACK_BARRIER_HALF_WIDTH + 0.12);
      const oz = s.right.z * side * (TRACK_BARRIER_HALF_WIDTH + 0.12);
      dummy.position.set(s.pos.x + ox, s.pos.y + oy + 0.45, s.pos.z + oz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postInst.computeBoundingSphere();
  group.add(postInst);

  // 7. Start / Finish Line Decal, Painted Grid Boxes & Overhead SOLARIS GT Gantry
  const startSample = track.samples[0];
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const lineGeo = trackGeo(new THREE.PlaneGeometry(TRACK_ROAD_WIDTH, 3.6));
  lineGeo.rotateX(-Math.PI / 2);
  const lineMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.startLineMap,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const lineMesh = new THREE.Mesh(lineGeo, lineMat);
  lineMesh.position.set(startSample.pos.x, startSample.pos.y + 0.08, startSample.pos.z);
  lineMesh.rotation.y = startYaw;
  lineMesh.receiveShadow = true;
  group.add(lineMesh);

  // Painted starting grid brackets
  const bracketMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf4f1e8,
      transparent: true,
      opacity: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const barFGeo = trackGeo(new THREE.PlaneGeometry(2.6, 0.2));
  barFGeo.rotateX(-Math.PI / 2);
  const barSGeo = trackGeo(new THREE.PlaneGeometry(0.18, 2.2));
  barSGeo.rotateX(-Math.PI / 2);
  for (const slot of track.gridSlots) {
    const slotG = new THREE.Group();
    slotG.position.set(slot.x, slot.y + 0.08, slot.z);
    slotG.rotation.y = slot.yaw;
    const bf = new THREE.Mesh(barFGeo, bracketMat);
    bf.position.z = 2.6;
    const bl = new THREE.Mesh(barSGeo, bracketMat);
    bl.position.set(-1.22, 0, 1.55);
    const br = new THREE.Mesh(barSGeo, bracketMat);
    br.position.set(1.22, 0, 1.55);
    slotG.add(bf, bl, br);
    group.add(slotG);
  }

  // Overhead Gantry Archway
  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.pos);
  gantryGroup.rotation.y = startYaw;

  const towerMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x20232a,
      roughness: 0.42,
      metalness: 0.75,
    }),
  );
  const towerGeo = trackGeo(new THREE.BoxGeometry(0.85, 8.6, 0.85));
  const baseGeo = trackGeo(new THREE.BoxGeometry(1.5, 1.2, 1.5));
  const spanX = TRACK_BARRIER_HALF_WIDTH + 0.8;
  for (const side of [-1, 1]) {
    const t = new THREE.Mesh(towerGeo, towerMat);
    t.position.set(side * spanX, 4.3, 0);
    t.castShadow = true;
    gantryGroup.add(t);

    const base = new THREE.Mesh(baseGeo, skirtMat);
    base.position.set(side * spanX, 0.6, 0);
    gantryGroup.add(base);
  }
  const crossBeamGeo = trackGeo(new THREE.BoxGeometry(spanX * 2 + 1.0, 0.6, 0.9));
  const crossBeam = new THREE.Mesh(crossBeamGeo, towerMat);
  crossBeam.position.set(0, 8.3, 0);
  crossBeam.castShadow = true;
  gantryGroup.add(crossBeam);

  // Illuminated gantry banner (visible from both directions!)
  const bannerGeo = trackGeo(new THREE.BoxGeometry(spanX * 1.92, 2.5, 0.35));
  const bannerMatFront = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.gantryBannerMap,
      roughness: 0.35,
      metalness: 0.2,
      emissive: 0xffffff,
      emissiveMap: textures.gantryBannerMap,
      emissiveIntensity: 0.35,
    }),
  );
  const banner = new THREE.Mesh(bannerGeo, [
    towerMat, towerMat, towerMat, towerMat, bannerMatFront, bannerMatFront,
  ]);
  banner.position.set(0, 7.1, 0);
  banner.castShadow = true;
  gantryGroup.add(banner);

  // Subtle amber gantry edge beacons
  const beaconGeo = trackGeo(new THREE.BoxGeometry(0.9, 0.25, 0.45));
  const beaconMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xff9f0a,
      emissive: 0xff9f0a,
      emissiveIntensity: 2.0,
    }),
  );
  for (const bx of [-4.5, 0, 4.5]) {
    const b = new THREE.Mesh(beaconGeo, beaconMat);
    b.position.set(bx, 5.75, 0);
    gantryGroup.add(b);
  }
  group.add(gantryGroup);

  // 8. Corner Chevron Sightline Signs (outer side of sharp corners)
  const chevronPositions: { x: number; y: number; z: number; yaw: number }[] = [];
  for (let i = 0; i < TRACK_SAMPLES; i += 7) {
    const s = track.samples[i];
    if (Math.abs(s.curvature) > 0.0085) {
      // Place sign on OUTSIDE of the curve facing oncoming drivers
      const outerSide = s.curvature > 0 ? -1 : 1;
      const ox = s.right.x * outerSide * (TRACK_BARRIER_HALF_WIDTH + 0.9);
      const oy = s.right.y * outerSide * (TRACK_BARRIER_HALF_WIDTH + 0.9);
      const oz = s.right.z * outerSide * (TRACK_BARRIER_HALF_WIDTH + 0.9);
      const faceYaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      chevronPositions.push({
        x: s.pos.x + ox,
        y: s.pos.y + oy,
        z: s.pos.z + oz,
        yaw: faceYaw,
      });
    }
  }
  if (chevronPositions.length > 0) {
    const chevBoardGeo = trackGeo(new THREE.BoxGeometry(1.15, 1.15, 0.1));
    const chevBoardMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.chevronMap,
        roughness: 0.45,
        metalness: 0.1,
      }),
    );
    const chevInst = new THREE.InstancedMesh(chevBoardGeo, chevBoardMat, chevronPositions.length);
    const chevPostGeo = trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6));
    const chevPostInst = new THREE.InstancedMesh(chevPostGeo, postMat, chevronPositions.length);

    chevronPositions.forEach((cp, idx) => {
      dummy.position.set(cp.x, cp.y + 1.65, cp.z);
      dummy.rotation.set(0, cp.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      chevInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(cp.x, cp.y + 0.9, cp.z);
      dummy.updateMatrix();
      chevPostInst.setMatrixAt(idx, dummy.matrix);
    });
    chevInst.computeBoundingSphere();
    chevPostInst.computeBoundingSphere();
    group.add(chevInst, chevPostInst);
  }

  // 9. Highway Street Lamps along the track edge
  const lampCount = Math.floor(TRACK_SAMPLES / 16);
  const lampPoleGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.14, 7.6, 8));
  const lampArmGeo = trackGeo(new THREE.BoxGeometry(1.8, 0.12, 0.14));
  const lampHeadGeo = trackGeo(new THREE.BoxGeometry(0.65, 0.12, 0.34));
  const lampHeadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff0d0,
      emissive: 0xffb347,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );

  const poleInst = new THREE.InstancedMesh(lampPoleGeo, towerMat, lampCount);
  const armInst = new THREE.InstancedMesh(lampArmGeo, towerMat, lampCount);
  const headInst = new THREE.InstancedMesh(lampHeadGeo, lampHeadMat, lampCount);
  poleInst.castShadow = true;

  for (let l = 0; l < lampCount; l++) {
    const s = track.samples[(l * 16 + 8) % TRACK_SAMPLES];
    const side = 1; // inland side for clean ocean sunset view
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    const bx = s.pos.x + s.right.x * side * (TRACK_BARRIER_HALF_WIDTH + 1.1);
    const by = s.pos.y + s.right.y * side * (TRACK_BARRIER_HALF_WIDTH + 1.1);
    const bz = s.pos.z + s.right.z * side * (TRACK_BARRIER_HALF_WIDTH + 1.1);

    dummy.position.set(bx, by + 3.8, bz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(l, dummy.matrix);

    dummy.position.set(
      bx - s.right.x * side * 0.85,
      by + 7.55,
      bz - s.right.z * side * 0.85,
    );
    dummy.updateMatrix();
    armInst.setMatrixAt(l, dummy.matrix);

    dummy.position.set(
      bx - s.right.x * side * 1.55,
      by + 7.42,
      bz - s.right.z * side * 1.55,
    );
    dummy.updateMatrix();
    headInst.setMatrixAt(l, dummy.matrix);
  }
  poleInst.computeBoundingSphere();
  armInst.computeBoundingSphere();
  headInst.computeBoundingSphere();
  group.add(poleInst, armInst, headInst);

  // 10. Instanced Coastal Palm Trees & Canyon Pines (placed strictly off-track!)
  const rand = mulberry32(42077);
  const palmSpots: { x: number; y: number; z: number; scale: number; yaw: number; tint: number }[] = [];
  const pineSpots: { x: number; y: number; z: number; scale: number; yaw: number; tint: number }[] = [];
  const rockSpots: { x: number; y: number; z: number; sx: number; sy: number; sz: number; yaw: number; tint: number }[] = [];

  for (let i = 0; i < 420; i++) {
    const s = track.samples[Math.floor(rand() * TRACK_SAMPLES)];
    const side = rand() > 0.42 ? 1 : -1;
    const dist = TRACK_BARRIER_HALF_WIDTH + 4.5 + rand() * 58;
    const x = s.pos.x + s.right.x * side * dist;
    const z = s.pos.z + s.right.z * side * dist;
    const check = track.projectPoint(x, z);
    // Guarantee clean buffer from ALL track segments
    if (Math.abs(check.lateralOffset) < TRACK_BARRIER_HALF_WIDTH + 3.8 && Math.sqrt(check.distanceSq) < 28) {
      continue;
    }
    const y = track.sampleTerrainHeight(x, z, check);
    if (y < 0.8) continue; // never put trees underwater

    const rType = rand();
    if (rType < 0.36 && y < 18) {
      palmSpots.push({ x, y, z, scale: 0.82 + rand() * 0.45, yaw: rand() * Math.PI * 2, tint: 0.85 + rand() * 0.25 });
    } else if (rType < 0.68) {
      pineSpots.push({ x, y, z, scale: 0.85 + rand() * 0.55, yaw: rand() * Math.PI * 2, tint: 0.8 + rand() * 0.3 });
    } else {
      rockSpots.push({
        x,
        y: y - 0.6,
        z,
        sx: 1.8 + rand() * 4.5,
        sy: 1.2 + rand() * 3.8,
        sz: 1.8 + rand() * 4.5,
        yaw: rand() * Math.PI * 2,
        tint: 0.82 + rand() * 0.26,
      });
    }
  }

  // Build Palms (curved trunk + radiating frond crown)
  if (palmSpots.length > 0) {
    const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 8.8, 7));
    trunkGeo.translate(0, 4.4, 0);
    // Subtle natural coastal lean (clamp normalized height >= 0 to prevent Math.pow NaN!)
    const tp = trunkGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < tp.count; v++) {
      const py = Math.max(0, tp.getY(v));
      const tNorm = py / 8.8;
      tp.setX(v, tp.getX(v) + Math.pow(tNorm, 1.8) * 1.1);
    }
    trunkGeo.computeVertexNormals();

    const trunkMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7b5c43, roughness: 0.94, metalness: 0.02 }),
    );
    const frondMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.02, side: THREE.DoubleSide }),
    );
    const palmTrunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmSpots.length);
    palmTrunkInst.castShadow = true;

    // 7 fronds per palm merged into one crown geometry
    const frondGeos: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 7; f++) {
      const angle = (f / 7) * Math.PI * 2;
      const g = new THREE.ConeGeometry(0.68, 4.2, 4);
      g.scale(1, 1, 0.16);
      g.rotateX(Math.PI * 0.42);
      g.translate(0, 0, 2.0);
      g.rotateY(angle);
      frondGeos.push(g);
    }
    const crownGeo = mergeSimpleGeometries(frondGeos);
    frondGeos.forEach((g) => g.dispose());
    trackGeo(crownGeo);
    const palmCrownInst = new THREE.InstancedMesh(crownGeo, frondMat, palmSpots.length);
    palmCrownInst.castShadow = true;

    const col = new THREE.Color();
    palmSpots.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(idx, dummy.matrix);

      // Crown sits at top of leaning trunk
      const lx = Math.cos(-p.yaw) * 1.1 * p.scale;
      const lz = Math.sin(-p.yaw) * 1.1 * p.scale;
      dummy.position.set(p.x + lx, p.y - 0.15 + 8.6 * p.scale, p.z + lz);
      dummy.updateMatrix();
      palmCrownInst.setMatrixAt(idx, dummy.matrix);

      col.setRGB(0.28 * p.tint, 0.42 * p.tint, 0.18 * p.tint);
      palmCrownInst.setColorAt(idx, col);
    });
    palmTrunkInst.computeBoundingSphere();
    palmCrownInst.computeBoundingSphere();
    if (palmCrownInst.instanceColor) palmCrownInst.instanceColor.needsUpdate = true;
    group.add(palmTrunkInst, palmCrownInst);
  }

  // Build Coastal Pines / Cypress (tiered cones + trunk)
  if (pineSpots.length > 0) {
    const pTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.2, 0.36, 3.2, 6));
    pTrunkGeo.translate(0, 1.6, 0);
    const pTrunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x5c4230, roughness: 0.95 }));
    const pCrownGeos = [
      new THREE.ConeGeometry(2.3, 4.4, 7).translate(0, 4.0, 0),
      new THREE.ConeGeometry(1.75, 4.0, 7).translate(0, 6.2, 0),
      new THREE.ConeGeometry(1.15, 3.4, 7).translate(0, 8.2, 0),
    ];
    const pCrownGeo = mergeSimpleGeometries(pCrownGeos);
    pCrownGeos.forEach((g) => g.dispose());
    trackGeo(pCrownGeo);
    const pCrownMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }));

    const pTrunkInst = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, pineSpots.length);
    const pCrownInst = new THREE.InstancedMesh(pCrownGeo, pCrownMat, pineSpots.length);
    pTrunkInst.castShadow = true;
    pCrownInst.castShadow = true;

    const col = new THREE.Color();
    pineSpots.forEach((p, idx) => {
      dummy.position.set(p.x, p.y - 0.15, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(p.scale);
      dummy.updateMatrix();
      pTrunkInst.setMatrixAt(idx, dummy.matrix);
      pCrownInst.setMatrixAt(idx, dummy.matrix);
      col.setRGB(0.18 * p.tint, 0.31 * p.tint, 0.17 * p.tint);
      pCrownInst.setColorAt(idx, col);
    });
    pTrunkInst.computeBoundingSphere();
    pCrownInst.computeBoundingSphere();
    if (pCrownInst.instanceColor) pCrownInst.instanceColor.needsUpdate = true;
    group.add(pTrunkInst, pCrownInst);
  }

  // Build Canyon Boulders
  if (rockSpots.length > 0) {
    const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.0, 1));
    const rp = rockGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < rp.count; v++) {
      const vx = rp.getX(v), vy = rp.getY(v), vz = rp.getZ(v);
      const n = 0.86 + Math.abs(Math.sin(vx * 3.1 + vy * 2.4 + vz * 1.9)) * 0.28;
      rp.setXYZ(v, vx * n, vy * n, vz * n);
    }
    rockGeo.computeVertexNormals();
    const bMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.rockMap,
        bumpMap: textures.rockBump,
        bumpScale: 0.35,
        roughness: 0.94,
        flatShading: true,
      }),
    );
    const rockInst = new THREE.InstancedMesh(rockGeo, bMat, rockSpots.length);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;
    const col = new THREE.Color();
    rockSpots.forEach((r, idx) => {
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0.12 * idx, r.yaw, 0.08 * idx);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      rockInst.setMatrixAt(idx, dummy.matrix);
      col.setRGB(0.88 * r.tint, 0.72 * r.tint, 0.56 * r.tint);
      rockInst.setColorAt(idx, col);
    });
    rockInst.computeBoundingSphere();
    if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
    group.add(rockInst);
  }

  return {
    group,
    sunDirection,
    oceanMaterial: oceanMat,
    oceanUniforms,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      tRockMap.dispose();
      tRockBump.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
    },
  };
}

function buildRibbonGeometry(
  track: CoastalTrack,
  offsetLeft: number,
  offsetRight: number,
  yLift: number,
  vScale: number,
): THREE.BufferGeometry {
  const n = TRACK_SAMPLES;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const vCoord = (i / n) * track.totalLength * vScale;

    const lx = s.pos.x + s.right.x * offsetLeft + s.up.x * yLift;
    const ly = s.pos.y + s.right.y * offsetLeft + s.up.y * yLift;
    const lz = s.pos.z + s.right.z * offsetLeft + s.up.z * yLift;

    const rx = s.pos.x + s.right.x * offsetRight + s.up.x * yLift;
    const ry = s.pos.y + s.right.y * offsetRight + s.up.y * yLift;
    const rz = s.pos.z + s.right.z * offsetRight + s.up.z * yLift;

    const pIdx = i * 2 * 3;
    positions[pIdx + 0] = lx;
    positions[pIdx + 1] = ly;
    positions[pIdx + 2] = lz;
    positions[pIdx + 3] = rx;
    positions[pIdx + 4] = ry;
    positions[pIdx + 5] = rz;

    const uIdx = i * 2 * 2;
    uvs[uIdx + 0] = 0;
    uvs[uIdx + 1] = vCoord;
    uvs[uIdx + 2] = 1;
    uvs[uIdx + 3] = vCoord;

    if (i < n) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      // Winding facing +Y up: (b-a) x (c-a) = right x tangent = (1,0,0) x (0,0,-1) = (0,+1,0)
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

function buildSideWallGeometry(
  track: CoastalTrack,
  lateralOffset: number,
  topY: number,
  bottomY: number,
): THREE.BufferGeometry {
  const n = TRACK_SAMPLES;
  const positions = new Float32Array((n + 1) * 2 * 3);
  const uvs = new Float32Array((n + 1) * 2 * 2);
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const baseX = s.pos.x + s.right.x * lateralOffset;
    const baseY = s.pos.y + s.right.y * lateralOffset;
    const baseZ = s.pos.z + s.right.z * lateralOffset;

    const pIdx = i * 2 * 3;
    positions[pIdx + 0] = baseX;
    positions[pIdx + 1] = baseY + topY;
    positions[pIdx + 2] = baseZ;
    positions[pIdx + 3] = baseX;
    positions[pIdx + 4] = baseY + bottomY;
    positions[pIdx + 5] = baseZ;

    const uIdx = i * 2 * 2;
    uvs[uIdx + 0] = i * 0.25;
    uvs[uIdx + 1] = 1;
    uvs[uIdx + 2] = i * 0.25;
    uvs[uIdx + 3] = 0;

    if (i < n) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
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

function mergeSimpleGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIndexed = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIndexed) {
    totalVerts += g.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIndexed) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const p = g.attributes.position.array as Float32Array;
    const n = g.attributes.normal.array as Float32Array;
    positions.set(p, offset * 3);
    normals.set(n, offset * 3);
    offset += g.attributes.position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  nonIndexed.forEach((g, i) => {
    if (g !== list[i]) g.dispose();
  });
  return merged;
}
