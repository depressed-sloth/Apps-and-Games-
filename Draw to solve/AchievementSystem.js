/**
 * AchievementSystem.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Tracks, unlocks, and persists player achievements.
 *
 * ACHIEVEMENT CATALOGUE  (24 total)
 * ──────────────────────────────────
 * Progression  (6)  first_clear, ch1_clear, ch2_clear,
 *                   star_15, star_30, star_60
 * Skill        (5)  no_rewind_5, speed_any, ink_miser,
 *                   three_star, three_star_10
 * Materials    (3)  used_electric, used_sticky, used_bouncy
 * Glitches     (4)  all_glitches, survive_gravity,
 *                   survive_delete, survive_wind
 * Misc/Secret  (6)  rewind_10, no_rewind_clear, fail_10,
 *                   level_editor, level_20, ai_resist
 *
 * EVENTS EMITTED
 *   'achievement:unlock'  { id, ach }   — picked up by AchievementToast
 *                                         and BallSkinSystem
 *
 * EVENTS CONSUMED (from global bus)
 *   LEVEL_WIN, LEVEL_FAIL, LEVEL_START, DRAW_END,
 *   GLITCH_START, REWIND_START, AI_MESSAGE,
 *   'editor:save'
 *
 * PERSISTENCE
 *   localStorage key  'dr_achievements'
 *   Stored as  { [id]: true }  — flat unlocked set.
 *
 * PUBLIC API
 *   isUnlocked(id)    → bool
 *   getAll()          → AchDef[]
 *   getUnlocked()     → AchDef[]
 *   getProgress()     → { unlocked, total, pct }
 *   getAll()          → full catalogue with current unlock state
 * ─────────────────────────────────────────────────────────────────
 */
