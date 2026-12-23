/* MIDNIGHT FM — synthesized car audio (no external assets)
   Buses: engine | road | sfx   (music lives in music.js)
   All gains are ramped with setTargetAtTime to stay click-free. */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class CarAudio {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.engineRunning = false;
    this._rpm = 0;
  }

  /* ── lifecycle ─────────────────────────────────────────── */
  init() {
    if (this.ready) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: "interactive" });
    const c = this.ctx;

    this.master = c.createGain();
    this.master.gain.value = 0.9;
    // gentle limiter so stacked layers never clip
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 22;
    comp.ratio.value = 8;
    comp.attack.value = 0.004;
    comp.release.value = 0.24;
    this.master.connect(comp).connect(c.destination);

    this.busEngine = c.createGain(); this.busEngine.gain.value = 0; this.busEngine.connect(this.master);
    this.busRoad   = c.createGain(); this.busRoad.gain.value   = 0; this.busRoad.connect(this.master);
    this.busSfx    = c.createGain(); this.busSfx.gain.value    = 0.9; this.busSfx.connect(this.master);

    this._noiseBuf = this._makeNoise(2.4);
    this._buildEngine();
    this._buildRoad();
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state === "suspended") this.ctx.resume(); }
  get t() { return this.ctx.currentTime; }

  _makeNoise(sec) {
    const c = this.ctx, len = sec * c.sampleRate;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {          // pinkish noise
      const w = Math.random() * 2 - 1;
      last = (last + 0.04 * w) / 1.04;
      d[i] = last * 3.2 + w * 0.22;
    }
    return buf;
  }

  /* ── engine voice ──────────────────────────────────────── */
  _buildEngine() {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = 0.0001;

    const lp = c.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220; lp.Q.value = 0.8;

    // firing-frequency saw + a gritty detuned square an octave up
    const o1 = c.createOscillator(); o1.type = "sawtooth"; o1.frequency.value = 40;
    const o2 = c.createOscillator(); o2.type = "square";   o2.frequency.value = 80; o2.detune.value = 14;
    const oSub = c.createOscillator(); oSub.type = "sine"; oSub.frequency.value = 20;

    const g1 = c.createGain(); g1.gain.value = 0.50;
    const g2 = c.createGain(); g2.gain.value = 0.16;
    const g3 = c.createGain(); g3.gain.value = 0.62;

    // mechanical texture
    const nSrc = c.createBufferSource(); nSrc.buffer = this._noiseBuf; nSrc.loop = true;
    const nF = c.createBiquadFilter(); nF.type = "bandpass"; nF.frequency.value = 160; nF.Q.value = 1.4;
    const nG = c.createGain(); nG.gain.value = 0.05;

    // combustion wobble
    const lfo = c.createOscillator(); lfo.frequency.value = 9;
    const lfoG = c.createGain(); lfoG.gain.value = 0.10;
    lfo.connect(lfoG).connect(g.gain);

    o1.connect(g1).connect(lp);
    o2.connect(g2).connect(lp);
    oSub.connect(g3).connect(lp);
    nSrc.connect(nF).connect(nG).connect(lp);
    lp.connect(g).connect(this.busEngine);

    o1.start(); o2.start(); oSub.start(); nSrc.start(); lfo.start();

    this.eng = { g, lp, o1, o2, oSub, nF, nG, lfo };
  }

  /** rpm: current engine rpm (0 when off) */
  setRPM(rpm, load = 0) {
    if (!this.ready) return;
    this._rpm = rpm;
    const c = this.ctx, t = c.currentTime;
    const f = Math.max(14, rpm * 0.038);            // firing freq-ish
    this.eng.o1.frequency.setTargetAtTime(f, t, 0.06);
    this.eng.o2.frequency.setTargetAtTime(f * 2.02, t, 0.06);
    this.eng.oSub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    this.eng.lp.frequency.setTargetAtTime(150 + rpm * 0.32 + load * 500, t, 0.09);
    this.eng.nF.frequency.setTargetAtTime(110 + rpm * 0.09, t, 0.1);
    this.eng.nG.gain.setTargetAtTime(0.03 + load * 0.075, t, 0.12);
    this.eng.lfo.frequency.setTargetAtTime(6 + rpm / 900, t, 0.15);
    if (this.engineRunning) {
      const vol = 0.16 + load * 0.12 + Math.min(rpm / 6500, 1) * 0.10;
      this.eng.g.gain.setTargetAtTime(vol, t, 0.12);
    }
  }

  engineOn() {
    if (!this.ready || this.engineRunning) return;
    this.engineRunning = true;
    this.setRPM(this._rpm || 800, 0);
  }

  engineOff(fade = 1.4) {
    if (!this.ready) return;
    this.engineRunning = false;
    this.eng.g.gain.cancelScheduledValues(this.t);
    this.eng.g.gain.setTargetAtTime(0.0001, this.t, fade / 3);
    this.busEngine.gain.setTargetAtTime(1, this.t, 0.01); // stays, source gain handles fade
  }

  /* ── starter motor + ignition catch ────────────────────── */
  starter() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;

    // gear whine: rising saw with fast AM buzz
    const whine = c.createOscillator(); whine.type = "sawtooth";
    whine.frequency.setValueAtTime(70, t);
    whine.frequency.linearRampToValueAtTime(118, t + 0.75);
    const wg = c.createGain(); wg.gain.value = 0;
    wg.gain.setValueAtTime(0.0001, t);
    wg.gain.linearRampToValueAtTime(0.16, t + 0.06);
    wg.gain.setValueAtTime(0.16, t + 0.68);
    wg.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
    const am = c.createOscillator(); am.frequency.value = 26;
    const amG = c.createGain(); amG.gain.value = 0.09;
    am.connect(amG).connect(wg.gain);
    whine.connect(wg).connect(this.busSfx);
    whine.start(t); am.start(t); whine.stop(t + 0.9); am.stop(t + 0.9);

    // cranking thumps
    for (let i = 0; i < 6; i++) {
      const tt = t + 0.08 + i * 0.115;
      const o = c.createOscillator(); o.type = "sine";
      o.frequency.setValueAtTime(64, tt); o.frequency.exponentialRampToValueAtTime(38, tt + 0.09);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, tt);
      g.gain.linearRampToValueAtTime(0.22, tt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.11);
      o.connect(g).connect(this.busSfx); o.start(tt); o.stop(tt + 0.13);
    }

    // ignition catch: bright noise burst + falling pop
    const ct = t + 0.78;
    const n = c.createBufferSource(); n.buffer = this._noiseBuf;
    const nf = c.createBiquadFilter(); nf.type = "bandpass"; nf.frequency.setValueAtTime(900, ct);
    nf.frequency.exponentialRampToValueAtTime(160, ct + 0.28); nf.Q.value = 0.8;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.34, ct); ng.gain.exponentialRampToValueAtTime(0.0001, ct + 0.3);
    n.connect(nf).connect(ng).connect(this.busSfx); n.start(ct); n.stop(ct + 0.34);

    const po = c.createOscillator(); po.type = "triangle";
    po.frequency.setValueAtTime(190, ct); po.frequency.exponentialRampToValueAtTime(48, ct + 0.22);
    const pg = c.createGain();
    pg.gain.setValueAtTime(0.4, ct); pg.gain.exponentialRampToValueAtTime(0.0001, ct + 0.26);
    po.connect(pg).connect(this.busSfx); po.start(ct); po.stop(ct + 0.3);
  }

  /** abrupt ignition cut when switching engine off */
  ignitionCut() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = "sawtooth";
    o.frequency.setValueAtTime(Math.max(30, this._rpm * 0.036), t);
    o.frequency.exponentialRampToValueAtTime(16, t + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.2, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 420;
    o.connect(f).connect(g).connect(this.busSfx); o.start(t); o.stop(t + 0.6);
  }

  /* ── road / wind bed ───────────────────────────────────── */
  _buildRoad() {
    const c = this.ctx;

    // wind: highpassed noise, opens up with speed
    const wind = c.createBufferSource(); wind.buffer = this._noiseBuf; wind.loop = true;
    const wf = c.createBiquadFilter(); wf.type = "bandpass"; wf.frequency.value = 480; wf.Q.value = 0.45;
    const wg = c.createGain(); wg.gain.value = 0.0001;
    wind.connect(wf).connect(wg).connect(this.busRoad);

    // tyre hum: low bandpass drone whose pitch tracks speed
    const hum = c.createBufferSource(); hum.buffer = this._noiseBuf; hum.loop = true;
    const hf = c.createBiquadFilter(); hf.type = "lowpass"; hf.frequency.value = 130;
    const hg = c.createGain(); hg.gain.value = 0.0001;
    hum.connect(hf).connect(hg).connect(this.busRoad);

    wind.start(); hum.start();
    this.road = { wf, wg, hf, hg };
  }

  /** speed in km/h, fan 0..1 modulates cabin air noise */
  setSpeed(kmh) {
    if (!this.ready) return;
    const c = this.ctx, k = Math.min(kmh / 130, 1.25), t = c.currentTime;
    const fan = this.fanF ?? 0.3;
    this.road.wf.frequency.setTargetAtTime(320 + k * 700, t, 0.2);
    this.road.wg.gain.setTargetAtTime(k * 0.075 + fan * 0.028, t, 0.25);
    this.road.hf.frequency.setTargetAtTime(70 + k * 90, t, 0.2);
    this.road.hg.gain.setTargetAtTime((k * 0.16) * (0.55 + fan * 0.45), t, 0.25);
  }

  setFan(f) { this.fanF = clamp(f, 0, 1); }

  roadOn()   { if (this.ready) this.busRoad.gain.setTargetAtTime(1, this.t, 0.4); }
  roadOff(fade = 1.6) { if (this.ready) this.busRoad.gain.setTargetAtTime(0.0001, this.t, fade / 3); }

  /* ── one-shots ─────────────────────────────────────────── */
  horn() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    [400, 505].forEach((fr, i) => {
      const o = c.createOscillator(); o.type = "square"; o.frequency.value = fr;
      o.detune.value = i ? -6 : 6;
      const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 2400;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(i ? 0.10 : 0.13, t + 0.015);
      g.gain.setValueAtTime(i ? 0.10 : 0.13, t + 0.33);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      o.connect(f).connect(g).connect(this.busSfx); o.start(t); o.stop(t + 0.46);
    });
  }

  click(high = false) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = "square";
    o.frequency.setValueAtTime(high ? 2100 : 1500, t);
    o.frequency.exponentialRampToValueAtTime(high ? 1400 : 900, t + 0.03);
    const g = c.createGain();
    g.gain.setValueAtTime(0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    o.connect(g).connect(this.busSfx); o.start(t); o.stop(t + 0.05);
  }

  thunk() { // heavier relay/switch sound
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = "sine";
    o.frequency.setValueAtTime(210, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.06);
    const g = c.createGain();
    g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g).connect(this.busSfx); o.start(t); o.stop(t + 0.1);
  }
}
