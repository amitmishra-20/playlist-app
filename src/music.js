/* MIDNIGHT FM — generative in-dash radio
   Five hand-programmed synthwave instrumentals, sequenced live
   on the shared AudioContext. No audio files anywhere. */

import { ART } from "./art.js";

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

/* chord shapes (semitone stacks above root) */
const MIN7 = [0, 3, 7, 10], MAJ7 = [0, 4, 7, 11], MAJ = [0, 4, 7], SUS = [0, 5, 7, 10];

const TRACKS = [
  {
    title: "NEON COASTLINE", artist: "VHS ROMANCE", hue: 32,
    bpm: 92, bars: 8, loops: 3, root: 45, // A1
    chords: [MIN7, MAJ7, MAJ7, MAJ], roots: [57, 53, 48, 55],
    bass: [0, null, 0, null, 12, null, 0, null],          // per 8th
    arp: [0, 1, 2, 3, 2, 3, 1, 2],                        // per 8th, chord-tone idx
    arpWave: "triangle", drive: false, swing: 0.06,
    drums: "sparse",
  },
  {
    title: "CHROME SUNSET", artist: "PALM COURT DRIVE", hue: 200,
    bpm: 104, bars: 8, loops: 3, root: 48, // C2
    chords: [MAJ7, SUS, MAJ, MAJ7], roots: [48, 58, 55, 53],
    bass: [0, 0, null, 0, null, 12, null, 7],
    arp: [0, 2, 1, 3, 2, 1, 3, 2], arpWave: "square", drive: true, swing: 0,
    drums: "standard",
  },
  {
    title: "NIGHT CIRCUIT", artist: "GRID RUNNER", hue: 168,
    bpm: 118, bars: 8, loops: 3, root: 40, // E2
    chords: [MIN7, MIN7, MAJ, MAJ7], roots: [52, 52, 55, 50],
    bass: [0, 0, 12, 0, 0, 12, 0, 10],
    arp: [0, 1, 2, 1, 0, 2, 1, 3], arpWave: "sawtooth", drive: true, swing: 0,
    drums: "four",
  },
  {
    title: "STATIC LOVE", artist: "ANALOG HEARTS", hue: 330,
    bpm: 84, bars: 8, loops: 3, root: 42, // F#2
    chords: [MIN7, MAJ7, MIN7, SUS], roots: [54, 49, 57, 52],
    bass: [0, null, null, null, 0, null, 12, null],
    arp: [0, 2, 3, 2, 0, 1, 2, 3], arpWave: "sine", drive: false, swing: 0.09,
    drums: "halftime",
  },
  {
    title: "OVERPASS '84", artist: "REDLINE KIDS", hue: 12,
    bpm: 126, bars: 8, loops: 3, root: 38, // D2
    chords: [MIN7, MAJ7, MIN7, MAJ], roots: [50, 57, 55, 53],
    bass: [0, 0, 0, 12, 0, 0, 10, 12],
    arp: [0, 1, 2, 3, 0, 2, 3, 1], arpWave: "square", drive: true, swing: 0,
    drums: "four",
  },
];

export class MusicPlayer {
  constructor(carAudio) {
    this.car = carAudio;
    this.tracks = TRACKS;
    this.idx = 0;
    this.playing = false;
    this.volume = 0.72;
    this._step = 0;            // absolute 16th step since track start
    this._nextTime = 0;
    this._timer = null;

    const c = carAudio.ctx;
    this.bus = c.createGain();
    this.bus.gain.value = Math.pow(this.volume, 2) * 0.95;
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 64;
    this.analyser.smoothingTimeConstant = 0.72;
    this.bus.connect(this.analyser);
    this.analyser.connect(carAudio.master);   // share the limiter

    // dotted-eighth echo for plucks
    this.echo = c.createDelay(1);
    this.echo.delayTime.value = 0.27;
    const fb = c.createGain(); fb.gain.value = 0.34;
    const wet = c.createGain(); wet.gain.value = 0.20;
    this.echo.connect(fb).connect(this.echo);
    this.echo.connect(wet).connect(this.bus);
  }

