import * as THREE from 'three';
import type { LoadedWorldAssets } from '../engine/assetLoader';
import { createWetRoadSystem, type WetRoadReflectorSystem } from '../engine/wetRoadReflector';
import type { OpenWorldMap, RoadDefinition } from './openWorldMap';

export interface CityColliderBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

export interface BuiltGlbWorld {
  group: THREE.Group;
  oceanMat: THREE.MeshPhysicalMaterial;
  oceanUniforms: { uTime: { value: number } };
  wetRoad: WetRoadReflectorSystem;
  terrainCollider: { vertices: Float32Array; indices: Uint32Array };
  cityColliders: CityColliderBox[];
  eventRings: { id: string; mesh: THREE.Mesh }[];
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

/**
 * Builds the open world using external GLB/GLTF models, Poly Haven PBR maps,
 * and wet-road planar reflections — NO primitive Box/Cylinder/Cone cars, trees,
 * or buildings. Extracts separate trimesh & cuboid geometry for Rapier3D colliders.
 */
export function buildGlbOpenWorld(
  map: OpenWorldMap,
  assets: LoadedWorldAssets,
  isSoftwareGl: boolean,
): BuiltGlbWorld {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const tg = <T extends THREE.BufferGeometry>(g: T): T => (geos.push(g), g);
  const tm = <T extends THREE.Material>(m: T): T => (mats.push(m), m);

  // 1. Animated Coastal Ocean (PBR physical water with gentle wave displacement)
  const oceanUniforms = { uTime: { value: 0 } };
  const oceanGeo = tg(
    new THREE.PlaneGeometry(2400, 2400, isSoftwareGl ? 32 : 72, isSoftwareGl ? 32 : 72),
  );
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = tm(
    new THREE.MeshPhysicalMaterial({
      color: 0x164a64,
      roughness: 0.14,
      metalness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25,
    }),
  );
  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         transformed.y += sin(position.x * 0.035 + uTime * 1.1) * 0.30 + cos(position.z * 0.032 - uTime * 0.9) * 0.28;`,
      );
  };
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -0.8;
  ocean.receiveShadow = true;
  group.add(ocean);

  // 2. Sculpted Coastal Terrain with real Poly Haven PBR maps (diffuse + normal + roughness)
  const terrainSize = 1120;
  const segs = isSoftwareGl ? 76 : 104;
  const terrainGeo = tg(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);
  const tPos = terrainGeo.attributes.position as THREE.BufferAttribute;
  const tCols = new Float32Array(tPos.count * 3);

  const cSand = new THREE.Color(0xcabaa0);
  const cGrass = new THREE.Color(0x6e8056);
  const cRock = new THREE.Color(0x9a8976);
  const cTemp = new THREE.Color();

  for (let i = 0; i < tPos.count; i++) {
    const x = tPos.getX(i);
    const z = tPos.getZ(i);
    const q = map.queryNearestRoad(x, z);
    const h = map.sampleTerrainHeight(x, z, q);
    tPos.setXYZ(i, x, h, z);

    if (h < 1.5) cTemp.copy(cSand);
    else if (h > 11.5) cTemp.lerpColors(cGrass, cRock, Math.min(1, (h - 11.5) / 14));
    else cTemp.copy(cGrass);

    tCols[i * 3 + 0] = cTemp.r;
    tCols[i * 3 + 1] = cTemp.g;
    tCols[i * 3 + 2] = cTemp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(tCols, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: assets.textures.groundDiff,
      normalMap: assets.textures.groundNor,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: assets.textures.groundRough,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.55,
    }),
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Extract raw trimesh buffers for Rapier3D static terrain collider
  const rawIdx = terrainGeo.getIndex();
  const terrainCollider = {
    vertices: new Float32Array(tPos.array as Float32Array),
    indices: rawIdx ? new Uint32Array(rawIdx.array) : new Uint32Array(0),
  };

  // 3. Wet-Road MeshReflectorMaterial System (Poly Haven asphalt PBR + planar reflection!)
  const wetRoad = createWetRoadSystem(assets.textures, isSoftwareGl, 3.68);
  group.add(wetRoad.group);

  const laneMat = tm(
    new THREE.MeshBasicMaterial({
      map: assets.textures.laneOverlayMap,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const dirtMat = tm(
    new THREE.MeshStandardMaterial({
      color: 0x9b7958,
      map: assets.textures.groundDiff,
      normalMap: assets.textures.groundNor,
      roughnessMap: assets.textures.groundRough,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.4,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  for (const road of map.roads) {
    const yLift = road.id === 'highway' ? 0.08 : road.id === 'downtown' ? 0.06 : road.id === 'canyon' ? 0.05 : 0.03;
    const roadGeo = buildRoadRibbon(road, -road.halfWidth, road.halfWidth, yLift, road.surface === 'dirt' ? 0.08 : 0.06);
    tg(roadGeo);
    const mesh = new THREE.Mesh(roadGeo, road.surface === 'dirt' ? dirtMat : wetRoad.roadMaterial);
    mesh.receiveShadow = true;
    group.add(mesh);

    if (road.surface === 'asphalt') {
      const lGeo = buildRoadRibbon(road, -road.halfWidth, road.halfWidth, yLift + 0.025, 0.04);
      tg(lGeo);
      group.add(new THREE.Mesh(lGeo, laneMat));
    }
  }

  // 4. External Environment GLB (/models/env.glb — VirtualCity) placed cleanly inside Downtown
  const cityColliders: CityColliderBox[] = [];
  const cityCenter = { x: 4, z: 68 };
  const cityY = map.sampleTerrainHeight(cityCenter.x, cityCenter.z);
  const envInstance = assets.envCity.clone(true);
  envInstance.position.set(cityCenter.x, Math.max(3.6, cityY) - 0.1, cityCenter.z);
  envInstance.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = true;
    }
  });
  group.add(envInstance);

  // Extract a handful of clean separate Rapier cuboid colliders for the central downtown block
  // (keeping avenues clear around the road loop!)
  envInstance.updateMatrixWorld(true);
  const cityBox = new THREE.Box3().setFromObject(envInstance);
  if (!cityBox.isEmpty()) {
    const center = cityBox.getCenter(new THREE.Vector3());
    const size = cityBox.getSize(new THREE.Vector3());
    // Central architectural core collider inset from the surrounding driving avenues
    cityColliders.push({
      x: center.x,
      y: center.y,
      z: center.z,
      hx: Math.max(8, size.x * 0.22),
      hy: Math.max(8, size.y * 0.45),
      hz: Math.max(8, size.z * 0.22),
    });
  }

  // 5. Real Poly Haven Photogrammetry Boulders, Moss Rock Sets & Wild Grass Tufts
  const rand = mulberry32(20264);
  const boulderCount = isSoftwareGl ? 22 : 44;
  const rockSetCount = isSoftwareGl ? 20 : 38;
  const grassCount = isSoftwareGl ? 36 : 80;

  // Scatter boulders along coastal bluffs & canyon switchbacks
  let placed = 0;
  for (let i = 0; i < 320 && placed < boulderCount; i++) {
    const x = (rand() - 0.5) * 760;
    const z = (rand() - 0.5) * 620 - 40;
    const q = map.queryNearestRoad(x, z);
    if (q.distFromCenter < q.sample.halfWidth + 7.5) continue;
    if (x > -95 && x < 105 && z > -25 && z < 165) continue;
    const y = map.sampleTerrainHeight(x, z, q);
    if (y < 0.6) continue;

    const b = assets.boulderTemplate.clone(true);
    const s = 0.8 + rand() * 1.9;
    b.scale.setScalar(s);
    b.position.set(x, y - 0.45 * s, z);
    b.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    b.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = !isSoftwareGl;
        m.receiveShadow = true;
      }
    });
    group.add(b);
    // Attach separate Rapier collider for prominent roadside boulders
    if (q.distFromCenter < q.sample.halfWidth + 24) {
      cityColliders.push({
        x,
        y: y + 0.8 * s,
        z,
        hx: 1.45 * s,
        hy: 1.25 * s,
        hz: 1.45 * s,
      });
    }
    placed += 1;
  }

  placed = 0;
  for (let i = 0; i < 280 && placed < rockSetCount; i++) {
    const x = (rand() - 0.5) * 740;
    const z = (rand() - 0.5) * 600 - 30;
    const q = map.queryNearestRoad(x, z);
    if (q.distFromCenter < q.sample.halfWidth + 6.5) continue;
    if (x > -95 && x < 105 && z > -25 && z < 165) continue;
    const y = map.sampleTerrainHeight(x, z, q);
    if (y < 1.2) continue;

    const rs = assets.rockSetTemplate.clone(true);
    const s = 0.9 + rand() * 1.6;
    rs.scale.setScalar(s);
    rs.position.set(x, y - 0.25, z);
    rs.rotation.y = rand() * Math.PI * 2;
    rs.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) (obj as THREE.Mesh).receiveShadow = true;
    });
    group.add(rs);
    placed += 1;
  }

  placed = 0;
  for (let i = 0; i < 400 && placed < grassCount; i++) {
    const x = (rand() - 0.5) * 680;
    const z = (rand() - 0.5) * 560 - 20;
    const q = map.queryNearestRoad(x, z);
    if (q.distFromCenter < q.sample.halfWidth + 3.0 || q.distFromCenter > q.sample.halfWidth + 28) continue;
    if (x > -90 && x < 100 && z > -20 && z < 155) continue;
    const y = map.sampleTerrainHeight(x, z, q);
    if (y < 1.4) continue;

    const gr = assets.grassTemplate.clone(true);
    const s = 0.95 + rand() * 0.9;
    gr.scale.setScalar(s);
    gr.position.set(x, y - 0.08, z);
    gr.rotation.y = rand() * Math.PI * 2;
    group.add(gr);
    placed += 1;
  }

  // 6. Clean luminous ground-ring decals marking event start gates (zero primitive box towers!)
  const eventRings: { id: string; mesh: THREE.Mesh }[] = [];
  const ringGeo = tg(new THREE.RingGeometry(4.4, 5.1, 48).rotateX(-Math.PI / 2));
  for (const ev of map.events) {
    const mat = tm(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(ev.color),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    );
    const ring = new THREE.Mesh(ringGeo, mat);
    ring.position.set(ev.x, ev.y + 0.14, ev.z);
    group.add(ring);
    eventRings.push({ id: ev.id, mesh: ring });
  }

  // Subtle ground-ring speed trap lines
  const trapGeo = tg(new THREE.PlaneGeometry(16, 0.7).rotateX(-Math.PI / 2));
  const trapMat = tm(
    new THREE.MeshBasicMaterial({
      color: 0x32ade6,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
  );
  for (const st of map.speedTraps) {
    const strip = new THREE.Mesh(trapGeo, trapMat);
    strip.position.set(st.x, st.y + 0.14, st.z);
    strip.rotation.y = st.yaw;
    group.add(strip);
  }

  return {
    group,
    oceanMat,
    oceanUniforms,
    wetRoad,
    terrainCollider,
    cityColliders,
    eventRings,
    dispose: () => {
      wetRoad.dispose();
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
