import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { LoadedPBRTextures } from './assetLoader';

export interface WetRoadReflectorSystem {
  group: THREE.Group;
  reflector: Reflector | null;
  roadMaterial: THREE.MeshPhysicalMaterial;
  setWetness: (amount: number) => void;
  dispose: () => void;
}

/**
 * Creates a MeshReflectorMaterial-grade wet asphalt road surface combining:
 * 1) Real Poly Haven asphalt PBR diffuse + OpenGL normal + roughness maps
 * 2) Planar mirror reflection pass (Reflector) blended beneath damp clearcoat sheen
 *    on hardware GPUs, reflecting the car, HDRI sky, city towers, and brake lights.
 */
export function createWetRoadSystem(
  textures: LoadedPBRTextures,
  isSoftwareGl: boolean,
  reflectionY = 3.68,
): WetRoadReflectorSystem {
  const group = new THREE.Group();

  // Base PBR Wet Asphalt Material (used on all 4 road ribbons with real Poly Haven maps)
  const roadMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x626872,
    map: textures.asphaltDiff,
    normalMap: textures.asphaltNor,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.asphaltRough,
    roughness: 0.44,
    metalness: 0.06,
    clearcoat: 0.56,
    clearcoatRoughness: 0.22,
    clearcoatNormalMap: textures.asphaltNor,
    clearcoatNormalScale: new THREE.Vector2(0.28, 0.28),
    envMapIntensity: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Planar MeshReflector mirror plane sitting cleanly beneath the Downtown & Coastal Plaza
  // straightaway to produce true real-time car/sky/city reflections on wet asphalt.
  let reflector: Reflector | null = null;
  let reflectorGeo: THREE.PlaneGeometry | null = null;

  if (!isSoftwareGl) {
    reflectorGeo = new THREE.PlaneGeometry(520, 420);
    reflector = new Reflector(reflectorGeo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x4b535e,
    });
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.set(0, reflectionY - 0.04, 105);
    const refMat = reflector.material as THREE.ShaderMaterial;
    refMat.transparent = true;
    refMat.opacity = 0.24;
    refMat.depthWrite = false;
    group.add(reflector);
  }

  // Blend subtle Fresnel wetness tint into the asphalt material
  const wetnessUniform = { value: 0.62 };
  roadMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = wetnessUniform;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWetness;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Puddle dampness variation using screen-independent UV harmonics
         float puddle = smoothstep(0.38, 0.72, sin(vMapUv.x * 3.1 + sin(vMapUv.y * 0.45)) * 0.5 + 0.5);
         roughnessFactor = mix(roughnessFactor, 0.08 + roughnessFactor * 0.24, puddle * uWetness);`,
      );
  };

  return {
    group,
    reflector,
    roadMaterial,
    setWetness: (amount: number) => {
      const clamped = Math.max(0, Math.min(1, amount));
      wetnessUniform.value = clamped;
      roadMaterial.clearcoat = 0.25 + clamped * 0.65;
      roadMaterial.roughness = 0.68 - clamped * 0.42;
      if (reflector) {
        const refMat = reflector.material as THREE.ShaderMaterial;
        refMat.opacity = 0.08 + clamped * 0.28;
      }
    },
    dispose: () => {
      roadMaterial.dispose();
      reflectorGeo?.dispose();
      reflector?.dispose();
    },
  };
}