  get track() { return this.tracks[this.idx]; }
  get spb() { return 60 / this.track.bpm; }
  get totalSteps() { return this.track.bars * 4 * 4 * this.track.loops; } // 16ths × bars × loops

  /* ── transport ─────────────────────────────────────────── */
  play() {
    if (this.playing || !this.car.ready) return;
    this.playing = true;
    this._nextTime = this.car.t + 0.06;
    this._timer = setInterval(() => this._tick(), 25);
  }

  pause() {
    this.playing = false;
    clearInterval(this._timer);
    this._padRelease();
  }

  toggle() { this.playing ? this.pause() : this.play(); }

  next(auto = false) {
    const wasPlaying = this.playing || auto;
    this.pause();
    this.idx = (this.idx + 1) % this.tracks.length;
    this._step = 0;
    if (wasPlaying) this.play();
    return false; // consumed by caller for UI refresh
  }

  prev() {
    const wasPlaying = this.playing;
    this.pause();
    this.idx = (this.idx - 1 + this.tracks.length) % this.tracks.length;
    this._step = 0;
    if (wasPlaying) this.play();
  }

  playIndex(i) {
    if (i === this.idx) return;
    const wasPlaying = this.playing;
    this.pause();
    this.idx = i % this.tracks.length;
    this._step = 0;
    if (wasPlaying) this.play();
  }

  seek(frac) { this._step = Math.floor(frac * this.totalSteps); }

  setVolume(v) {
    this.volume = v;
    if (this.car.ready) this.bus.gain.setTargetAtTime(Math.pow(v, 2) * 0.95, this.car.t, 0.04);
  }

  /* position 0..1 within the full "song" */
  get position() {
    return (this._step % this.totalSteps) / this.totalSteps;
  }
  get elapsedSec() {
    return (this._step % this.totalSteps) * (this.spb / 4);
  }
  get durationSec() { return this.totalSteps * (this.spb / 4); }

  /* ── scheduler ─────────────────────────────────────────── */
  _tick() {
    const LOOKAHEAD = 0.14;
    while (this._nextTime < this.car.t + LOOKAHEAD) {
      this._scheduleStep(this._step, this._nextTime);
      const sw = this._step % 2 ? this.track.swing : 0;
      this._nextTime += (this.spb / 4) + (this._step % 2 ? -sw : sw) * (this.spb / 4);
      this._step++;
      if (this._step >= this.totalSteps) {        // song over → radio rolls on
        this._step = 0;
        this.pause();
        this.idx = (this.idx + 1) % this.tracks.length;
        this.ontrackchange?.();
        this.play();
      }
    }
  }

  _scheduleStep(step, t) {
    const T = this.track;
    const s16 = step % 16;                 // step inside the bar
    const bar = Math.floor(step / 16) % T.bars;
    const ci = bar % T.roots.length;       // chord index
    const root = T.roots[ci];
    const shape = T.chords[ci];

    /* drums */
    switch (T.drums) {
      case "sparse":
        if (s16 === 0 || s16 === 10) this._kick(t, 0.7);
        if (s16 === 8) this._snare(t, 0.30);
        if (s16 % 4 === 2) this._hat(t, s16 === 6);
        break;
      case "halftime":
        if (s16 === 0 || s16 === 7) this._kick(t, 0.85);
        if (s16 === 8) this._snare(t, 0.34);
        if (s16 % 2 === 0) this._hat(t, false, 0.06);
        break;
      case "standard":
        if (s16 === 0 || s16 === 6 || s16 === 10) this._kick(t, 0.9);
        if (s16 === 4 || s16 === 12) this._snare(t, 0.36);
        if (s16 % 2 === 0) this._hat(t, s16 === 14);
        break;
      case "four":
        if (s16 % 4 === 0) this._kick(t, 1);
        if (s16 === 4 || s16 === 12) this._snare(t, 0.34);
        this._hat(t, s16 % 4 === 2, s16 % 2 ? 0.07 : 0.11);
        break;
    }

    /* bass — 8th-note grid */
    if (s16 % 2 === 0) {
      const bi = T.bass[(s16 / 2) % T.bass.length];
      if (bi !== null && bi !== undefined) this._bass(t, root + bi, T.drive ? 0.26 : 0.22);
    }

    /* pads — one chord per bar, voiced around C4 */
    if (s16 === 0 && bar % 2 === 0) {
      const notes = shape.map((iv, k) => root + 12 + iv + (k === 3 ? 0 : 0));
      this._pad(t, notes.slice(0, 3 + 1), this.spb * 8);
    }

    /* arp/pluck — 8ths, chord tones up high */
    if (s16 % 2 === 0) {
      const ai = T.arp[(s16 / 2) % T.arp.length];
      const oct = bar >= 4 ? 24 : 12;                    // lift in second half
      this._pluck(t, root + oct + shape[ai % shape.length] + (ai > 3 ? 12 : 0), T.arpWave, 0.09);
    }
  }

