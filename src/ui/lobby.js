// Start screen: the player picks a character and a name (kept in this browser for next time), sees
// who is in the game, and presses Play, or hosts an online game (and shares its code) or joins one.
import { normalizeCode } from '../net/protocol.js';
import { MAX_PLAYERS } from '../net/session.js';

const STORE = 'boulder.profile';
const SLOTS = MAX_PLAYERS;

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

// others: the other farmers in the game ({ name, colors, role }). onHost(profile) → Promise<{ code }>
// and onJoin(code, profile) → Promise reject with a message the player can read.
export function createLobby({ skins, others, onChange, onPlay, onHost, onJoin }) {
  const el = document.getElementById('lobby');
  const nameInput = document.getElementById('lobbyName');
  const skinList = document.getElementById('lobbySkins');
  const playerList = document.getElementById('lobbyPlayers');
  const count = document.getElementById('lobbyCount');
  const hostBtn = document.getElementById('lobbyHost'), joinBtn = document.getElementById('lobbyJoin');
  const codeInput = document.getElementById('lobbyCode'), netMsg = document.getElementById('lobbyNetMsg');
  const copyBtn = document.getElementById('lobbyCopy');
  let online = false;
  const profile = loadProfile(skins);
  const shownName = () => profile.name.trim() || 'Fermier';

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
    const rows = [{ name: shownName(), colors: you.colors, portrait: you.portrait, role: 'Toi' }, ...others];
    playerList.replaceChildren(...Array.from({ length: SLOTS }, (_, i) => {
      const p = rows[i];
      return p
        ? h('li', {}, avatar(p.portrait, p.colors), h('b', { text: p.name }), h('em', { text: p.role }))
        : h('li', { className: 'free' }, h('span', { className: 'avatar' }), h('b', { text: 'Place libre' }), h('em', { text: online ? 'en attente…' : 'héberge ou rejoins' }));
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
  const playBtn = document.getElementById('lobbyPlay');
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') play(); });
  playBtn.addEventListener('click', play);

  function say(text, kind = '') {
    netMsg.className = kind;
    netMsg.firstElementChild.replaceChildren(text);
  }
  // While connecting, Play waits too: playing solo now would leave a half-joined game behind.
  let connecting = false;
  function busy(on) {
    connecting = on;
    hostBtn.disabled = joinBtn.disabled = codeInput.disabled = playBtn.disabled = on;
  }
  // Online, the name others see is the one sent when connecting.
  function goOnline() {
    online = true;
    nameInput.disabled = true;
    renderPlayers();
  }

  hostBtn.addEventListener('click', async () => {
    busy(true);
    say('Ouverture d’une partie…');
    try {
      const { code } = await onHost(current());
      busy(false);
      hostBtn.disabled = joinBtn.disabled = codeInput.disabled = true;
      goOnline();
      codeInput.value = '';
      const b = h('b', { text: code });
      say(h('span', {}, 'Code ', b, ' · partage-le, puis Jouer'), 'hosting');
      copyBtn.onclick = () => navigator.clipboard?.writeText(code).then(() => { copyBtn.textContent = 'Copié'; }, () => {});
    } catch (e) {
      busy(false);
      say(e.message || 'Impossible d’ouvrir une partie', 'error');
    }
  });

  async function join() {
    const code = normalizeCode(codeInput.value);
    if (!code) { say('Aucune partie avec ce code', 'error'); return; }
    busy(true);
    say(`Connexion à ${code}…`);
    try {
      await onJoin(code, current());
      busy(false);
      goOnline();
      play();
    } catch (e) {
      busy(false);
      say(e.message || 'Impossible de rejoindre', 'error');
    }
  }
  joinBtn.addEventListener('click', join);
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

  const current = () => ({ name: shownName(), skin: skins.find((s) => s.id === profile.skin) });
  let open = true;
  function play() {
    if (!open || connecting) return;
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
    // Replaces the other farmers listed (the roster online).
    setPlayers(rows) { others = rows; renderPlayers(); },
  };
}
