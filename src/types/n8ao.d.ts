declare module 'n8ao' {
  import type * as THREE from 'three';

  export interface N8AOConfiguration {
    aoSamples: number;
    denoiseSamples: number;
    denoiseRadius: number;
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    halfRes: boolean;
    screenSpaceRadius: boolean;
    color: THREE.Color;
    gammaCorrection: boolean;
  }

  export class N8AOPass {
    configuration: N8AOConfiguration;
    enabled: boolean;
    needsSwap: boolean;
    clear: boolean;
    renderToScreen: boolean;
    constructor(
      scene: THREE.Scene,
      camera: THREE.PerspectiveCamera,
      width?: number,
      height?: number,
    );
    setSize(width: number, height: number): void;
    dispose(): void;
  }
}
