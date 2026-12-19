import * as THREE from 'three';

export type LightingMood = 'day' | 'dusk' | 'night';

export interface MoodConfig {
  id: LightingMood;
  label: string;
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  bloomStrength: number;
  oceanColor: number;
  headlightsOn: boolean;
  lampEmissiveIntensity: number;
  buildingEmissiveIntensity: number;
  environmentIntensity: number;
}

// Carefully balanced, glare-free lighting moods — NO blinding sun blowout or washed-out sky!
export const MOOD_CONFIGS: Record<LightingMood, MoodConfig> = {
  day: {
    id: 'day',
    label: 'Soft Day',
    skyTop: 0x4f7ca8,
    skyMid: 0x89aecb,
    skyHorizon: 0xd4dbe0,
    fogColor: 0xc9d2d8,
    fogDensity: 0.00105,
    sunColor: 0xfff0d9,
    sunIntensity: 1.85,
    sunPos: [95, 130, 80], // high diffused afternoon angle — never blinds camera!
    hemiSky: 0xaec6df,
    hemiGround: 0x6e6a60,
    hemiIntensity: 1.05,
    exposure: 0.90,
    bloomStrength: 0.14,
    oceanColor: 0x205975,
    headlightsOn: false,
    lampEmissiveIntensity: 0.25,
    buildingEmissiveIntensity: 0.08,
    environmentIntensity: 0.82,
  },
  dusk: {
    id: 'dusk',
    label: 'Blue Hour',
    skyTop: 0x1c2c4e,
    skyMid: 0x3d5178,
    skyHorizon: 0x9b7678,
    fogColor: 0x5c5569,
    fogDensity: 0.0014,
    sunColor: 0xf2b587,
    sunIntensity: 0.85,
    sunPos: [-110, 48, -90],
    hemiSky: 0x5873a3,
    hemiGround: 0x302b33,
    hemiIntensity: 0.62,
    exposure: 0.88,
    bloomStrength: 0.22,
    oceanColor: 0x16314a,
    headlightsOn: true,
    lampEmissiveIntensity: 2.3,
    buildingEmissiveIntensity: 1.05,
    environmentIntensity: 0.34,
  },
  night: {
    id: 'night',
    label: 'Clear Night',
    skyTop: 0x0f1b33,
    skyMid: 0x1b2d4d,
    skyHorizon: 0x304569,
    fogColor: 0x1c2a42,
    fogDensity: 0.00155,
    sunColor: 0x9fbce8, // crisp moonlit visibility
    sunIntensity: 0.58,
    sunPos: [70, 115, -60],
    hemiSky: 0x314a75,
    hemiGround: 0x181c26,
    hemiIntensity: 0.45,
    exposure: 0.94,
    bloomStrength: 0.26,
    oceanColor: 0x0c1c2e,
    headlightsOn: true,
    lampEmissiveIntensity: 3.0,
    buildingEmissiveIntensity: 1.5,
    environmentIntensity: 0.16,
  },
};

export function createGradientSkyDome(): {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setMood: (cfg: MoodConfig) => void;
} {
  const geo = new THREE.SphereGeometry(1800, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(MOOD_CONFIGS.day.skyTop) },
      uMid: { value: new THREE.Color(MOOD_CONFIGS.day.skyMid) },
      uHorizon: { value: new THREE.Color(MOOD_CONFIGS.day.skyHorizon) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
        col = mix(col, uTop, smoothstep(0.20, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return {
    mesh,
    material: mat,
    setMood: (cfg: MoodConfig) => {
      mat.uniforms.uTop.value.setHex(cfg.skyTop);
      mat.uniforms.uMid.value.setHex(cfg.skyMid);
      mat.uniforms.uHorizon.value.setHex(cfg.skyHorizon);
    },
  };
}