window.AchievementSystem = class AchievementSystem {

  static SAVE_KEY = 'dr_achievements';

  // ── Full achievement catalogue ───────────────────────────────
  static CATALOGUE = [

    // ── PROGRESSION ─────────────────────────────────────────
    {
      id: 'first_clear', icon: '🎯',
      title: 'FIRST CONTACT',
      desc: 'Complete your first level.',
      secret: false,
    },
    {
      id: 'ch1_clear', icon: '🏁',
      title: 'CHAPTER MASTER',
      desc: 'Complete all 10 Chapter 1 levels.',
      secret: false,
    },
    {
      id: 'ch2_clear', icon: '🌌',
      title: 'REALITY BENDER',
      desc: 'Complete all 20 levels.',
      secret: false,
    },
    {
      id: 'star_15', icon: '⭐',
      title: 'STAR COLLECTOR',
      desc: 'Earn 15 stars across all levels.',
      secret: false,
    },
    {
      id: 'star_30', icon: '🌟',
      title: 'STAR HOARDER',
      desc: 'Earn 30 stars across all levels.',
      secret: false,
    },
    {
      id: 'star_60', icon: '💫',
      title: 'PERFECT UNIVERSE',
      desc: 'Earn all 60 stars. Maximum reality achieved.',
      secret: true,
    },

    // ── SKILL ────────────────────────────────────────────────
    {
      id: 'no_rewind_5', icon: '🚫',
      title: 'NO REGRETS',
      desc: 'Complete 5 different levels without using rewind.',
      secret: false,
    },
    {
      id: 'speed_any', icon: '⚡',
      title: 'SPEED DEMON',
      desc: 'Beat the par time on any level.',
      secret: false,
    },
    {
      id: 'ink_miser', icon: '💧',
      title: 'INK MISER',
      desc: 'Complete a level using less than 20% of your ink.',
      secret: false,
    },
    {
      id: 'three_star', icon: '★',
      title: 'PERFECTIONIST',
      desc: 'Earn 3 stars on any single level.',
      secret: false,
    },
    {
      id: 'three_star_10', icon: '✨',
      title: 'FLAWLESS',
      desc: 'Earn 3 stars on 10 different levels.',
      secret: false,
    },

    // ── MATERIALS ────────────────────────────────────────────
    {
      id: 'used_electric', icon: '🔌',
      title: 'TESLA',
      desc: 'Complete a level using the Electric material.',
      secret: false,
    },
    {
      id: 'used_sticky', icon: '🍯',
      title: 'STICKY FINGERS',
      desc: 'Complete a level using the Sticky material.',
      secret: false,
    },
    {
      id: 'used_bouncy', icon: '🏀',
      title: 'BOUNCE HOUSE',
      desc: 'Complete a level using the Bouncy material.',
      secret: false,
    },

    // ── GLITCHES ─────────────────────────────────────────────
    {
      id: 'all_glitches', icon: '🌀',
      title: 'GLITCH HUNTER',
      desc: 'Trigger every type of reality glitch.',
      secret: true,
    },
    {
      id: 'survive_gravity', icon: '🔄',
      title: 'UPSIDE DOWN',
      desc: 'Complete a level with gravity inverted.',
      secret: false,
    },
    {
      id: 'survive_delete', icon: '🗑️',
      title: 'SURVIVOR',
      desc: 'Have your drawn lines deleted by the AI 5 times.',
      secret: false,
    },
    {
      id: 'survive_wind', icon: '🌬️',
      title: 'INTO THE WIND',
      desc: 'Complete a level while wind is active.',
      secret: false,
    },

    // ── MISC / SECRET ────────────────────────────────────────
    {
      id: 'rewind_10', icon: '↩️',
      title: 'TIME TRAVELER',
      desc: 'Use the rewind function 10 times total.',
      secret: false,
    },
    {
      id: 'no_rewind_clear', icon: '🎯',
      title: 'NO LOOKING BACK',
      desc: 'Complete any level without using rewind once.',
      secret: false,
    },
    {
      id: 'fail_10', icon: '💀',
      title: 'PERSISTENT',
      desc: 'Fail 10 times. Reality tests the resilient.',
      secret: true,
    },
    {
      id: 'level_editor', icon: '✏️',
      title: 'CREATOR',
      desc: 'Save a custom level in the Level Editor.',
      secret: false,
    },
    {
      id: 'level_20', icon: '👾',
      title: 'INTO THE ABYSS',
      desc: 'Attempt Level 20: Final Glitch.',
      secret: false,
    },
    {
      id: 'ai_resist', icon: '🤖',
      title: 'THE RESISTANCE',
      desc: 'Receive 20 messages from the AI system.',
      secret: true,
    },
  ];

  constructor(bus) {
    this.bus  = bus;
    this._data = this._load();

    // ── Runtime counters (not persisted — recomputed from events) ──
    this._counters = {
      rewindTotal:      0,
      failTotal:        0,
      aiMsgTotal:       0,
      deleteTotal:      0,
      noRewindClears:   new Set(),   // level ids cleared without rewind
      threeStarLevels:  new Set(),   // level ids with 3 stars
      materialsUsedWin: new Set(),   // materials used in winning levels
      glitchTypesSeen:  new Set(),   // glitch types triggered
      gravityFlipActive:false,       // true while gravity_flip is running
      windActive:       false,       // true while wind glitch is running
      currentLevelRewinds: 0,        // rewinds in the current level
    };

    // Populate threeStarLevels from existing save data on boot
    const save = window.Save;
    if (save) {
      for (const lvl of (window.LEVELS ?? [])) {
        if (save.getStars(lvl.id) === 3) {
          this._counters.threeStarLevels.add(lvl.id);
        }
      }
    }

    this._bind();
  }

  // ─── Persistence ─────────────────────────────────────────────
  _load() {
    try {
      const raw = localStorage.getItem(AchievementSystem.SAVE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  }

  _persist() {
    try {
      localStorage.setItem(AchievementSystem.SAVE_KEY, JSON.stringify(this._data));
    } catch {}
  }

  // ─── Core unlock ─────────────────────────────────────────────
  _unlock(id) {
    if (this._data[id]) return;  // already unlocked
    this._data[id] = true;
    this._persist();

    const ach = AchievementSystem.CATALOGUE.find(a => a.id === id);
    if (ach) {
      this.bus.emit('achievement:unlock', { id, ach });
    }
  }

  // ─── Bus subscriptions ────────────────────────────────────────
  _bind() {
    const b = this.bus;
    const E = window.EVENTS;

    // ── Level start ────────────────────────────────────────────
    b.on(E.LEVEL_START, ({ level }) => {
      this._counters.currentLevelRewinds = 0;
      this._counters.gravityFlipActive   = false;
      this._counters.windActive          = false;

      // "level_20" — just attempting it is enough
      if (level.id === 20) this._unlock('level_20');
    });

    // ── Level win ──────────────────────────────────────────────
    b.on(E.LEVEL_WIN, ({ timeS, inkPct, rewinds, stars }) => {
      const G   = window.G;
      const lvl = G?.levelConfig;
      if (!lvl) return;

      // first_clear
      this._unlock('first_clear');

      // no_rewind_clear — won this level without any rewinds
      if (this._counters.currentLevelRewinds === 0) {
        this._unlock('no_rewind_clear');
        this._counters.noRewindClears.add(lvl.id);
        if (this._counters.noRewindClears.size >= 5) this._unlock('no_rewind_5');
      }

      // ch1_clear — all levels 1-10 complete
      const save = window.Save;
      if (save) {
        const ch1done = Array.from({length:10}, (_,i) => i+1)
          .every(id => save.isCompleted(id) || lvl.id === id);
        if (ch1done) this._unlock('ch1_clear');

        const allDone = window.LEVELS?.every(l => save.isCompleted(l.id) || l.id === lvl.id);
        if (allDone) this._unlock('ch2_clear');

        // Star counts
        const totalStars = save.getTotalStars(); // already updated by recordCompletion
        if (totalStars >= 15) this._unlock('star_15');
        if (totalStars >= 30) this._unlock('star_30');
        if (totalStars >= 60) this._unlock('star_60');
      }

      // speed_any — beat par time
      if (lvl.par?.time && timeS <= lvl.par.time) this._unlock('speed_any');

      // ink_miser — used less than 20% ink
      if (inkPct <= 20) this._unlock('ink_miser');

      // three_star
      if (stars === 3) {
        this._unlock('three_star');
        this._counters.threeStarLevels.add(lvl.id);
        if (this._counters.threeStarLevels.size >= 10) this._unlock('three_star_10');
      }

      // Material-based achievements — only counted if material was used THIS level
      const mat = this._counters.materialsUsedWin;
      if (mat.has('electric')) this._unlock('used_electric');
      if (mat.has('sticky'))   this._unlock('used_sticky');
      if (mat.has('bouncy'))   this._unlock('used_bouncy');

      // Glitch-context wins
      if (this._counters.gravityFlipActive) this._unlock('survive_gravity');
      if (this._counters.windActive)        this._unlock('survive_wind');

      // Clear per-level tracking
      this._counters.materialsUsedWin.clear();
    });

    // ── Level fail ─────────────────────────────────────────────
    b.on(E.LEVEL_FAIL, () => {
      this._counters.failTotal++;
      if (this._counters.failTotal >= 10) this._unlock('fail_10');
      this._counters.materialsUsedWin.clear();
    });

    // ── Draw end — track materials ─────────────────────────────
    b.on(E.DRAW_END, ({ entry }) => {
      if (entry?.material) {
        this._counters.materialsUsedWin.add(entry.material);
      }
    });

    // ── Glitch events ──────────────────────────────────────────
    b.on(E.GLITCH_START, ({ type }) => {
      this._counters.glitchTypesSeen.add(type);

      if (type === 'gravity_flip')            this._counters.gravityFlipActive = true;
      if (type === 'wind_left'   ||
          type === 'wind_right'  ||
          type === 'wind_oscillate')           this._counters.windActive = true;
      if (type === 'ai_delete_oldest') {
        this._counters.deleteTotal++;
        if (this._counters.deleteTotal >= 5)  this._unlock('survive_delete');
      }

      // all_glitches — every possible glitch type triggered at least once
      const allTypes = new Set([
        'gravity_flip','time_slow','time_fast','object_vanish','collision_off',
        'ai_delete_oldest','wind_left','wind_right','time_pause','drawing_disabled',
        'ink_restore','gravity_partial','wind_oscillate',
      ]);
      if ([...allTypes].every(t => this._counters.glitchTypesSeen.has(t))) {
        this._unlock('all_glitches');
      }
    });

    b.on(E.GLITCH_END, ({ type }) => {
      if (type === 'gravity_flip')             this._counters.gravityFlipActive = false;
      if (type === 'wind_left'   ||
          type === 'wind_right'  ||
          type === 'wind_oscillate')            this._counters.windActive = false;
    });

    // ── Rewind ────────────────────────────────────────────────
    b.on(E.REWIND_START, () => {
      this._counters.currentLevelRewinds++;
      this._counters.rewindTotal++;
      if (this._counters.rewindTotal >= 10) this._unlock('rewind_10');
    });

    // ── AI messages ───────────────────────────────────────────
    b.on(E.AI_MESSAGE, () => {
      this._counters.aiMsgTotal++;
      if (this._counters.aiMsgTotal >= 20) this._unlock('ai_resist');
    });

    // ── Level editor ──────────────────────────────────────────
    b.on('editor:save', () => this._unlock('level_editor'));
  }

  // ─── Public API ──────────────────────────────────────────────
  isUnlocked(id)   { return !!this._data[id]; }

  getAll()         { return AchievementSystem.CATALOGUE.slice(); }

  getUnlocked()    {
    return AchievementSystem.CATALOGUE.filter(a => this._data[a.id]);
  }

  getProgress()    {
    const total    = AchievementSystem.CATALOGUE.length;
    const unlocked = Object.keys(this._data).length;
    return {
      unlocked,
      total,
      pct: Math.round(unlocked / total * 100),
    };
  }
};