import { CHOICES } from '../core/post.js';

const LABELS = {
  resolution: ['Resolution', { 0.5: '50%', 0.75: '75%', 1: '100%', 1.5: '150%' }, 'Sharpness of the image. The biggest lever on a slow machine.'],
  shadows: ['Shadows', { off: 'Off', low: 'Soft', high: 'Sharp' }, 'Everything is drawn a second time to cast shadows.'],
  fur: ['Fur', { 6: 'Short', 12: 'Light', 20: 'Thick', 30: 'Full' }, 'Layers of fur on the farmers. Costly with many players.'],
  grass: ['Grass', { 0.3: 'Sparse', 0.6: 'Medium', 1: 'Dense' }, 'How many tufts of grass are drawn.'],
  ground: ['Ground detail', { false: 'Off', true: 'On' }, 'Grain and relief on the ground near you.'],
  effects: ['Effects', { none: 'Off', colour: 'Colour', glow: 'Glow' }, 'Colour: richer colours, free. Glow: glowing sun and flames, needs a real graphics card.'],
};

// The lobby's graphics menu: the three presets, and a window with one row of choices per setting.
export function createGraphicsMenu(post) {
  const presets = [...document.querySelectorAll('#lobbyGraphics button[data-quality]')];
  const dialog = document.getElementById('lobbyGraphicsMore');
  const more = dialog.querySelector('.rows');
  document.getElementById('lobbyGraphicsOpen').addEventListener('click', () => dialog.showModal());
  const buttons = [];
  for (const [key, [label, names, hint]] of Object.entries(LABELS)) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('span');
    const title = document.createElement('b'), note = document.createElement('small');
    title.textContent = label;
    note.textContent = hint;
    name.append(title, note);
    const group = document.createElement('div');
    for (const value of CHOICES[key]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = names[value];
      b.addEventListener('click', () => { post.set({ [key]: value }); show(); });
      buttons.push({ b, key, value });
      group.append(b);
    }
    row.append(name, group);
    more.append(row);
  }
  function show() {
    presets.forEach((b) => b.classList.toggle('on', b.dataset.quality === post.preset));
    document.getElementById('lobbyGraphicsOpen').classList.toggle('on', !post.preset);
    buttons.forEach(({ b, key, value }) => b.classList.toggle('on', post.settings[key] === value));
  }
  presets.forEach((b) => b.addEventListener('click', () => { post.set(b.dataset.quality); show(); }));
  show();
}
