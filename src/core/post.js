import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const STORE = 'boulder.graphics';
// What each player can tune to their machine:
// - resolution: the most device pixels drawn per CSS pixel (the screen's own ratio caps it).
// - shadows: 'off', 'low' (a small map: soft edges) or 'high'.
// - fur: shell layers on the farmers, drawn in full only right by the camera.
// - grass: the share of the tufts drawn.
// - ground: grain and relief on the terrain near the camera.
// - effects: 'none', 'colour' (colours lifted by the browser: free) or 'glow' (glow and colour grade
//   drawn by the game: on a laptop's built-in chip it cost a third of the frame rate).
export const PRESETS = {
  low: { resolution: 0.75, shadows: 'low', fur: 12, grass: 0.6, ground: false, effects: 'none' },
  medium: { resolution: 1, shadows: 'high', fur: 20, grass: 1, ground: true, effects: 'colour' },
  high: { resolution: 1.5, shadows: 'high', fur: 30, grass: 1, ground: true, effects: 'glow' },
};
export const CHOICES = {
  resolution: [0.5, 0.75, 1, 1.5], shadows: ['off', 'low', 'high'], fur: [6, 12, 20, 30], grass: [0.3, 0.6, 1],
  ground: [false, true], effects: ['none', 'colour', 'glow'],
};
const CANVAS_FILTER = 'saturate(1.14) contrast(1.06)';

// ?q=low|medium|high on the address bar wins over the saved choice (and is not saved).
function savedSettings() {
  const asked = new URLSearchParams(location.search).get('q');
  if (PRESETS[asked]) return { ...PRESETS[asked] };
  const settings = { ...PRESETS.medium };
  try {
    const saved = localStorage.getItem(STORE);
    // A bare preset name is what older versions stored.
    const from = PRESETS[saved] ?? JSON.parse(saved);
    for (const key of Object.keys(CHOICES)) if (CHOICES[key].includes(from?.[key])) settings[key] = from[key];
  } catch { /* private mode or nothing usable stored: the default */ }
  return settings;
}

// The final look, on the image already tone mapped: warm highlights and cool shadows by day, colder at
// night, a little more colour and contrast. The noise hides the banding the sky's gradients would show.
// Added to the output pass's own shader: a pass of its own would cost one more full-screen draw.
const GRADE = `
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  vec3 c = gl_FragColor.rgb;
  vec3 shadows = mix(vec3(0.95, 1.0, 1.07), vec3(0.88, 0.97, 1.14), uNight);
  vec3 highs = mix(vec3(1.06, 1.01, 0.93), vec3(1.0, 1.0, 1.03), uNight);
  c *= mix(shadows, highs, smoothstep(0.05, 0.7, dot(c, LUMA)));
  c = clamp(mix(vec3(dot(c, LUMA)), c, 1.14), 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.2);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
`;
function createGradedOutput() {
  const pass = new OutputPass();
  const src = pass.material.fragmentShader, end = src.lastIndexOf('}');
  pass.material.fragmentShader = `${src.slice(0, end)}${GRADE}}`.replace('varying vec2 vUv;', 'varying vec2 vUv;\nuniform float uNight;');
  pass.uniforms.uNight = { value: 0 };
  return pass;
}

// Draws the frame: straight from the renderer, or through glow and grade.
// onChange(settings): for what else follows the settings (shadows, grass, fur).
// forcedPixelRatio: the one asked on the address bar (?pr=), which then wins over the setting.
export function createPost({ renderer, scene, camera, forcedPixelRatio = null, onChange = () => {} }) {
  const settings = savedSettings();
  let composer = null, bloom = null, grade = null;

  const pixelRatio = () => forcedPixelRatio ?? Math.min(devicePixelRatio, settings.resolution);

  function build() {
    // Multisampled like the plain canvas: the leaves' soft edges (alpha to coverage) depend on it.
    const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    // Only what is brighter than white glows: the sun, its glints on the water, flames, the headlight.
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.55, 1.0);
    composer.addPass(bloom);
    grade = createGradedOutput();
    composer.addPass(grade);
  }

  function resize() {
    const pr = pixelRatio();
    renderer.setPixelRatio(pr);
    renderer.setSize(innerWidth, innerHeight);
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(innerWidth, innerHeight);
      // The glow is soft anyway: blurred at half size it costs a quarter.
      bloom.setSize((innerWidth * pr) / 2, (innerHeight * pr) / 2);
    }
  }
  addEventListener('resize', resize);

  // The glow's render targets are full-screen and multisampled: not kept once it is switched off.
  function drop() {
    composer.dispose();
    bloom.dispose();
    grade.dispose();
    composer = bloom = grade = null;
  }

  function apply() {
    if (settings.effects === 'glow' && !composer) build();
    else if (settings.effects !== 'glow' && composer) drop();
    renderer.domElement.style.filter = settings.effects === 'colour' ? CANVAS_FILTER : '';
    resize();
    onChange(settings);
  }
  // changes: some of the settings, or a preset's name.
  function set(changes) {
    for (const [key, value] of Object.entries(PRESETS[changes] ?? changes)) if (CHOICES[key]?.includes(value)) settings[key] = value;
    apply();
    try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* not stored: fine */ }
  }

  // night: 0 by day, 1 at full night.
  function render(night = 0) {
    if (settings.effects !== 'glow') { renderer.render(scene, camera); return; }
    grade.uniforms.uNight.value = night;
    // Flames and fireflies carry the night: they glow more then.
    bloom.strength = 0.32 + 0.3 * night;
    composer.render();
  }

  return {
    render, set, settings,
    // Applies the starting settings: called once everything onChange touches exists.
    start: apply,
    // The preset the settings amount to, or null once they were fine-tuned.
    get preset() { return Object.keys(PRESETS).find((p) => Object.keys(CHOICES).every((k) => PRESETS[p][k] === settings[k])) ?? null; },
    get pixelRatio() { return pixelRatio(); },
  };
}
