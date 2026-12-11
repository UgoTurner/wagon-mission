import { MSG, makeCode, peerIdFor, normalizeCode, validate } from './protocol.js';

export const MAX_PLAYERS = 10;
const NO_GAME = 'No game with this code';
const UNREACHABLE = 'Can’t reach the host (network blocked?)';
const FULL = `Game full (${MAX_PLAYERS}/${MAX_PLAYERS})`;

// Loaded on first use only: the module is browser code, and the tests inject their own peers.
const trystero = (id) => import('./trysteroPeer.js').then(({ createTrysteroPeer }) => createTrysteroPeer(id));

// Who is in the game and the wires between them. The host keeps one connection per guest; a guest
// only talks to the host. Solo until host() or join() succeeds.
// A peer silent this long is gone: a closed tab is not always reported. Pings from a timer
// keep a tab in the background (no frames, so no game messages) alive.
export function createSession({ createPeer = trystero, timeoutMs = 20000, silentAfterMs = 15000 } = {}) {
  const handlers = {};
  const emit = (ev, ...args) => (handlers[ev] || []).forEach((fn) => fn(...args));
  let role = 'solo', code = null, selfId = null, peer = null, players = [];
  let snapshotSource = () => ({});
  const guests = new Map();
  let hostConn = null;
  const lastSeen = new Map();
  let watchdog = null;
  function watch(check) {
    watchdog = setInterval(check, Math.min(1000, silentAfterMs / 4));
    watchdog.unref?.();
  }

  function openPeer(id) {
    return new Promise((resolve, reject) => {
      Promise.resolve(createPeer(id)).then((p) => {
        const timer = setTimeout(() => { p.destroy(); reject(new Error(UNREACHABLE)); }, timeoutMs);
        p.on('open', () => { clearTimeout(timer); resolve(p); });
        p.on('error', (e) => { clearTimeout(timer); reject(e); });
      }, reject);
    });
  }

  const rosterMsg = () => ({ type: MSG.ROSTER, players });
  // msg: the message for everyone, or a function giving each guest (by id) its own.
  function broadcast(msg) {
    for (const [id, conn] of guests) conn.send(typeof msg === 'function' ? msg(id) : msg);
  }
  function rosterChanged() {
    broadcast(rosterMsg());
    emit('roster', players);
  }

  function admit(conn, msg) {
    if (msg.type !== MSG.HELLO) return;
    if (players.length >= MAX_PLAYERS) {
      conn.send({ type: MSG.REFUSED, reason: FULL });
      // Closing at once could drop the refusal on its way out.
      setTimeout(() => conn.close(), 500);
      return;
    }
    guests.set(conn.peer, conn);
    lastSeen.set(conn.peer, Date.now());
    players = [...players, { id: conn.peer, name: msg.name, skin: msg.skin, host: false }];
    conn.send({ type: MSG.WELCOME, id: conn.peer, snapshot: snapshotSource() });
    rosterChanged();
  }

  function drop(id) {
    lastSeen.delete(id);
    if (!guests.delete(id)) return;
    players = players.filter((p) => p.id !== id);
    emit('left', id);
    rosterChanged();
  }

  async function host({ name, skin }) {
    for (let attempt = 0; !peer; attempt++) {
      const tryCode = makeCode();
      try {
        peer = await openPeer(peerIdFor(tryCode));
        code = tryCode;
      } catch (e) {
        // Someone else already has this code: draw another.
        if (e?.type !== 'unavailable-id' || attempt >= 4) throw e instanceof Error ? e : new Error(UNREACHABLE);
      }
    }
    role = 'host';
    selfId = peer.id;
    players = [{ id: selfId, name, skin, host: true }];
    peer.on('connection', (conn) => {
      conn.on('data', (msg) => {
        if (!validate(msg)) return;
        if (guests.has(conn.peer)) lastSeen.set(conn.peer, Date.now());
        if (msg.type === MSG.PING) return;
        if (guests.get(conn.peer) === conn) { if (msg.type !== MSG.HELLO) emit('message', msg, conn.peer); }
        else admit(conn, msg);
      });
      conn.on('close', () => { if (guests.get(conn.peer) === conn) drop(conn.peer); });
    });
    // Lost the signalling server: in-game links stay up, but nobody new could join.
    peer.on('disconnected', () => peer.reconnect?.());
    watch(() => {
      broadcast({ type: MSG.PING });
      for (const [id, conn] of guests) if (Date.now() - lastSeen.get(id) > silentAfterMs) { conn.close(); drop(id); }
    });
    emit('roster', players);
    return { code };
  }

  async function join(input, { name, skin }) {
    const wanted = normalizeCode(input);
    if (!wanted) throw new Error(NO_GAME);
    const p = await openPeer(undefined);
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        p.destroy();
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error(UNREACHABLE)), timeoutMs);
      p.on('error', (e) => fail(new Error(e?.type === 'peer-unavailable' ? NO_GAME : UNREACHABLE)));
      const conn = p.connect(peerIdFor(wanted), { reliable: true });
      conn.on('open', () => conn.send({ type: MSG.HELLO, name, skin }));
      let heard = Date.now();
      const lostHost = () => {
        hostConn = null;
        clearInterval(watchdog);
        conn.close();
        emit('hostLost');
      };
      conn.on('data', (msg) => {
        if (!validate(msg)) return;
        heard = Date.now();
        if (msg.type === MSG.PING) return;
        if (msg.type === MSG.REFUSED) fail(new Error(msg.reason));
        else if (msg.type === MSG.WELCOME && !settled) {
          settled = true;
          clearTimeout(timer);
          peer = p; hostConn = conn; role = 'guest'; code = wanted; selfId = msg.id;
          watch(() => {
            if (hostConn && Date.now() - heard > silentAfterMs) lostHost();
            else hostConn?.send({ type: MSG.PING });
          });
          resolve({ id: msg.id, snapshot: msg.snapshot });
        } else if (msg.type === MSG.ROSTER) {
          players = msg.players;
          emit('roster', players);
        } else if (role === 'guest') emit('message', msg, conn.peer);
      });
      conn.on('close', () => {
        if (role === 'guest' && hostConn === conn) lostHost(); else fail(new Error(UNREACHABLE));
      });
    });
  }

  function leave() {
    clearInterval(watchdog);
    peer?.destroy();
    peer = null;
    guests.clear();
    hostConn = null;
    role = 'solo';
    players = [];
  }

  return {
    host, join, leave, broadcast,
    send(msg) { if (hostConn?.open) hostConn.send(msg); },
    on(ev, fn) { (handlers[ev] ||= []).push(fn); },
    setSnapshotSource(fn) { snapshotSource = fn; },
    get role() { return role; },
    get code() { return code; },
    get selfId() { return selfId; },
    get players() { return players; },
  };
}
