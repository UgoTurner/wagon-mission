import * as THREE from 'three';
import { createSky } from '../world/sky.js';

export function createLighting(renderer, scene, sunDir) {
  // Image-based lighting from the same sky so standard materials pick up its tint.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(createSky(sunDir, 50));
  scene.environment = pmrem.fromScene(envScene, 0, 0.1, 100).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#d8e8ff', '#5a6b30', 1.25);
  scene.add(hemi);
  // Warm, slightly golden sun for a cosy late-morning feel.
  const sun = new THREE.DirectionalLight('#ffe4b8', 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // Light-space axes for snapping the shadow map; refreshed when the sun or moon has moved enough.
  const shadowDir = new THREE.Vector3();
  const lightBasis = new THREE.Matrix4();
  const lightRight = new THREE.Vector3(), lightUp = new THREE.Vector3();
  const origin = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  function setShadowDir(dir) {
    shadowDir.copy(dir);
    lightBasis.lookAt(shadowDir, origin, up);
    lightRight.setFromMatrixColumn(lightBasis, 0);
    lightUp.setFromMatrixColumn(lightBasis, 1);
  }
  setShadowDir(sunDir);
  let texel = (sc.right - sc.left) / sun.shadow.mapSize.x;
  // Off, or a smaller map, for slow machines; the old map is dropped so the renderer makes it anew.
  function setShadows(on, size) {
    sun.castShadow = on;
    if (sun.shadow.mapSize.x === size) return;
    sun.shadow.mapSize.set(size, size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    texel = (sc.right - sc.left) / size;
  }

  function update(lightDir, focus) {
    // Only re-aim the shadows in small steps: a light that moves every frame makes shadow edges crawl.
    if (lightDir.angleTo(shadowDir) > 0.004) setShadowDir(lightDir);
    // The shadow frustum follows the camera, snapped to shadow texels in light space so shadows don't swim.
    const a = focus.dot(lightRight), b = focus.dot(lightUp);
    sun.target.position.copy(focus)
      .addScaledVector(lightRight, Math.round(a / texel) * texel - a)
      .addScaledVector(lightUp, Math.round(b / texel) * texel - b);
    sun.position.copy(sun.target.position).addScaledVector(shadowDir, 150);
  }

  return { hemi, sun, update, setShadows };
}
