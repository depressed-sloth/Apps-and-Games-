/**
 * SettingsManager.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Manages all user-adjustable game settings.
 *
 * SETTINGS CATALOGUE
 *   sfxVolume      0.0–1.0   Sound-effect master volume
 *   musicVolume    0.0–1.0   Ambient music master volume
 *   haptics        bool      Vibration feedback (mobile)
 *   quality        string    'high' | 'mid' | 'low'  render quality
 *   showFPS        bool      FPS overlay (developer/perf tool)
 *   colorblind     bool      Deuteranopia-safe palette
 *   reducedGlitch  bool      Reduce glitch overlay intensity (motion sensitivity)
 *   language       string    'en' (future i18n hook)
 *
 * PERSISTENCE
 *   localStorage key 'dr_settings' — plain JSON object.
 *
 * COMMUNICATION
 *   On change, emits 'settings:change' on the bus with
 *   { key, value, prev } so any system can react.
 *
 * SCREEN BUILDING
 *   SettingsManager.buildScreen(containerEl) injects a
 *   self-contained settings UI into any container element.
 *   Called once when the settings screen is first shown.
 * ─────────────────────────────────────────────────────────────────
 */
window.SettingsManager = class SettingsManager {

  static SAVE_KEY = 'dr_settings';
  static EVENT    = 'settings:change';

  // ─── Default values ─────────────────────────────────────────
  static DEFAULTS = Object.freeze({
    sfxVolume:     0.75,
    musicVolume:   0.55,
    haptics:       true,
    quality:       'auto',   // resolved at runtime
    showFPS:       false,
    colorblind:    false,
    reducedGlitch: false,
    language:      'en',
  });

  constructor(bus) {
    this.bus   = bus;
    this._data = this._load();

    // Register bus event key
    window.EVENTS_SETTINGS = window.EVENTS_SETTINGS ?? { CHANGE: SettingsManager.EVENT };

    this._uiBuilt = false;
  }

  // ─── Persistence ────────────────────────────────────────────
  _load() {
    try {
      const raw = localStorage.getItem(SettingsManager.SAVE_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      return { ...SettingsManager.DEFAULTS, ...saved };
    } catch {
      return { ...SettingsManager.DEFAULTS };
    }
  }

  _persist() {
    try {
      localStorage.setItem(SettingsManager.SAVE_KEY, JSON.stringify(this._data));
    } catch {}
  }

  // ─── Get / Set ──────────────────────────────────────────────
  get(key) {
    return key in this._data ? this._data[key] : SettingsManager.DEFAULTS[key];
  }

  set(key, value) {
    const prev = this._data[key];
    if (prev === value) return;
    this._data[key] = value;
    this._persist();
    this.bus.emit(SettingsManager.EVENT, { key, value, prev });
    this._applyImmediate(key, value);
  }

  reset() {
    this._data = { ...SettingsManager.DEFAULTS };
    this._persist();
    // Re-apply all
    for (const [key, value] of Object.entries(this._data)) {
      this.bus.emit(SettingsManager.EVENT, { key, value, prev: null });
      this._applyImmediate(key, value);
    }
    if (this._uiBuilt) this._syncUI();
  }

  // ─── Immediate side-effects ─────────────────────────────────
  _applyImmediate(key, value) {
    const G = window.G;
    if (!G) return;

    switch (key) {
      case 'sfxVolume':
        G.audio?.setVolume?.(value);
        break;

      case 'musicVolume':
        if (G.music?._musicOut?.gain) {
          const t = G.music.ctx?.currentTime ?? 0;
          G.music._musicOut.gain.setTargetAtTime(value, t, 0.1);
        }
        break;

      case 'haptics':
        G.haptics?.setEnabled?.(value);
        break;

      case 'quality':
        const q = value === 'auto'
          ? G.renderer?._detectQuality()
          : value;
        G.renderer?.setQuality?.(q);
        break;

      case 'showFPS':
        document.getElementById('fps-debug')
          ?.classList.toggle('hidden', !value);
        break;

      case 'reducedGlitch':
        // Renderer clamps glitch overlay when true
        if (G.renderer) G.renderer._reducedGlitch = value;
        break;

      case 'colorblind':
        document.documentElement.classList.toggle('colorblind', value);
        break;
    }
  }

  // ─── Apply all settings on game start ───────────────────────
  applyAll() {
    for (const [key, value] of Object.entries(this._data)) {
      this._applyImmediate(key, value);
    }
  }

  // ─── Settings screen UI ────────────────────────────────────
  /**
   * Build the settings UI into `container` (an empty DOM element).
   * Idempotent — safe to call multiple times.
   */
  buildScreen(container) {
    if (!container) return;
    this._uiBuilt = true;
    container.innerHTML = this._html();
    this._syncUI();
    this._bindUI(container);
  }

  _html() {
    return `
    <div class="sett-group">
      <div class="sett-group-label">AUDIO</div>

      <div class="sett-row">
        <label class="sett-label" for="sett-sfx">SOUND EFFECTS</label>
        <div class="sett-control">
          <input class="sett-range" type="range" id="sett-sfx"
                 min="0" max="1" step="0.05" value="${this.get('sfxVolume')}">
          <span class="sett-val" id="sett-sfx-val">${Math.round(this.get('sfxVolume')*100)}%</span>
        </div>
      </div>

      <div class="sett-row">
        <label class="sett-label" for="sett-music">MUSIC</label>
        <div class="sett-control">
          <input class="sett-range" type="range" id="sett-music"
                 min="0" max="1" step="0.05" value="${this.get('musicVolume')}">
          <span class="sett-val" id="sett-music-val">${Math.round(this.get('musicVolume')*100)}%</span>
        </div>
      </div>
    </div>

    <div class="sett-group">
      <div class="sett-group-label">DISPLAY</div>

      <div class="sett-row">
        <label class="sett-label">RENDER QUALITY</label>
        <div class="sett-control sett-seg" id="sett-quality-seg">
          <button class="sett-seg-btn" data-val="low">LOW</button>
          <button class="sett-seg-btn" data-val="mid">MED</button>
          <button class="sett-seg-btn" data-val="high">HIGH</button>
          <button class="sett-seg-btn" data-val="auto">AUTO</button>
        </div>
      </div>

      <div class="sett-row">
        <label class="sett-label" for="sett-fps">SHOW FPS</label>
        <div class="sett-control">
          <button class="sett-toggle" id="sett-fps" data-key="showFPS"
                  data-on="${this.get('showFPS')}">
            ${this.get('showFPS') ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div class="sett-row">
        <label class="sett-label" for="sett-colorblind">COLORBLIND MODE</label>
        <div class="sett-control">
          <button class="sett-toggle" id="sett-colorblind" data-key="colorblind"
                  data-on="${this.get('colorblind')}">
            ${this.get('colorblind') ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      <div class="sett-row">
        <label class="sett-label" for="sett-rglitch">REDUCE GLITCH FX
          <span class="sett-hint">motion sensitivity</span>
        </label>
        <div class="sett-control">
          <button class="sett-toggle" id="sett-rglitch" data-key="reducedGlitch"
                  data-on="${this.get('reducedGlitch')}">
            ${this.get('reducedGlitch') ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>
    </div>

    <div class="sett-group">
      <div class="sett-group-label">MOBILE</div>

      <div class="sett-row">
        <label class="sett-label" for="sett-haptics">HAPTIC FEEDBACK</label>
        <div class="sett-control">
          <button class="sett-toggle" id="sett-haptics" data-key="haptics"
                  data-on="${this.get('haptics')}">
            ${this.get('haptics') ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>
    </div>

    <div class="sett-group sett-danger-zone">
      <div class="sett-group-label">DATA</div>
      <div class="sett-row">
        <label class="sett-label">RESET ALL SETTINGS
          <span class="sett-hint">cannot be undone</span>
        </label>
        <div class="sett-control">
          <button class="sett-btn-danger" id="sett-reset-settings">RESET</button>
        </div>
      </div>
      <div class="sett-row">
        <label class="sett-label">ERASE SAVE DATA
          <span class="sett-hint">wipes stars, levels, custom levels</span>
        </label>
        <div class="sett-control">
          <button class="sett-btn-danger" id="sett-reset-save">ERASE</button>
        </div>
      </div>
      <div class="sett-row">
        <label class="sett-label">ERASE ACHIEVEMENTS</label>
        <div class="sett-control">
          <button class="sett-btn-danger" id="sett-reset-ach">ERASE</button>
        </div>
      </div>
    </div>

    <div class="sett-version">
      DRAWN REALITY v2.4 &nbsp;|&nbsp; matter-js 0.19.0
    </div>`;
  }

  _syncUI() {
    // Sync sliders
    const sfxEl = document.getElementById('sett-sfx');
    if (sfxEl) {
      sfxEl.value = this.get('sfxVolume');
      const v = document.getElementById('sett-sfx-val');
      if (v) v.textContent = Math.round(this.get('sfxVolume')*100) + '%';
    }
    const musEl = document.getElementById('sett-music');
    if (musEl) {
      musEl.value = this.get('musicVolume');
      const v = document.getElementById('sett-music-val');
      if (v) v.textContent = Math.round(this.get('musicVolume')*100) + '%';
    }

    // Sync quality segment
    const q = this.get('quality');
    document.querySelectorAll('#sett-quality-seg .sett-seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.val === q);
    });

    // Sync toggles
    document.querySelectorAll('.sett-toggle[data-key]').forEach(btn => {
      const on = this.get(btn.dataset.key);
      btn.dataset.on = on;
      btn.textContent = on ? 'ON' : 'OFF';
      btn.classList.toggle('on', !!on);
    });
  }

  _bindUI(container) {
    // SFX slider
    container.querySelector('#sett-sfx')?.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      this.set('sfxVolume', v);
      const el = document.getElementById('sett-sfx-val');
      if (el) el.textContent = Math.round(v*100) + '%';
    });

    // Music slider
    container.querySelector('#sett-music')?.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      this.set('musicVolume', v);
      const el = document.getElementById('sett-music-val');
      if (el) el.textContent = Math.round(v*100) + '%';
    });

    // Quality segment
    container.querySelectorAll('#sett-quality-seg .sett-seg-btn').forEach(btn => {
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        this.set('quality', btn.dataset.val);
        container.querySelectorAll('#sett-quality-seg .sett-seg-btn')
          .forEach(b => b.classList.toggle('active', b.dataset.val === btn.dataset.val));
      });
    });

    // Boolean toggles
    container.querySelectorAll('.sett-toggle[data-key]').forEach(btn => {
      btn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        const key = btn.dataset.key;
        const newVal = !this.get(key);
        this.set(key, newVal);
        btn.dataset.on = newVal;
        btn.textContent = newVal ? 'ON' : 'OFF';
        btn.classList.toggle('on', newVal);
      });
    });

    // Danger zone
    container.querySelector('#sett-reset-settings')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (confirm('Reset all settings to defaults?')) {
        this.reset();
      }
    });

    container.querySelector('#sett-reset-save')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (confirm('Erase ALL save data? This cannot be undone.')) {
        window.Save?.reset?.();
        window.G?.ui?.showScreen?.('menu');
        window.G?.bus?.emit?.(window.EVENTS.GAME_STATE_CHANGE, { to: 'MENU' });
      }
    });

    container.querySelector('#sett-reset-ach')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (confirm('Erase all achievement progress?')) {
        try { localStorage.removeItem(window.AchievementSystem.SAVE_KEY); } catch {}
        if (window.G?.achievements) {
          window.G.achievements._data = {};
        }
      }
    });
  }
};
