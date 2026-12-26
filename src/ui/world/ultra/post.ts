// Finishing touches for the Ultra view: smooth edges, soft contact shading, glow around bright light, and film-like colour.
import * as THREE from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export function createPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
  const target = (samples: number, depth: boolean) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, depthBuffer: depth, ...(depth && { depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) }) });
  const main = target(4, true), shaded = target(0, false);
  const ao = new GTAOPass(scene, cam, 4, 4);
  ao.setGBuffer(main.depthTexture!, undefined);
  ao.updateGtaoMaterial({ radius: 1.1, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 12 }); ao.updatePdMaterial({ samples: 8, radius: 6, rings: 2 });
  ao.blendIntensity = 0.75;
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.22, 0.6, 1.1);
  const out = new OutputPass(); out.renderToScreen = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  return {
    setSize(w: number, h: number) {
      main.setSize(w, h); shaded.setSize(w, h); ao.setSize(Math.ceil(w / 2), Math.ceil(h / 2)); bloom.setSize(w, h);
    },
    render() {
      renderer.setRenderTarget(main); renderer.render(scene, cam);
      ao.render(renderer, shaded, main, 0, false);
      bloom.render(renderer, shaded, shaded, 0, false);
      out.render(renderer, shaded, shaded, 0, false);
    },
    dispose() { main.depthTexture?.dispose(); main.dispose(); shaded.dispose(); ao.dispose(); bloom.dispose(); out.dispose(); },
  };
}
