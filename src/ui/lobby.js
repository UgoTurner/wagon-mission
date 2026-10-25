// Start screen: the player picks a character and a name (kept in this browser for next time), sees
// who is in the game, and presses Play. Only local for now; the player slots are where online
// farmers will show up.
const STORE = 'boulder.profile';
const SLOTS = 4;

function loadProfile(skins) {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch { /* private mode or bad data */ }
  return {
    name: typeof saved?.name === 'string' ? saved.name.slice(0, 14) : '',
    skin: skins.some((s) => s.id === saved?.skin) ? saved.skin : skins[0].id,
  };
}
function saveProfile(p) {
  try { localStorage.setItem(STORE, JSON.stringify(p)); } catch { /* not stored: fine */ }
}

const swatch = (c) => `radial-gradient(circle at 35% 30%, ${c.tip}, ${c.root} 55%, ${c.skin})`;
// Built with the DOM, not markup: names, portraits and colours will come from other players once online.
function h(tag, { className, text, style } = {}, ...children) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  if (style) Object.assign(e.style, style);
  e.append(...children);
  return e;
}
// A rendered head portrait (a data URL) once there is one, a fur-coloured disc until then.
function avatar(portrait, colors, badge) {
  if (portrait) {
    const img = h('img');
    img.alt = '';
    img.src = portrait;
    return h('span', { className: 'avatar' }, img);
  }
  const disc = h('span', { style: { position: 'absolute', inset: '0', background: swatch(colors) } });
  return h('span', { className: 'avatar' }, disc, ...(badge ? [h('i', { style: { background: badge } })] : []));
}

// others: the other farmers in the game ({ name, colors, role }).
export function createLobby({ skins, others, onChange, onPlay }) {
  const el = document.getElementById('lobby');
  const nameInput = document.getElementById('lobbyName');
  const skinList = document.getElementById('lobbySkins');
  const playerList = document.getElementById('lobbyPlayers');
  const count = document.getElementById('lobbyCount');
  const profile = loadProfile(skins);
  const shownName = () => profile.name.trim() || 'Worker';

  nameInput.value = profile.name;
  document.body.classList.add('in-lobby');

  function renderSkins() {
    skinList.replaceChildren(...skins.map((s) => {
      const b = h('button', { className: `skin${s.id === profile.skin ? ' selected' : ''}` }, avatar(s.portrait, s.colors, s.badge), h('span', { text: s.name }));
      b.type = 'button';
      b.addEventListener('click', () => { profile.skin = s.id; changed(); });
      return b;
    }));
  }

  function renderPlayers() {
    const you = skins.find((s) => s.id === profile.skin);
    const rows = [{ name: shownName(), colors: you.colors, portrait: you.portrait, role: 'You' }, ...others];
    playerList.replaceChildren(...Array.from({ length: SLOTS }, (_, i) => {
      const p = rows[i];
      return p
        ? h('li', {}, avatar(p.portrait, p.colors), h('b', { text: p.name }), h('em', { text: p.role }))
        : h('li', { className: 'free' }, h('span', { className: 'avatar' }), h('b', { text: 'Free slot' }), h('em', { text: 'online play soon' }));
    }));
    count.textContent = `${Math.min(rows.length, SLOTS)}/${SLOTS}`;
  }

  // Typing a name leaves the character grid as it is: only a skin change redraws it.
  function changed(skinChanged = true) {
    saveProfile(profile);
    if (skinChanged) renderSkins();
    renderPlayers();
    onChange({ name: shownName(), skin: skins.find((s) => s.id === profile.skin) });
  }

  nameInput.addEventListener('input', () => { profile.name = nameInput.value.slice(0, 14); changed(false); });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
  document.getElementById('lobbyPlay').addEventListener('click', play);

  let open = true;
  function play() {
    if (!open) return;
    open = false;
    el.classList.add('hidden');
    document.body.classList.remove('in-lobby');
    nameInput.blur();
    onPlay({ name: shownName(), skin: skins.find((s) => s.id === profile.skin) });
  }

  renderSkins();
  renderPlayers();
  onChange({ name: shownName(), skin: skins.find((s) => s.id === profile.skin) });
  return {
    get open() { return open; },
    // Portraits are rendered once the scene is ready (skin.portrait, others[i].portrait): redraw.
    refresh() { renderSkins(); renderPlayers(); },
  };
}
