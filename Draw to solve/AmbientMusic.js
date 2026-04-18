/**
 * AmbientMusic.js
 * ─────────────────────────────────────────────────────────────────
 * Procedural ambient music engine — zero audio files.
 *
 * ARCHITECTURE
 *   MusicClock   — master BPM-aware scheduler (Web Audio clock)
 *   DroneLayer   — slow, sustained chord pads
 *   ArpLayer     — sparse melodic arpeggios
 *   PulseLayer   — rhythmic sub-bass pulse
 *   GlitchFX     — per-glitch stingers (chaos bursts)
 *
 * THEMES (one per level group)
 *   'calm'   — levels 1–2  (C major, slow pad, no pulse)
 *   'tense'  — levels 3–5  (Cm, faster arp, sub pulse)
 *   'alien'  — levels 6–8  (tritone, detuned, glitch)
 *   'abyss'  — levels 9–10 (atonal, minimal, heavy bass)
 *
 * All audio runs through a master gain → compressor chain
 * shared with AudioSystem. AmbientMusic receives the AudioSystem's
 * context and master gain node after bootstrap.
 *
 * BPM: 74 (ambient feel, not a dance track)
 * ─────────────────────────────────────────────────────────────────
 */
window.AmbientMusic = class AmbientMusic {

  static BPM  = 74;
  static BEAT = 60 / AmbientMusic.BPM;  // seconds per beat
  static BAR  = AmbientMusic.BEAT * 4;  // 4/4

  // Chord voicings per theme (frequencies in Hz — root + harmonics)
  static THEMES = {
    calm: {
      chords: [
        [130.81, 164.81, 196.00, 261.63],  // C3 E3 G3 C4
        [146.83, 196.00, 220.00, 293.66],  // D3 G3 A3 D4
        [164.81, 207.65, 261.63, 329.63],  // E3 Ab3 C4 E4
        [130.81, 174.61, 220.00, 261.63],  // C3 F3 A3 C4
      ],
      arpNotes: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63],  // C maj pentatonic
      pulseFreq: 0,       // no pulse
      detuneRange: 3,
      padGain: 0.055,
      arpGain: 0.040,
    },
    tense: {
      chords: [
        [123.47, 155.56, 185.00, 246.94],  // B2 Eb3 F#3 B3 (Bm)
        [110.00, 138.59, 164.81, 220.00],  // A2 C#3 E3 A3
        [116.54, 146.83, 174.61, 233.08],  // Bb2 D3 F3 Bb3
        [123.47, 155.56, 196.00, 246.94],  // B2 Eb3 G3 B3
      ],
      arpNotes: [246.94, 277.18, 311.13, 369.99, 311.13, 261.63],
      pulseFreq: 55.00,   // A1 sub pulse
      detuneRange: 8,
      padGain: 0.060,
      arpGain: 0.035,
    },
    alien: {
      chords: [
        [92.50, 130.81, 185.00, 261.63],   // F#2 C3 F#3 C4 (tritone)
        [103.83, 138.59, 207.65, 277.18],
        [98.00,  130.81, 196.00, 261.63],
        [92.50,  138.59, 185.00, 277.18],
      ],
      arpNotes: [261.63, 277.18, 311.13, 369.99, 415.30, 369.99, 311.13],
      pulseFreq: 41.20,   // E1 sub
      detuneRange: 18,
      padGain: 0.050,
      arpGain: 0.030,
    },
    abyss: {
      chords: [
        [55.00, 73.42, 110.00, 146.83],    // A1 D2 A2 D3 (very low)
        [51.91, 69.30, 103.83, 138.59],
        [49.00, 65.41, 98.00,  130.81],
        [46.25, 61.74, 92.50,  123.47],
      ],
      arpNotes: [110.00, 123.47, 130.81, 155.56, 130.81, 110.00],
      pulseFreq: 27.50,   // A0 — sub-sub bass
      detuneRange: 25,
      padGain: 0.065,
      arpGain: 0.025,
    },
  };

  static themeForLevel(id) {
    if (id <= 2) return 'calm';
    if (id <= 5) return 'tense';
    if (id <= 8) return 'alien';
    return 'abyss';
  }

  constructor() {
    this.ctx        = null;
    this.masterOut  = null;  // AudioSystem's master gain node
    this._musicOut  = null;  // our own gain node → masterOut
    this._playing   = false;
    this._theme     = null;
    this._chordIdx  = 0;
    this._barCount  = 0;
    this._nextBar   = 0;     // AudioContext time of next bar
    this._rafHandle = null;
    this._nodes     = [];    // all active nodes (for cleanup)

    // Pad oscillators (sustained, 4-voice chord)
    this._pads      = [];
    // Pulse node
    this._pulseGain = null;
    this._pulseLFO  = null;

    this._muted     = false;
  }

  // ─── Attach to AudioSystem after bootstrap ────────────────────
  attach(audioSystemCtx, masterGainNode) {
    if (this.ctx) return; // already attached
    this.ctx        = audioSystemCtx;
    this.masterOut  = masterGainNode;

    // Our own gain bus
    this._musicOut  = this.ctx.createGain();
    this._musicOut.gain.value = 0.55;   // music slightly quieter than SFX
    this._musicOut.connect(this.masterOut);
  }

  // ─── Start playback ───────────────────────────────────────────
  play(themeOrLevelId) {
    if (!this.ctx || this._playing) return;
    const key    = typeof themeOrLevelId === 'number'
      ? AmbientMusic.themeForLevel(themeOrLevelId)
      : themeOrLevelId;
    this._theme  = AmbientMusic.THEMES[key] || AmbientMusic.THEMES.calm;
    this._playing  = true;
    this._chordIdx = 0;
    this._barCount = 0;
    this._nextBar  = this.ctx.currentTime + 0.1;

    this._startPads();
    this._startPulse();
    this._scheduleTick();
  }

  // ─── Smooth theme crossfade ────────────────────────────────────
  crossfadeTo(themeOrLevelId) {
    if (!this.ctx) return;
    const key = typeof themeOrLevelId === 'number'
      ? AmbientMusic.themeForLevel(themeOrLevelId)
      : themeOrLevelId;
    if (!AmbientMusic.THEMES[key]) return;

    // Fade out current
    if (this._musicOut) {
      this._musicOut.gain.setTargetAtTime(0, this.ctx.currentTime, 1.5);
    }
    setTimeout(() => {
      this.stop(false);
      this.play(key);
      if (this._musicOut) {
        this._musicOut.gain.setValueAtTime(0, this.ctx.currentTime);
        this._musicOut.gain.setTargetAtTime(0.55, this.ctx.currentTime, 1.5);
      }
    }, 2000);
  }

  // ─── Stop ─────────────────────────────────────────────────────
  stop(fade = true) {
    if (!this._playing) return;
    this._playing = false;

    if (this._rafHandle) { cancelAnimationFrame(this._rafHandle); this._rafHandle = null; }

    const t = this.ctx?.currentTime ?? 0;
    const fadeT = fade ? 2.5 : 0.1;

    for (const n of this._nodes) {
      try {
        if (n.gain) { n.gain.setTargetAtTime(0, t, fadeT * 0.4); }
        n.stop && setTimeout(() => { try { n.stop(); } catch {} }, (fadeT + 0.2) * 1000);
      } catch {}
    }
    this._nodes  = [];
    this._pads   = [];
    this._pulseGain = null;
    this._pulseLFO  = null;
  }

  setMuted(v) {
    this._muted = v;
    if (!this._musicOut) return;
    const t = this.ctx?.currentTime ?? 0;
    this._musicOut.gain.setTargetAtTime(v ? 0 : 0.55, t, 0.3);
  }

  // ─── Pad layer (4 sine oscillators, slowly detuning) ─────────
  _startPads() {
    const th   = this._theme;
    const chord = th.chords[this._chordIdx];
    this._pads = [];

    for (let i = 0; i < chord.length; i++) {
      const osc  = this.ctx.createOscillator();
      osc.type   = 'sine';
      osc.frequency.value = chord[i];
      osc.detune.value    = (Math.random() - 0.5) * th.detuneRange;

      // Slow detune LFO for organic motion
      const lfo  = this.ctx.createOscillator();
      lfo.type   = 'sine';
      lfo.frequency.value = 0.05 + Math.random() * 0.08;
      const lfoG = this.ctx.createGain();
      lfoG.gain.value = th.detuneRange * 0.5;
      lfo.connect(lfoG);
      lfoG.connect(osc.detune);
      lfo.start();
      this._nodes.push(lfo);

      const g    = this.ctx.createGain();
      g.gain.setValueAtTime(0, this.ctx.currentTime);
      g.gain.linearRampToValueAtTime(th.padGain, this.ctx.currentTime + 2.5);

      osc.connect(g);
      g.connect(this._musicOut);
      osc.start();

      this._nodes.push(osc);
      this._pads.push({ osc, g, baseFreq: chord[i] });
    }
  }

  // ─── Transition chord ─────────────────────────────────────────
  _transitionChord() {
    const th     = this._theme;
    const next   = (this._chordIdx + 1) % th.chords.length;
    const chord  = th.chords[next];
    const t      = this.ctx.currentTime;
    const dur    = AmbientMusic.BAR * 2;

    for (let i = 0; i < this._pads.length && i < chord.length; i++) {
      const p = this._pads[i];
      p.osc.frequency.setTargetAtTime(chord[i], t, dur * 0.6);
      p.baseFreq = chord[i];
    }
    this._chordIdx = next;
  }

  // ─── Sub-bass pulse layer ──────────────────────────────────────
  _startPulse() {
    if (!this._theme.pulseFreq) return;

    const osc  = this.ctx.createOscillator();
    osc.type   = 'sine';
    osc.frequency.value = this._theme.pulseFreq;

    const env  = this.ctx.createGain();
    env.gain.value = 0;

    const lpf  = this.ctx.createBiquadFilter();
    lpf.type   = 'lowpass';
    lpf.frequency.value = 120;

    osc.connect(lpf);
    lpf.connect(env);
    env.connect(this._musicOut);
    osc.start();

    this._pulseGain = env;
    this._nodes.push(osc);
  }

  _schedulePulse(barStart) {
    if (!this._pulseGain) return;
    const beat = AmbientMusic.BEAT;
    const t0   = barStart;
    // 4 pulses per bar
    for (let b = 0; b < 4; b++) {
      const t = t0 + b * beat;
      this._pulseGain.gain.setValueAtTime(0, t);
      this._pulseGain.gain.linearRampToValueAtTime(0.20, t + 0.02);
      this._pulseGain.gain.exponentialRampToValueAtTime(0.001, t + beat * 0.7);
    }
  }

  // ─── Arpeggio scheduler ────────────────────────────────────────
  _scheduleArp(barStart) {
    const th    = this._theme;
    if (!th.arpNotes.length) return;
    const beat  = AmbientMusic.BEAT;
    const notes = th.arpNotes;
    const step  = (beat * 4) / notes.length;

    for (let i = 0; i < notes.length; i++) {
      // Skip some steps for sparseness
      if (Math.random() > 0.55) continue;

      const t   = barStart + i * step;
      const osc = this.ctx.createOscillator();
      osc.type  = 'triangle';
      osc.frequency.value = notes[i];
      osc.detune.value    = (Math.random() - 0.5) * 6;

      const g   = this.ctx.createGain();
      g.gain.setValueAtTime(th.arpGain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + step * 0.85);

      osc.connect(g);
      g.connect(this._musicOut);
      osc.start(t);
      osc.stop(t + step * 0.9);
      this._nodes.push(osc);
    }
  }

  // ─── Scheduling tick (called every RAF) ───────────────────────
  _scheduleTick() {
    if (!this._playing) return;
    this._rafHandle = requestAnimationFrame(() => this._scheduleTick());

    const now  = this.ctx.currentTime;
    const ahead = 0.5;  // schedule 0.5s ahead

    while (this._nextBar < now + ahead) {
      this._scheduleArp(this._nextBar);
      this._schedulePulse(this._nextBar);

      // Change chord every 4 bars
      if (this._barCount % 4 === 0) this._transitionChord();
      this._barCount++;
      this._nextBar += AmbientMusic.BAR;
    }

    // Prune finished nodes to avoid memory leak
    if (this._barCount % 8 === 0) {
      this._nodes = this._nodes.filter(n => {
        try { return n.context?.state !== 'closed'; } catch { return false; }
      });
    }
  }

  // ─── Glitch stinger (called by main.js on GLITCH_START) ───────
  playGlitchStinger(intensity = 0.5) {
    if (!this.ctx || !this._musicOut || this._muted) return;
    const t  = this.ctx.currentTime;
    // Fast random high-freq burst
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      osc.type  = 'sawtooth';
      osc.frequency.value = 800 + Math.random() * 3000;
      osc.detune.value    = (Math.random() - 0.5) * 300;
      const g   = this.ctx.createGain();
      const dt  = i * 0.035;
      g.gain.setValueAtTime(intensity * 0.08, t + dt);
      g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.12);
      osc.connect(g);
      g.connect(this._musicOut);
      osc.start(t + dt);
      osc.stop(t + dt + 0.15);
    }
  }
};

// Global singleton
window.Music = new AmbientMusic();
