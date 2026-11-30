// Sound effects, all synthesised with WebAudio (no asset files, no network). The context is built
// lazily by unlock(), which main.js calls from the first key press or click (browsers keep audio
// silent until then). Before that, or where WebAudio does not exist (headless, old browsers), every
// call is a quiet no-op: nothing here ever throws.
//
//   const audio = createAudio();
//   audio.unlock();            // on a user gesture; safe to call again and again
//   audio.play(SFX.fire);      // by name; unknown names and a locked/muted state do nothing
//   audio.toggleMute();        // -> the new muted state
//   audio.setVolume(0.5);      // 0..1 master level
import { AUDIO } from './config.js';

export const SFX = Object.freeze({
  fire: 'fire',
  hit: 'hit',
  splash: 'splash',
  sink: 'sink',
  hurt: 'hurt',
  trade: 'trade',
  win: 'win',
  lose: 'lose',
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/** A note: pitch `from` Hz gliding to `to` Hz over `length` s, starting `delay` s from now. */
const note = (from, to, length, type, gain, delay = 0) => ({ from, to, length, type, gain, delay });
/** A burst of noise through a filter whose cutoff glides from `from` Hz to `to` Hz. */
const burst = (from, to, length, filter, gain, delay = 0) => ({ noise: true, from, to, length, filter, gain, delay });

/** Each effect is a list of layers; they start together (plus their own delay) and fade by themselves. */
const RECIPES = {
  fire: [burst(1800, 200, 0.45, 'lowpass', 0.9), note(150, 40, 0.35, 'sine', 0.9)],
  hit: [burst(2400, 400, 0.25, 'bandpass', 0.7), note(220, 70, 0.2, 'square', 0.35)],
  splash: [burst(1200, 3000, 0.35, 'bandpass', 0.35), burst(600, 200, 0.2, 'lowpass', 0.2, 0.05)],
  sink: [burst(900, 80, 1.1, 'lowpass', 0.6), note(180, 35, 1.1, 'sawtooth', 0.35), note(110, 30, 0.9, 'sine', 0.5, 0.15)],
  hurt: [burst(1500, 150, 0.4, 'lowpass', 0.8), note(120, 45, 0.3, 'square', 0.4)],
  trade: [note(1318, 1318, 0.09, 'triangle', 0.4), note(1760, 1760, 0.22, 'triangle', 0.4, 0.07)],
  win: [523, 659, 784, 1046].map((hz, index) => note(hz, hz, index === 3 ? 0.7 : 0.18, 'triangle', 0.45, index * 0.15)),
  lose: [330, 262, 196, 131].map((hz, index) => note(hz, hz * 0.97, index === 3 ? 0.9 : 0.3, 'sawtooth', 0.3, index * 0.3)),
};

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let unavailable = false;
  let muted = false;
  let volume = AUDIO.volume;
  const lastPlayed = {};

  const level = () => (muted ? 0 : volume);

  function applyLevel() {
    if (master) master.gain.value = level();
  }

  function build() {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) throw new Error('no WebAudio');
    ctx = new Context();
    master = ctx.createGain();
    master.connect(ctx.destination);
    // One second of white noise, reused by every burst.
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const samples = noise.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
    applyLevel();
  }

  /** Builds the context on first call (and wakes a suspended one). Returns whether sound is possible. */
  function unlock() {
    if (unavailable) return false;
    try {
      if (!ctx) build();
      // Some older browsers return nothing from resume(): wrap it so that never reads as "unavailable".
      if (ctx.state === 'suspended') Promise.resolve(ctx.resume()).catch(() => {});
      return true;
    } catch {
      unavailable = true;
      ctx = null;
      return false;
    }
  }

  function voice(layer) {
    const start = ctx.currentTime + layer.delay;
    const end = start + layer.length;
    const gain = ctx.createGain();
    // A 5 ms attack avoids clicks; the tail is exponential (it cannot reach exactly 0).
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(layer.gain, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    gain.connect(master);

    let source;
    let pitch;
    if (layer.noise) {
      source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter;
      pitch = filter.frequency;
      source.connect(filter);
      filter.connect(gain);
    } else {
      source = ctx.createOscillator();
      source.type = layer.type;
      pitch = source.frequency;
      source.connect(gain);
    }
    pitch.setValueAtTime(layer.from, start);
    pitch.exponentialRampToValueAtTime(Math.max(1, layer.to), end);
    source.start(start);
    source.stop(end + 0.02);
  }

  /** Plays an effect by SFX name. Repeats of one effect within MIN_GAP seconds are dropped (a broadside's three splashes sound as one). */
  function play(name) {
    const recipe = RECIPES[name];
    if (!recipe || muted || !ctx || unavailable) return false;
    try {
      const now = ctx.currentTime;
      if (now - (lastPlayed[name] ?? -1) < AUDIO.minGap) return false;
      lastPlayed[name] = now;
      for (const layer of recipe) voice(layer);
      return true;
    } catch {
      return false;
    }
  }

  return {
    unlock,
    play,
    isMuted: () => muted,
    setMuted(value) {
      muted = Boolean(value);
      applyLevel();
      return muted;
    },
    toggleMute() {
      return this.setMuted(!muted);
    },
    getVolume: () => volume,
    setVolume(value) {
      volume = clamp(Number(value) || 0, 0, 1);
      applyLevel();
      return volume;
    },
    /** True once a context exists, i.e. unlock() succeeded. */
    isReady: () => ctx !== null,
  };
}
