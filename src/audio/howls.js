// Synthesised wolf howls and growl (WebAudio, no files). Local per client; the context can only start
// after a user gesture, so unlock() is called on the first pointer lock.
const MASTER = 0.3;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function createHowls() {
  let ctx = null, master = null, wait = rand(10, 30);

  function unlock() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = MASTER;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  }

  // Output chain: panner -> master, plus a lowpassed feedback delay send for distance.
  function bus(volume, pan, far) {
    const out = ctx.createGain();
    out.gain.value = volume;
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (panner.pan) panner.pan.value = pan;
    out.connect(panner);
    panner.connect(master);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.3;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.25;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1400 - 800 * far;
    const send = ctx.createGain();
    send.gain.value = 0.25 + 0.4 * far;
    out.connect(send); send.connect(delay); delay.connect(damp); damp.connect(feedback); feedback.connect(delay);
    damp.connect(panner);
    return out;
  }

  // far: 0 close .. 1 distant (duller, more echo); volume: 0..1.
  function howl(volume, pan, far) {
    if (!ctx || volume <= 0.01) return;
    const t = ctx.currentTime, len = rand(2.2, 3);
    const out = bus(volume, pan, far);
    const base = rand(0.9, 1.1);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(350 * base, t);
    osc.frequency.exponentialRampToValueAtTime(700 * base, t + len * 0.3);
    osc.frequency.setValueAtTime(700 * base, t + len * 0.45);
    osc.frequency.exponentialRampToValueAtTime(420 * base, t + len);
    const vib = ctx.createOscillator(), vibDepth = ctx.createGain();
    vib.frequency.value = rand(5, 6.5);
    vibDepth.gain.value = 14;
    vib.connect(vibDepth); vibDepth.connect(osc.frequency);
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 3;
    band.frequency.setValueAtTime(500, t);
    band.frequency.exponentialRampToValueAtTime(900, t + len * 0.3);
    band.frequency.exponentialRampToValueAtTime(550, t + len);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + len * 0.25);
    env.gain.setValueAtTime(1, t + len * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(band); band.connect(env); env.connect(out);
    osc.start(t); vib.start(t); osc.stop(t + len + 0.1); vib.stop(t + len + 0.1);
    // Let the echo tail die, then free the nodes.
    setTimeout(() => out.disconnect(), (len + 3) * 1000);
  }

  function growl(pan = 0, volume = 0.9) {
    if (!ctx) return;
    const t = ctx.currentTime, len = 0.6;
    const out = bus(volume, pan, 0);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(rand(80, 120), t);
    osc.frequency.linearRampToValueAtTime(70, t + len);
    const trem = ctx.createOscillator(), tremDepth = ctx.createGain(), amp = ctx.createGain();
    trem.frequency.value = rand(24, 32);
    tremDepth.gain.value = 0.4;
    amp.gain.value = 0.6;
    trem.connect(tremDepth); tremDepth.connect(amp.gain);
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 500;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(1, t + 0.08);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    osc.connect(amp); amp.connect(low); low.connect(env); env.connect(out);
    osc.start(t); trem.start(t); osc.stop(t + len + 0.1); trem.stop(t + len + 0.1);
    setTimeout(() => out.disconnect(), (len + 2) * 1000);
  }

  // pack: a level where the wolves hunt. pan: -1 (left) .. 1 (right) towards the nearest wolf, 0 when unknown.
  function update(dt, { pack, night, nearestWolf, pan = 0 }) {
    if (!ctx) return;
    if (!pack && night <= 0.6) return;
    wait -= dt;
    if (wait > 0) return;
    if (pack) {
      if (nearestWolf === null) { wait = 2; return; }
      wait = rand(20, 40);
      howl(clamp01(1.1 - nearestWolf / 90), pan, clamp01(nearestWolf / 90));
    } else {
      wait = rand(40, 90);
      howl(rand(0.25, 0.4), rand(-1, 1), 1);
    }
  }

  return { unlock, update, growl };
}
