import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { N8AOPass } from 'n8ao';

export interface PostPipeline {
  composer: EffectComposer;
  aoPass: N8AOPass;
  bloomPass: UnrealBloomPass;
  setBloomStrength: (strength: number) => void;
  setSize: (width: number, height: number) => void;
  render: () => void;
  dispose: () => void;
}

/**
 * Configures EffectComposer with ACESFilmicToneMapping output, N8AO ambient occlusion
 * (crisp grounding in wheel wells, under-chassis, and city facades), and subtle
 * high-threshold UnrealBloomPass (glints, brake lights, and streetlamps only).
 */
export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
  bloomStrength: number,
): PostPipeline {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const aoPass = new N8AOPass(scene, camera, width, height);
  aoPass.configuration.aoRadius = 1.65;
  aoPass.configuration.distanceFalloff = 1.25;
  aoPass.configuration.intensity = 1.85;
  aoPass.configuration.halfRes = true;
  aoPass.configuration.aoSamples = 12;
  aoPass.configuration.denoiseSamples = 6;
  aoPass.configuration.gammaCorrection = false; // OutputPass handles sRGB conversion
  composer.addPass(aoPass as unknown as RenderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.floor(width / 2), Math.floor(height / 2)),
    bloomStrength,
    0.34,
    1.1,
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  return {
    composer,
    aoPass,
    bloomPass,
    setBloomStrength: (strength: number) => {
      bloomPass.strength = strength;
    },
    setSize: (w: number, h: number) => {
      composer.setSize(w, h);
      aoPass.setSize(w, h);
      bloomPass.resolution.set(Math.floor(w / 2), Math.floor(h / 2));
    },
    render: () => composer.render(),
    dispose: () => {
      aoPass.dispose?.();
      bloomPass.dispose?.();
      composer.dispose();
    },
  };
}