  _padRelease() {
    // let hanging pads fade instead of stopping dead
    for (const g of this._hangingPads ?? []) g.gain.setTargetAtTime(0.0001, this.car.t, 0.3);
    this._hangingPads = [];
  }

  /* ── voices ────────────────────────────────────────────── */
  _kick(t, vel) {
    const c = this.car.ctx;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.11);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.75 * vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.26);
  }

  _snare(t, vel) {
    const c = this.car.ctx;
    const n = c.createBufferSource(); n.buffer = this.car._noiseBuf;
    n.playbackRate.value = 1.4;
    const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1900; f.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    n.connect(f).connect(g).connect(this.bus); n.start(t); n.stop(t + 0.2);
    const o = c.createOscillator(); o.type = "triangle"; o.frequency.value = 185;
    const og = c.createGain(); og.gain.setValueAtTime(vel * 0.5, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(og).connect(this.bus); o.start(t); o.stop(t + 0.1);
  }

  _hat(t, open, vel = 0.1) {
    const c = this.car.ctx;
    const n = c.createBufferSource(); n.buffer = this.car._noiseBuf;
    n.playbackRate.value = 2.2;
    const f = c.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 7800;
    const g = c.createGain();
    g.gain.setValueAtTime(open ? vel * 1.5 : vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.19 : 0.05));
    n.connect(f).connect(g).connect(this.bus); n.start(t); n.stop(t + 0.22);
  }

  _bass(t, note, vel) {
    const c = this.car.ctx;
    const o = c.createOscillator(); o.type = "sawtooth";
    o.frequency.value = midi(note);
    const sub = c.createOscillator(); sub.type = "sine";
    sub.frequency.value = midi(note - 12);
    const f = c.createBiquadFilter(); f.type = "lowpass";
    f.frequency.setValueAtTime(1100, t);
    f.frequency.exponentialRampToValueAtTime(240, t + 0.16);
    f.Q.value = 4;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
    o.connect(f); sub.connect(f); f.connect(g).connect(this.bus);
    o.start(t); sub.start(t); o.stop(t + 0.23); sub.stop(t + 0.23);
  }

  _pad(t, notes, len) {
    const c = this.car.ctx;
    this._hangingPads = [];
    const f = c.createBiquadFilter(); f.type = "lowpass";
    f.frequency.setValueAtTime(700, t);
    f.frequency.linearRampToValueAtTime(1600, t + len * 0.4);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.9);
    g.gain.setTargetAtTime(0.0001, t + len * 0.75, 0.6);
    f.connect(g).connect(this.bus);
    for (const n of notes) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator(); o.type = "sawtooth";
        o.frequency.value = midi(n); o.detune.value = det;
        o.connect(f); o.start(t); o.stop(t + len + 2);
      }
    }
    this._hangingPads.push(g);
  }

  _pluck(t, note, wave, vel) {
    const c = this.car.ctx;
    const o = c.createOscillator(); o.type = wave;
    o.frequency.value = midi(note);
    const f = c.createBiquadFilter(); f.type = "lowpass";
    f.frequency.setValueAtTime(3400, t);
    f.frequency.exponentialRampToValueAtTime(650, t + 0.13);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(f).connect(g);
    g.connect(this.bus); g.connect(this.echo);
    o.start(t); o.stop(t + 0.2);
  }
}

export function trackArt(i) { return ART[i % ART.length]; }
