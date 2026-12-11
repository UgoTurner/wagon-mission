// An in-memory stand-in for the network peer (see trysteroPeer.js): peers find each other by id in a shared registry, and messages
// arrive asynchronously like over a real data channel.
class Emitter {
  constructor() { this.handlers = {}; }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev, ...args) { for (const fn of this.handlers[ev] || []) fn(...args); }
}
const later = (fn) => setTimeout(fn, 0);

class FakeConn extends Emitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; this.closed = false; }
  send(data) { if (!this.open || this.dead || this.other.dead) return; const o = this.other; const copy = structuredClone(data); later(() => !o.closed && o.emit('data', copy)); }
  close() {
    if (this.closed) return;
    this.closed = true; this.open = false; later(() => this.emit('close'));
    this.other.close();
  }
}

let anon = 0;
export function fakeNetwork() {
  const peers = new Map();
  class FakePeer extends Emitter {
    constructor(id) {
      super();
      this.id = id ?? `guest-${++anon}`;
      this.conns = [];
      if (peers.has(this.id)) later(() => this.emit('error', { type: 'unavailable-id' }));
      else { peers.set(this.id, this); later(() => this.emit('open', this.id)); }
    }
    connect(id) {
      const mine = new FakeConn(id);
      const target = peers.get(id);
      if (!target) { later(() => this.emit('error', { type: 'peer-unavailable' })); return mine; }
      const theirs = new FakeConn(this.id);
      mine.other = theirs; theirs.other = mine;
      this.conns.push(mine); target.conns.push(theirs);
      later(() => {
        target.emit('connection', theirs);
        mine.open = theirs.open = true;
        theirs.emit('open'); mine.emit('open');
      });
      return mine;
    }
    destroy() { peers.delete(this.id); this.conns.forEach((c) => c.close()); }
    // A tab killed outright: nothing more goes in or out, and nobody is told.
    vanish() { peers.delete(this.id); this.conns.forEach((c) => { c.dead = true; }); }
  }
  return { createPeer: (id) => new FakePeer(id), peers };
}
