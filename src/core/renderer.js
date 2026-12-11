import * as THREE from 'three';

// Aerial perspective, for every material at once: well before the fog hides them, far things turn paler
// and bluer, which is what makes a landscape look deep. Skipped when the fog is dark (night, torchlight).
const plainFog = THREE.ShaderChunk.fog_fragment;
THREE.ShaderChunk.fog_fragment = plainFog.replace('#ifdef USE_FOG', `#ifdef USE_FOG
	#ifndef FOG_EXP2
		float hazeAmount = (1.0 - exp(-1.6 * vFogDepth / fogFar)) * 0.45 * smoothstep(0.05, 0.5, dot(fogColor, vec3(0.333)));
		gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * vec3(0.8, 0.92, 1.1), hazeAmount);
	#endif`);
// A three.js update may reword the chunk: the haze would then vanish without a word.
if (THREE.ShaderChunk.fog_fragment === plainFog) console.warn('fog_fragment has changed: no aerial perspective');

// Size and pixel ratio are set by the post-processing, which owns the quality setting.
export function createRenderer({ fogColor }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(fogColor, 60, 450);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.25, 2500);

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  return { renderer, scene, camera };
}
