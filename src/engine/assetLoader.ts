import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import type { CarSpec, PaintSwatch } from '../game/carRoster';
import type { LightingMood } from './moodLighting';

export interface LoadedPBRTextures {
  asphaltDiff: THREE.Texture;
  asphaltNor: THREE.Texture;
  asphaltRough: THREE.Texture;
  groundDiff: THREE.Texture;
  groundNor: THREE.Texture;
  groundRough: THREE.Texture;
  laneOverlayMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  smokeMap: THREE.CanvasTexture;
  dispose: () => void;
}

export interface LoadedWorldAssets {
  carTemplate: THREE.Group;
  envCity: THREE.Group;
  boulderTemplate: THREE.Group;
  rockSetTemplate: THREE.Group;
  grassTemplate: THREE.Group;
  hdris: Record<LightingMood, THREE.Texture>;
  envMaps: Record<LightingMood, THREE.Texture>;
  textures: LoadedPBRTextures;
  dispose: () => void;
}

export interface GlbCarRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpinners: THREE.Object3D[];
  steeringWheel: THREE.Object3D | null;
  paintMat: THREE.MeshPhysicalMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.Group;
  headlightPoolMat: THREE.MeshBasicMaterial;
  boostFlameGroup: THREE.Group;
  dispose: () => void;
}

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 22, 128, 128, 122);
  g.addColorStop(0, 'rgba(0,0,0,0.88)');
  g.addColorStop(0.58, 'rgba(0,0,0,0.44)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(228,230,235,0.82)');
  g.addColorStop(0.55, 'rgba(205,208,214,0.34)');
  g.addColorStop(1, 'rgba(180,185,192,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeLaneOverlayTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  // Crisp outer white shoulder lines
  ctx.fillStyle = 'rgba(240,240,236,0.92)';
  ctx.fillRect(18, 0, 8, 512);
  ctx.fillRect(486, 0, 8, 512);
  // Warm dashed center divider
  ctx.fillStyle = 'rgba(245,186,74,0.90)';
  ctx.fillRect(252, 24, 8, 176);
  ctx.fillRect(252, 280, 8, 176);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
  return t;
}

function makeHeadlightPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 224, 6, 128, 120, 138);
  grad.addColorStop(0, 'rgba(255, 242, 210, 0.72)');
  grad.addColorStop(0.32, 'rgba(255, 232, 188, 0.34)');
  grad.addColorStop(0.68, 'rgba(255, 224, 175, 0.08)');
  grad.addColorStop(1, 'rgba(255, 224, 175, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function loadGltf(loader: GLTFLoader, url: string): Promise<GLTF> {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

function loadRgbe(loader: RGBELoader, url: string): Promise<THREE.DataTexture> {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

function loadTex(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  maxAnisotropy: number,
  repeat = 1,
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (t) => {
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(repeat, repeat);
        t.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
        t.needsUpdate = true;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

/**
 * Loads ALL external CC0/MIT/CC-BY 3D models, Poly Haven .hdr IBLs,
 * and Poly Haven PBR maps locally from /public with zero CDN hotlinks.
 */
export async function loadAllWorldAssets(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void,
): Promise<LoadedWorldAssets> {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const dracoLoader = new DRACOLoader();
  dracoLoader.setDecoderPath('/draco/gltf/');
  dracoLoader.preload();

  const gltfLoader = new GLTFLoader();
  gltfLoader.setDRACOLoader(dracoLoader);
  const rgbeLoader = new RGBELoader();
  const texLoader = new THREE.TextureLoader();

  onProgress?.(0.08, 'Loading HDR environments');
  const [dayHdr, duskHdr, nightHdr] = await Promise.all([
    loadRgbe(rgbeLoader, '/hdri/day.hdr'),
    loadRgbe(rgbeLoader, '/hdri/dusk.hdr'),
    loadRgbe(rgbeLoader, '/hdri/night.hdr'),
  ]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  dayHdr.mapping = THREE.EquirectangularReflectionMapping;
  duskHdr.mapping = THREE.EquirectangularReflectionMapping;
  nightHdr.mapping = THREE.EquirectangularReflectionMapping;

  const envDay = pmrem.fromEquirectangular(dayHdr).texture;
  const envDusk = pmrem.fromEquirectangular(duskHdr).texture;
  const envNight = pmrem.fromEquirectangular(nightHdr).texture;
  pmrem.dispose();

  onProgress?.(0.32, 'Loading PBR maps');
  const [asphaltDiff, asphaltNor, asphaltRough, groundDiff, groundNor, groundRough] =
    await Promise.all([
      loadTex(texLoader, '/textures/asphalt_diff.jpg', true, maxAniso, 1),
      loadTex(texLoader, '/textures/asphalt_nor.jpg', false, maxAniso, 1),
      loadTex(texLoader, '/textures/asphalt_rough.jpg', false, maxAniso, 1),
      loadTex(texLoader, '/textures/ground_diff.jpg', true, maxAniso, 38),
      loadTex(texLoader, '/textures/ground_nor.jpg', false, maxAniso, 38),
      loadTex(texLoader, '/textures/ground_rough.jpg', false, maxAniso, 38),
    ]);

  onProgress?.(0.55, 'Loading 3D vehicles & city');
  const [carGltf, envGltf] = await Promise.all([
    loadGltf(gltfLoader, '/models/car.glb'),
    loadGltf(gltfLoader, '/models/env.glb'),
  ]);

  onProgress?.(0.78, 'Loading scanned foliage & boulders');
  const [boulderGltf, rockSetGltf, grassGltf] = await Promise.all([
    loadGltf(gltfLoader, '/models/boulder/boulder.gltf'),
    loadGltf(gltfLoader, '/models/rock_set/rock_set.gltf'),
    loadGltf(gltfLoader, '/models/grass/grass.gltf'),
  ]);

  dracoLoader.dispose();

  // Strip VirtualCity's baked orange skybox cube (skbox) & non-architectural helper nodes before scaling!
  stripCityJunk(envGltf.scene);
  // Normalize car.glb (Ferrari 458 Italia faces -Z in glTF -> rotate PI so it faces +Z!)
  const carTemplate = normalizeModel(carGltf.scene, 4.54, 'length', Math.PI);
  // Normalize env.glb (clean 3D skyscrapers & towers scaled for Downtown skyline)
  const envCity = normalizeModel(envGltf.scene, 148, 'maxHorizontal', 0);
  // Normalize photogrammetry rocks & grass
  const boulderTemplate = normalizeModel(boulderGltf.scene, 3.8, 'maxDim', 0);
  const rockSetTemplate = normalizeModel(rockSetGltf.scene, 4.6, 'maxHorizontal', 0);
  const grassTemplate = normalizeModel(grassGltf.scene, 1.45, 'height', 0);

  const textures: LoadedPBRTextures = {
    asphaltDiff,
    asphaltNor,
    asphaltRough,
    groundDiff,
    groundNor,
    groundRough,
    laneOverlayMap: makeLaneOverlayTexture(maxAniso),
    contactShadowMap: makeContactShadowTexture(),
    smokeMap: makeSmokeTexture(),
    dispose: () => {
      asphaltDiff.dispose();
      asphaltNor.dispose();
      asphaltRough.dispose();
      groundDiff.dispose();
      groundNor.dispose();
      groundRough.dispose();
      textures.laneOverlayMap.dispose();
      textures.contactShadowMap.dispose();
      textures.smokeMap.dispose();
    },
  };

  onProgress?.(1.0, 'Ready');

  return {
    carTemplate,
    envCity,
    boulderTemplate,
    rockSetTemplate,
    grassTemplate,
    hdris: { day: dayHdr, dusk: duskHdr, night: nightHdr },
    envMaps: { day: envDay, dusk: envDusk, night: envNight },
    textures,
    dispose: () => {
      textures.dispose();
      dayHdr.dispose();
      duskHdr.dispose();
      nightHdr.dispose();
      envDay.dispose();
      envDusk.dispose();
      envNight.dispose();
    },
  };
}

/**
 * Removes baked skybox cube (`skbox`) and camera/helper/vehicle clutter from
 * VirtualCity.glb so only crisp 3D skyscrapers, towers, and bridges remain.
 */
function stripCityJunk(root: THREE.Object3D): void {
  const dropPattern = /^(skbox|cam\d|.*_dummy|alien|_ship|heli|dum-heli|box0\d|box-cam|rectangle01|ff01|object01|vagon|car-)/i;
  const toRemove: THREE.Object3D[] = [];
  root.traverse((obj) => {
    const n = (obj.name || '').trim();
    if (n && dropPattern.test(n)) {
      toRemove.push(obj);
    }
  });
  for (const obj of toRemove) {
    obj.parent?.remove(obj);
  }
}

function normalizeModel(
  source: THREE.Group,
  targetSize: number,
  axis: 'length' | 'height' | 'maxDim' | 'maxHorizontal',
  rotateY: number,
): THREE.Group {
  const wrapper = new THREE.Group();
  const inner = source.clone(true);
  if (rotateY !== 0) inner.rotation.y = rotateY;
  wrapper.add(inner);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(wrapper);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  let currentSpan = 1;
  if (axis === 'length') currentSpan = Math.max(size.z, size.x, 0.001);
  else if (axis === 'height') currentSpan = Math.max(size.y, 0.001);
  else if (axis === 'maxHorizontal') currentSpan = Math.max(size.x, size.z, 0.001);
  else currentSpan = Math.max(size.x, size.y, size.z, 0.001);

  const s = targetSize / currentSpan;
  inner.scale.multiplyScalar(s);
  inner.position.set(-center.x * s, -box.min.y * s, -center.z * s);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Clones the loaded external /models/car.glb rig for player, AI traffic, or rivals,
 * attaching clearcoat metallic body material, steering wheel pivots, wheel spin,
 * brake/headlight glow, boost exhaust flames, and grounded contact shadow.
 */
export function instantiateGlbCar(
  assets: LoadedWorldAssets,
  spec: CarSpec,
  paint: PaintSwatch,
  isTraffic = false,
): GlbCarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const cloned = assets.carTemplate.clone(true);
  // Subtle class-based scale distinction across the 6 playable presets
  const scaleFactor = spec.lengthM / 4.54;
  const widthFactor = spec.widthM / 1.98;
  cloned.scale.set(widthFactor, 0.94 + (scaleFactor - 1) * 0.35, scaleFactor);
  bodyGroup.add(cloned);

  // Upgrade key Ferrari PBR materials with dynamic factory paint clearcoat
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paint.hex),
    metalness: isTraffic ? 0.45 : 0.72,
    roughness: isTraffic ? 0.36 : 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.25,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b121c,
    metalness: 0.1,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.68,
    envMapIntensity: 1.35,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(paint.caliper),
    roughness: 0.32,
    metalness: 0.5,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(paint.accent),
    roughness: 0.45,
    metalness: 0.38,
  });

  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x7d0a0a,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.6,
    roughness: 0.18,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff0d4,
    emissiveIntensity: 1.5,
    roughness: 0.14,
  });

  const wheelPivots: THREE.Group[] = [];
  const wheelSpinners: THREE.Object3D[] = [];
  let steeringWheel: THREE.Object3D | null = null;
  const wheelNames = new Set(['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']);
  const frontWheelNames = new Set(['wheel_fl', 'wheel_fr']);
  const foundWheels: THREE.Object3D[] = [];

  cloned.traverse((obj) => {
    const n = (obj.name || '').toLowerCase();
    if (wheelNames.has(n)) foundWheels.push(obj);
    if (n === 'steering_wheel') steeringWheel = obj;

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = !isTraffic;
      mesh.receiveShadow = true;

      if (n === 'body' || n.includes('body_color')) {
        mesh.material = paintMat;
      } else if (n === 'glass' || n.includes('glass_gray')) {
        mesh.material = glassMat;
      } else if (n === 'lights_red' || n === 'brakes' || n.includes('taillight')) {
        mesh.material = brakeLightMat;
      } else if (n === 'lights' || n === 'leds' || n.includes('projector')) {
        mesh.material = headlightMat;
      } else if (n === 'brake') {
        mesh.material = caliperMat;
      } else if (n === 'trim') {
        mesh.material = accentMat;
      }
    }
  });

  // Re-parent each front wheel under a steering pivot at its exact local center
  for (const wheelObj of foundWheels) {
    const isFront = frontWheelNames.has(wheelObj.name.toLowerCase());
    if (isFront && wheelObj.parent) {
      const parent = wheelObj.parent;
      const pivot = new THREE.Group();
      pivot.name = `${wheelObj.name}_pivot`;
      pivot.position.copy(wheelObj.position);
      pivot.quaternion.copy(wheelObj.quaternion);
      pivot.scale.copy(wheelObj.scale);
      parent.add(pivot);
      parent.remove(wheelObj);
      wheelObj.position.set(0, 0, 0);
      wheelObj.quaternion.identity();
      wheelObj.scale.set(1, 1, 1);
      pivot.add(wheelObj);
      wheelPivots.push(pivot);
    }
    wheelSpinners.push(wheelObj);
  }

  // Soft feathered ground-projected headlight pool (zero hard cone shells!)
  const beamTex = makeHeadlightPoolTexture();
  const headlightBeams = new THREE.Group();
  const poolGeo = new THREE.PlaneGeometry(7.6, 20);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const poolMesh = new THREE.Mesh(poolGeo, poolMat);
  poolMesh.position.set(0, 0.06, spec.lengthM * 0.5 + 8.8);
  headlightBeams.add(poolMesh);
  headlightBeams.visible = false;
  bodyGroup.add(headlightBeams);

  // Subtle exhaust boost flame plumes (tapered soft emissive glow planes)
  const boostFlameGroup = new THREE.Group();
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38b6ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flameGeo = new THREE.PlaneGeometry(0.16, 0.95);
  flameGeo.rotateX(Math.PI / 2);
  for (const ex of [-0.28, 0.28]) {
    const f1 = new THREE.Mesh(flameGeo, flameMat);
    f1.position.set(ex, 0.34, -spec.lengthM * 0.5 - 0.35);
    boostFlameGroup.add(f1);
  }
  boostFlameGroup.visible = false;
  bodyGroup.add(boostFlameGroup);

  // Soft grounded contact shadow plane
  const shadowGeo = new THREE.PlaneGeometry(spec.widthM + 1.0, spec.lengthM + 1.2);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: assets.textures.contactShadowMap,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.position.y = 0.03;
  root.add(shadowMesh);

  return {
    root,
    bodyGroup,
    wheelPivots,
    wheelSpinners,
    steeringWheel,
    paintMat,
    caliperMat,
    accentMat,
    brakeLightMat,
    headlightMat,
    headlightBeams,
    headlightPoolMat: poolMat,
    boostFlameGroup,
    dispose: () => {
      paintMat.dispose();
      glassMat.dispose();
      caliperMat.dispose();
      accentMat.dispose();
      brakeLightMat.dispose();
      headlightMat.dispose();
      beamTex.dispose();
      poolGeo.dispose();
      poolMat.dispose();
      flameGeo.dispose();
      flameMat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
    },
  };
}
