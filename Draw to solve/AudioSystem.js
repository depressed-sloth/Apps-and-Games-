/**
 * AudioSystem.js
 * ─────────────────────────────────────────────────────────────────
 * Fully procedural audio — zero external files.
 * Every sound is synthesised with Web Audio API oscillators,
 * buffers, filters, and gain envelopes.
 *
 * SIGNAL CHAIN
 *   source node(s)
 *     → BiquadFilter (per-sound)
 *     → GainNode     (per-sound envelope)
 *     → masterGain   (volume control)
 *     → DynamicsCompressor
 *     → AudioContext.destination
 *
 * Subscribes to the EventEmitter bus — no other system depends on it.
 *
 * BOOTSTRAPPING
 *   AudioContext must be created inside a user-gesture handler
 *   (browser security policy). Call bootstrap() on first
 *   touch/click. Subsequent calls are safe no-ops.
 * ─────────────────────────────────────────────────────────────────
 */
window.AudioSystem = class AudioSystem {

  constructor(bus) {
    this.bus      = bus;
    this.ctx      = null;
    this.master   = null;
    this.comp     = null;
    this.muted    = false;
    this._vol     = 0.72;

    // Drawing noise source (looping while pen is down)
    this._drawSrc   = null;
    this._drawGain  = null;
    this._drawing   = false;

    // Shared 2-second white noise buffer
    this._noise = null;

    this._bind();
  }

  // ─── Bootstrap ───────────────────────────────────────────────
  bootstrap() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const AC   = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx   = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._vol;
      this.comp   = this.ctx.createDynamicsCompressor();
      this.comp.threshold.value = -20;
      this.comp.ratio.value     = 7;
      this.comp.attack.value    = 0.003;
      this.comp.release.value   = 0.15;
      this.master.connect(this.comp);
      this.comp.connect(this.ctx.destination);
      this._noise = this._buildNoise(2.0);
    } catch (e) {
      console.warn('[AudioSystem] Web Audio unavailable:', e);
    }
  }

  // ─── Bus wiring ──────────────────────────────────────────────
  _bind() {
    const b = this.bus;
    const E = window.EVENTS;
    b.on(E.DRAW_BEGIN,        ()  => this._onDrawBegin());
    b.on(E.DRAW_END,          ()  => this._onDrawEnd());
    b.on(E.ERASE_HIT,         ()  => this.playErase());
    b.on(E.INK_EMPTY,         ()  => this.playInkEmpty());
    b.on(E.PHYSICS_COLLISION, (d) => this.playCollision(d.speed));
    b.on(E.GLITCH_START,      (d) => this._onGlitchStart(d));
    b.on(E.REWIND_START,      ()  => this.playRewind());
    b.on(E.BALL_IN_GOAL,      ()  => this.playWin());
    b.on(E.LEVEL_FAIL,        ()  => this.playFail());
    b.on(E.LEVEL_START,       ()  => this.playLevelStart());
    b.on(E.AI_MESSAGE,        ()  => this.playAISpeak());
    b.on(E.UI_PAUSE,          ()  => this._duck(0.22));
    b.on(E.UI_RESUME,         ()  => this._duck(1.0));
    b.on(E.UI_SOUND_TOGGLE,   (d) => this.setMuted(d.muted));
  }

  // ─── Helpers ─────────────────────────────────────────────────
  get _t()  { return this.ctx?.currentTime ?? 0; }
  _ok()     { return !!this.ctx && !this.muted; }

  setVolume(v) {
    this._vol = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.setTargetAtTime(this._vol, this._t, 0.05);
  }

  setMuted(v) {
    this.muted = v;
    if (this.master) {
      this.master.gain.setTargetAtTime(v ? 0 : this._vol, this._t, 0.06);
    }
  }

  _duck(target) {
    if (!this.master) return;
    this.master.gain.setTargetAtTime(this._vol * target, this._t, 0.08);
  }

  /** Wire an arbitrary node chain and connect the last to master. */
  _chain(...nodes) {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    nodes[nodes.length - 1].connect(this.master);
    return nodes;
  }

  // ─── Noise buffer ─────────────────────────────────────────────
  _buildNoise(durationS) {
    const sr  = this.ctx.sampleRate;
    const len = Math.ceil(sr * durationS);
    const buf = this.ctx.createBuffer(1, len, sr);
    const d   = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _noiseSrc() {
    if (!this._noise) return null;
    const src    = this.ctx.createBufferSource();
    src.buffer   = this._noise;
    return src;
  }

  // ═══════════════════════════════════════════════════════════════
  //  DRAW — looping noise while pen is down
  // ═══════════════════════════════════════════════════════════════
  _onDrawBegin() {
    this.bootstrap();
    if (!this._ok() || this._drawing) return;
    this._drawing = true;

    try {
      const src  = this._noiseSrc(); if (!src) return;
      src.loop   = true;
      const bpf  = this.ctx.createBiquadFilter();
      bpf.type   = 'bandpass';
      bpf.frequency.value = 1400;
      bpf.Q.value         = 2.5;
      const g    = this.ctx.createGain();
      g.gain.setValueAtTime(0, this._t);
      g.gain.linearRampToValueAtTime(0.055, this._t + 0.035);
      this._chain(src, bpf, g);
      src.start();
      this._drawSrc  = src;
      this._drawGain = g;
    } catch (e) {}
  }

  _onDrawEnd() {
    this._drawing = false;
    if (!this.ctx) return;
    try {
      if (this._drawGain) {
        this._drawGain.gain.setTargetAtTime(0, this._t, 0.035);
      }
      const src = this._drawSrc;
      this._drawSrc = null; this._drawGain = null;
      if (src) setTimeout(() => { try { src.stop(); } catch {} }, 250);

      // Soft "place" click
      const osc  = this.ctx.createOscillator();
      osc.type   = 'sine';
      osc.frequency.value = 860;
      const g    = this.ctx.createGain();
      g.gain.setValueAtTime(0.13, this._t);
      g.gain.exponentialRampToValueAtTime(0.001, this._t + 0.065);
      this._chain(osc, g);
      osc.start(); osc.stop(this._t + 0.07);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  ERASE — sawtooth descend
  // ═══════════════════════════════════════════════════════════════
  playErase() {
    this.bootstrap(); if (!this._ok()) return;
    try {
      const t  = this._t;
      const osc = this.ctx.createOscillator();
      osc.type  = 'sawtooth';
      osc.frequency.setValueAtTime(700, t);
      osc.frequency.exponentialRampToValueAtTime(180, t + 0.09);
      const g   = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      this._chain(osc, g);
      osc.start(t); osc.stop(t + 0.12);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  INK EMPTY — dry scratch + low beep
  // ═══════════════════════════════════════════════════════════════
  playInkEmpty() {
    this.bootstrap(); if (!this._ok()) return;
    try {
      const t   = this._t;
      const src = this._noiseSrc(); if (!src) return;
      const lpf = this.ctx.createBiquadFilter();
      lpf.type  = 'highpass'; lpf.frequency.value = 3000;
      const g   = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      this._chain(src, lpf, g);
      src.start(t); src.stop(t + 0.12);

      const osc  = this.ctx.createOscillator();
      osc.type   = 'square'; osc.frequency.value = 200;
      const g2   = this.ctx.createGain();
      g2.gain.setValueAtTime(0.07, t + 0.05);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      this._chain(osc, g2);
      osc.start(t + 0.05); osc.stop(t + 0.22);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  COLLISION — sine burst, pitch = impact speed
  // ═══════════════════════════════════════════════════════════════
  playCollision(speed = 5) {
    this.bootstrap(); if (!this._ok()) return;
    const vol = Math.min(speed / 14, 1) * 0.26;
    if (vol < 0.03) return;
    try {
      const t    = this._t;
      const freq = 90 + Math.min(speed, 20) * 16;
      const dur  = 0.04 + Math.min(speed, 10) * 0.007;

      const osc  = this.ctx.createOscillator();
      osc.type   = 'sine';
      osc.frequency.setValueAtTime(freq * 2.2, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + dur);
      const g    = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.06);
      this._chain(osc, g);
      osc.start(t); osc.stop(t + dur + 0.08);

      // Noise texture layer
      const src  = this._noiseSrc(); if (!src) return;
      const lpf  = this.ctx.createBiquadFilter();
      lpf.type   = 'lowpass'; lpf.frequency.value = 2800;
      const gn   = this.ctx.createGain();
      gn.gain.setValueAtTime(vol * 0.35, t);
      gn.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.6);
      this._chain(src, lpf, gn);
      src.start(t); src.stop(t + dur * 0.65);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  REWIND — falling pitch sweep
  // ═══════════════════════════════════════════════════════════════
  playRewind() {
    this.bootstrap(); if (!this._ok()) return;
    try {
      const t   = this._t;
      const osc = this.ctx.createOscillator();
      osc.type  = 'sawtooth';
      osc.frequency.setValueAtTime(2000, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.5);
      const lpf  = this.ctx.createBiquadFilter();
      lpf.type   = 'lowpass';
      lpf.frequency.setValueAtTime(5000, t);
      lpf.frequency.exponentialRampToValueAtTime(250, t + 0.5);
      const g    = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.17, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.56);
      this._chain(osc, lpf, g);
      osc.start(t); osc.stop(t + 0.6);

      const src  = this._noiseSrc(); if (!src) return;
      const lpf2 = this.ctx.createBiquadFilter();
      lpf2.type  = 'lowpass'; lpf2.frequency.value = 500;
      const g2   = this.ctx.createGain();
      g2.gain.setValueAtTime(0.12, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      this._chain(src, lpf2, g2);
      src.start(t); src.stop(t + 0.32);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  WIN — ascending C-major arpeggio + shimmer
  // ═══════════════════════════════════════════════════════════════
  playWin() {
    this.bootstrap(); if (!this._ok()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];  // C5 E5 G5 C6
    const t0    = this._t;
    try {
      notes.forEach((freq, i) => {
        const t    = t0 + i * 0.11;
        const osc  = this.ctx.createOscillator();
        osc.type   = 'triangle'; osc.frequency.value = freq;
        const g    = this.ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.21, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        this._chain(osc, g);
        osc.start(t); osc.stop(t + 0.7);
      });
      // High shimmer
      const ts   = t0 + 0.44;
      const osc2 = this.ctx.createOscillator();
      osc2.type  = 'sine';
      osc2.frequency.setValueAtTime(2093, ts);
      osc2.frequency.linearRampToValueAtTime(4186, ts + 0.8);
      const g2   = this.ctx.createGain();
      g2.gain.setValueAtTime(0.07, ts);
      g2.gain.exponentialRampToValueAtTime(0.001, ts + 0.9);
      this._chain(osc2, g2);
      osc2.start(ts); osc2.stop(ts + 0.95);
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  FAIL — descending minor
  // ═══════════════════════════════════════════════════════════════
  playFail() {
    this.bootstrap(); if (!this._ok()) return;
    const freqs = [392, 311.13, 261.63];
    const t0    = this._t;
    try {
      freqs.forEach((freq, i) => {
        const t   = t0 + i * 0.18;
        const osc = this.ctx.createOscillator();
        osc.type  = 'sawtooth'; osc.frequency.value = freq;
        const lpf = this.ctx.createBiquadFilter();
        lpf.type  = 'lowpass'; lpf.frequency.value = 900;
        const g   = this.ctx.createGain();
        g.gain.setValueAtTime(0.17, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
        this._chain(osc, lpf, g);
        osc.start(t); osc.stop(t + 0.42);
      });
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  LEVEL START — two-note ready cue
  // ═══════════════════════════════════════════════════════════════
  playLevelStart() {
    this.bootstrap(); if (!this._ok()) return;
    const t0 = this._t;
    try {
      [261.63, 329.63].forEach((freq, i) => {
        const t   = t0 + i * 0.14;
        const osc = this.ctx.createOscillator();
        osc.type  = 'sine'; osc.frequency.value = freq;
        const g   = this.ctx.createGain();
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        this._chain(osc, g);
        osc.start(t); osc.stop(t + 0.25);
      });
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  AI SPEAK — robotic square-wave blips
  // ═══════════════════════════════════════════════════════════════
  playAISpeak() {
    this.bootstrap(); if (!this._ok()) return;
    const t0 = this._t;
    try {
      for (let i = 0; i < 5; i++) {
        const t    = t0 + i * 0.065;
        const freq = 280 + Math.random() * 480;
        const osc  = this.ctx.createOscillator();
        osc.type   = 'square'; osc.frequency.value = freq;
        const bpf  = this.ctx.createBiquadFilter();
        bpf.type   = 'bandpass'; bpf.frequency.value = freq; bpf.Q.value = 6;
        const g    = this.ctx.createGain();
        g.gain.setValueAtTime(0.055, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        this._chain(osc, bpf, g);
        osc.start(t); osc.stop(t + 0.05);
      }
    } catch (e) {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  GLITCH — type-specific sounds
  // ═══════════════════════════════════════════════════════════════
  _onGlitchStart({ type }) {
    this.bootstrap(); if (!this._ok()) return;
    const fn = {
      gravity_flip:     () => this._sndGravityFlip(),
      time_slow:        () => this._sndTimeSlow(),
      time_fast:        () => this._sndTimeFast(),
      object_vanish:    () => this._sndVanish(),
      collision_off:    () => this._sndPhase(),
      ai_delete_oldest: () => this._sndAIDelete(),
    }[type];
    if (fn) { try { fn(); } catch (e) {} }
    else      { try { this._sndGenericGlitch(); } catch (e) {} }
  }

  _sndGenericGlitch() {
    const t   = this._t;
    const src = this._noiseSrc(); if (!src) return;
    const hpf = this.ctx.createBiquadFilter();
    hpf.type  = 'highpass'; hpf.frequency.value = 4000;
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    this._chain(src, hpf, g);
    src.start(t); src.stop(t + 0.18);
  }

  _sndGravityFlip() {
    const t   = this._t;
    const osc = this.ctx.createOscillator();
    osc.type  = 'sawtooth';
    osc.frequency.setValueAtTime(40, t);
    osc.frequency.exponentialRampToValueAtTime(700, t + 0.4);
    const bpf = this.ctx.createBiquadFilter();
    bpf.type  = 'bandpass'; bpf.frequency.value = 300; bpf.Q.value = 0.6;
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
    this._chain(osc, bpf, g);
    osc.start(t); osc.stop(t + 0.5);
  }

  _sndTimeSlow() {
    const t   = this._t;
    const osc = this.ctx.createOscillator();
    osc.type  = 'sine';
    osc.frequency.setValueAtTime(900, t);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.9);
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    this._chain(osc, g);
    osc.start(t); osc.stop(t + 1.05);
  }

  _sndTimeFast() {
    const t   = this._t;
    const osc = this.ctx.createOscillator();
    osc.type  = 'sine';
    osc.frequency.setValueAtTime(180, t);
    osc.frequency.exponentialRampToValueAtTime(2400, t + 0.28);
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    this._chain(osc, g);
    osc.start(t); osc.stop(t + 0.36);
  }

  _sndVanish() {
    const t   = this._t;
    const osc = this.ctx.createOscillator();
    osc.type  = 'sine';
    osc.frequency.setValueAtTime(3200, t);
    osc.frequency.exponentialRampToValueAtTime(7000, t + 0.07);
    osc.frequency.exponentialRampToValueAtTime(900,  t + 0.22);
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    this._chain(osc, g);
    osc.start(t); osc.stop(t + 0.3);
  }

  _sndPhase() {
    const t = this._t;
    for (const freq of [440, 446.6]) {
      const osc = this.ctx.createOscillator();
      osc.type  = 'sine'; osc.frequency.value = freq;
      const g   = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
      this._chain(osc, g);
      osc.start(t); osc.stop(t + 0.58);
    }
  }

  _sndAIDelete() {
    const t   = this._t;
    const src = this._noiseSrc(); if (!src) return;
    const hpf = this.ctx.createBiquadFilter();
    hpf.type  = 'highpass'; hpf.frequency.value = 2000;
    const g   = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.linearRampToValueAtTime(0, t + 0.13);
    this._chain(src, hpf, g);
    src.start(t); src.stop(t + 0.15);

    const osc  = this.ctx.createOscillator();
    osc.type   = 'square'; osc.frequency.value = 920;
    const g2   = this.ctx.createGain();
    g2.gain.setValueAtTime(0.1, t + 0.1);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    this._chain(osc, g2);
    osc.start(t + 0.1); osc.stop(t + 0.27);
  }
};
