// A Trystero room dressed as the peer the session talks to (open, connection, data, close): the room
// is named after the game's code, and public relays introduce the players, so the game needs no server.
// Every player in a room gets linked to every other, but only the host is ever talked to.
const APP_ID = 'wagon-mission-coop';
// No host showed up in the room for this long: nobody plays under this code.
const HOST_WAIT_MS = 12000;

class Emitter {
  handlers = {};
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev, ...args) { for (const fn of this.handlers[ev] || []) fn(...args); }
}

class Conn extends Emitter {
  open = false;
  constructor(peer, action) { super(); this.peer = peer; this.action = action; }
  send(data) { if (this.open) this.action.send(data, { target: this.peer }).catch(() => {}); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    setTimeout(() => this.emit('close'), 0);
  }
}

// id: the room to host (see peerIdFor), or nothing for a guest, who names it in connect().
export function createTrysteroPeer(id, { joinRoom, hostWaitMs = HOST_WAIT_MS } = {}) {
  const peer = new Emitter();
  let room = null, waiting = null;

  async function enter(name) {
    joinRoom ||= (await import('trystero')).joinRoom;
    // identity 'none': two tabs of one browser are two players.
    room = joinRoom({ appId: APP_ID, identity: 'none' }, name);
    room.onError((e) => { if (e.code === 'relay-failed') peer.emit('error', e); });
    return { msg: room.makeAction('msg'), hail: room.makeAction('hail') };
  }

  async function hostRoom() {
    const { msg, hail } = await enter(id);
    const conns = new Map();
    // Tells each newcomer who the host is.
    room.onPeerJoin(({ peerId }) => hail.send(1, { target: peerId }).catch(() => {}));
    msg.onMessage((data, { peerId }) => {
      let conn = conns.get(peerId);
      if (!conn || conn.closed) {
        conn = new Conn(peerId, msg);
        conn.open = true;
        conns.set(peerId, conn);
        peer.emit('connection', conn);
      }
      conn.emit('data', data);
    });
    room.onPeerLeave(({ peerId }) => { conns.get(peerId)?.close(); conns.delete(peerId); });
    await room.ready;
    peer.id = (await room.getSelf()).peerId;
    peer.emit('open', peer.id);
  }

  peer.connect = (target) => {
    const conn = new Conn(target, null);
    enter(target).then(({ msg, hail }) => {
      conn.action = msg;
      let host = null;
      hail.onMessage((_, { peerId }) => {
        if (host) return;
        host = peerId;
        clearTimeout(waiting);
        conn.peer = peerId;
        conn.open = true;
        conn.emit('open');
      });
      msg.onMessage((data, { peerId }) => { if (peerId === host) conn.emit('data', data); });
      room.onPeerLeave(({ peerId }) => { if (peerId === host) conn.close(); });
      waiting = setTimeout(() => peer.emit('error', { type: 'peer-unavailable' }), hostWaitMs);
    }, (e) => peer.emit('error', e));
    return conn;
  };
  peer.destroy = () => {
    clearTimeout(waiting);
    room?.leave().catch(() => {});
    room = null;
  };

  if (id) hostRoom().catch((e) => peer.emit('error', e));
  else setTimeout(() => peer.emit('open'), 0);
  return peer;
}
