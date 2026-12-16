// Stadium sound under the booth, made on the fly with Web Audio (no recordings):
// a crowd murmur that breathes, a roar on big plays, tape hiss and a faint hum,
// and a little click when a booth mic opens.
let ctx, master, crowdGain, crowdFilter, roarGain, hissGain;
let on = true;

function noiseBuffer(c, seconds, color) {
  const len = c.sampleRate * seconds;
  const buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (color === 'pink') {
        b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.12;
      } else if (color === 'brown') {
        last = (last + 0.02 * w) / 1.02; d[i] = last * 3.2;
      } else d[i] = w * 0.5;
    }
  }
  return buf;
}

function loop(buf) {
  const s = ctx.createBufferSource();
  s.buffer = buf; s.loop = true; s.start();
  return s;
}

export function startCrowd() {
  if (ctx) { ctx.resume?.(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = on ? 1 : 0;
  // AM-radio-ish: roll off lows and highs on everything
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800;
  master.connect(hp).connect(lp).connect(ctx.destination);

  // Crowd murmur: pink + brown noise through a voice-band filter, slowly breathing.
  crowdFilter = ctx.createBiquadFilter(); crowdFilter.type = 'bandpass'; crowdFilter.frequency.value = 700; crowdFilter.Q.value = 0.7;
  crowdGain = ctx.createGain(); crowdGain.gain.value = 0.09;
  loop(noiseBuffer(ctx, 4, 'pink')).connect(crowdFilter);
  loop(noiseBuffer(ctx, 5, 'brown')).connect(crowdFilter);
  crowdFilter.connect(crowdGain).connect(master);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
  const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.03;
  lfo.connect(lfoAmt).connect(crowdGain.gain); lfo.start();

  // Roar bed (silent until a big play)
  const rf = ctx.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 1100; rf.Q.value = 0.5;
  roarGain = ctx.createGain(); roarGain.gain.value = 0;
  loop(noiseBuffer(ctx, 3, 'pink')).connect(rf).connect(roarGain).connect(master);

  // Tape hiss and a faint 60-cycle hum
  const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 5000;
  hissGain = ctx.createGain(); hissGain.gain.value = 0.012;
  loop(noiseBuffer(ctx, 2, 'white')).connect(hf).connect(hissGain).connect(ctx.destination);
  const hum = ctx.createOscillator(); hum.frequency.value = 60;
  const humG = ctx.createGain(); humG.gain.value = 0.006;
  hum.connect(humG).connect(master); hum.start();
  setOn(on);
}

/** Big play: the crowd comes up and falls back. size 0..1 */
export function roar(size = 1) {
  if (!ctx || !on) return;
  const t = ctx.currentTime;
  const g = roarGain.gain;
  g.cancelScheduledValues(t);
  g.setValueAtTime(g.value, t);
  g.linearRampToValueAtTime(0.35 * size, t + 0.35);
  g.setTargetAtTime(0.12 * size, t + 1.2, 0.6);
  g.setTargetAtTime(0, t + 3.5, 1.2);
}

/** Murmur level follows the moment (0 quiet .. 1 tense). */
export function mood(level) {
  if (!ctx) return;
  crowdGain.gain.setTargetAtTime(0.06 + 0.08 * level, ctx.currentTime, 1.5);
}

/** Small click/pop when a booth mic keys up. */
export function micClick() {
  if (!ctx || !on) return;
  const b = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.004)) * 0.3;
  const s = ctx.createBufferSource(); s.buffer = b;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
  s.connect(f).connect(master); s.start();
}

export function setOn(v) {
  on = v;
  if (!ctx) return;
  master.gain.setTargetAtTime(v ? duckLevel ?? 1 : 0, ctx.currentTime, 0.2);
  hissGain.gain.setTargetAtTime(v ? 0.012 : 0, ctx.currentTime, 0.2);
}

// ---------- the booth mic: studio-voice audio through an 80s broadcast chain ----------
let duckLevel = 1;
export function duck(down) {
  if (!ctx) return;
  duckLevel = down ? 0.45 : 1;
  master.gain.setTargetAtTime(on ? duckLevel : 0, ctx.currentTime, down ? 0.08 : 0.6);
}

function micChain(who) {
  // Narrow band like an old dynamic broadcast mic and the transmission behind it,
  // a presence bump, a little tube-style saturation, and heavy compression.
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = who === 'PAT' ? 170 : 220; hp.Q.value = 0.8;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4200; lp.Q.value = 0.9;
  const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = who === 'PAT' ? 180 : 260; body.gain.value = who === 'PAT' ? 3 : 1.5; body.Q.value = 1;
  const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 2000; presence.gain.value = 5; presence.Q.value = 1.1;
  const sat = ctx.createWaveShaper();
  const k = who === 'JOHN' ? 3.2 : 2; const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k); }
  sat.curve = curve; sat.oversample = '2x';
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -24; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
  const out = ctx.createGain(); out.gain.value = 0.9;
  hp.connect(lp).connect(body).connect(presence).connect(sat).connect(comp).connect(out).connect(ctx.destination);
  return hp;
}

/** Play encoded audio (mp3) through the booth mic. Resolves when finished. */
export async function playVoice(arrayBuffer, who, rate = 1) {
  if (!ctx) startCrowd();
  const buf = await ctx.decodeAudioData(arrayBuffer);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  src.connect(micChain(who));
  duck(true);
  return new Promise((resolve) => {
    current = src;
    src.onended = () => { duck(false); current = null; resolve(); };
    src.start();
  });
}
let current = null;
export function stopVoice() { try { current?.stop(); } catch {} }
export function pauseAll(p) { if (ctx) p ? ctx.suspend() : ctx.resume(); }
