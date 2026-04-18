/**
 * levels.js  v2.3
 * ─────────────────────────────────────────────────────────────────
 * MATERIAL_DEFS  — extended material catalogue (now 6 types)
 * LEVELS         — 20 level definitions (was 10, now 20)
 * getLevelById() — lookup helper
 * serializeLevel() / deserializeLevel() — level editor I/O
 *
 * NEW IN v2.3
 *   Materials:  sticky, electric
 *   Levels:     11–20 (wind, new puzzle types, harder finale)
 *   Glitches:   wind_left, wind_right, time_pause, gravity_partial,
 *               wind_oscillate, drawing_disabled, ink_restore
 * ─────────────────────────────────────────────────────────────────
 */

/* ═══════════════════════════════════════════════════════════════
   MATERIAL DEFINITIONS
   color   = neon hex for rendering
   glow    = rgba shadow string
   Remaining fields → Matter.js body options
═══════════════════════════════════════════════════════════════ */
window.MATERIAL_DEFS = Object.freeze({
  default:  {
    density: 0.0015, friction: 0.50, frictionStatic: 0.40, restitution: 0.30,
    color: '#00d4ff', glow: 'rgba(0,212,255,0.5)',
  },
  heavy:    {
    density: 0.0060, friction: 0.80, frictionStatic: 0.80, restitution: 0.05,
    color: '#ff6b35', glow: 'rgba(255,107,53,0.5)',
  },
  bouncy:   {
    density: 0.0010, friction: 0.10, frictionStatic: 0.05, restitution: 0.92,
    color: '#b5ff4d', glow: 'rgba(181,255,77,0.5)',
  },
  slippery: {
    density: 0.0010, friction: 0.02, frictionStatic: 0.00, restitution: 0.20,
    color: '#4dffee', glow: 'rgba(77,255,238,0.5)',
  },

  // ── NEW v2.3 ────────────────────────────────────────────────

  /**
   * sticky — near-zero bounce, very high friction.
   * Ball grips and slows dramatically on contact.
   * Useful for catching a fast ball or blocking it from sliding off.
   */
  sticky:   {
    density: 0.0012, friction: 1.80, frictionStatic: 2.00, restitution: 0.01,
    color: '#e040fb', glow: 'rgba(224,64,251,0.55)',
  },

  /**
   * electric — medium friction, extreme restitution (> 1 possible via fast-moving ball).
   * Makes the ball explode off the surface. Renders vivid yellow.
   * Great for catapult-style solutions.
   */
  electric: {
    density: 0.0008, friction: 0.15, frictionStatic: 0.10, restitution: 1.10,
    color: '#ffe600', glow: 'rgba(255,230,0,0.6)',
  },
});

/* ═══════════════════════════════════════════════════════════════
   COORDINATE HELPERS — fractional units (0–1)
═══════════════════════════════════════════════════════════════ */
function lr(xF, yF, wF, hF, opts = {}) {
  return { type: 'rect', xF, yF, wF, hF, isStatic: true, ...opts };
}

/* ═══════════════════════════════════════════════════════════════
   LEVELS  (1–20)
═══════════════════════════════════════════════════════════════ */
window.LEVELS = [

  /* ─── 01 WELCOME TO REALITY ──────────────────────────────── */
  {
    id: 1, name: 'WELCOME TO REALITY', difficulty: 'INTRO',
    inkBudget: 300, timeLimit: 0,
    par: { time: 25, ink: 50, rewinds: 0 },
    displayObjective: 'Guide the ball into the glowing basket',
    objects: [
      lr(0.10, 0.45, 0.18, 0.04, { label: 'ledge',    color: '#1e3a5f' }),
      lr(0.76, 0.55, 0.03, 0.18, { label: 'basket_l', color: '#1e3a5f' }),
      lr(0.90, 0.55, 0.03, 0.18, { label: 'basket_r', color: '#1e3a5f' }),
      lr(0.83, 0.72, 0.20, 0.03, { label: 'basket_f', color: '#1e3a5f' }),
      lr(0.44, 0.52, 0.12, 0.03, { label: 'blocker',  color: '#2d1b69' }),
    ],
    ball: { xF: 0.10, yF: 0.38, radius: 16 },
    goal: { xF: 0.83, yF: 0.60, radius: 28 },
    glitchEvents: [],
    aiMessages: [
      { time: 3000,  text: 'Hint: draw a sloped ramp between the ledge and the basket.' },
      { time: 15000, text: 'Try the Heavy material for a more stable ramp.' },
    ],
    bgTint: null,
  },

  /* ─── 02 FLIP SIDE ───────────────────────────────────────── */
  {
    id: 2, name: 'FLIP SIDE', difficulty: 'MEDIUM',
    inkBudget: 200, timeLimit: 45,
    par: { time: 20, ink: 60, rewinds: 0 },
    displayObjective: 'Roll the ball DOWN to reach the goal',
    objects: [
      lr(0.50, 0.56, 0.30, 0.04, { label: 'plat_mid' }),
      lr(0.03, 0.50, 0.03, 0.55, { label: 'wall_l'   }),
      lr(0.97, 0.50, 0.03, 0.55, { label: 'wall_r'   }),
      lr(0.50, 0.05, 0.90, 0.04, { label: 'ceiling'  }),
      lr(0.68, 0.38, 0.10, 0.03, { label: 'obs_a', color: '#2d1b69' }),
      lr(0.25, 0.38, 0.10, 0.03, { label: 'obs_b', color: '#2d1b69' }),
    ],
    ball: { xF: 0.50, yF: 0.48, radius: 16 },
    goal: { xF: 0.50, yF: 0.15, radius: 28 },
    glitchEvents: [
      { time: 4000, type: 'gravity_flip', duration: 99999, message: '⚡ GRAVITY INVERTED ⚡' },
    ],
    aiMessages: [
      { time: 1500, text: 'Reality is not as stable as it appears...' },
      { time: 4800, text: 'Did you notice? The rules have changed.' },
    ],
    bgTint: 'rgba(168,85,247,0.04)',
  },

  /* ─── 03 THE LIAR ────────────────────────────────────────── */
  {
    id: 3, name: 'THE LIAR', difficulty: 'HARD',
    inkBudget: 180, timeLimit: 60,
    par: { time: 30, ink: 40, rewinds: 1 },
    displayObjective: 'Trap the ball INSIDE the sealed box',
    objects: [
      lr(0.10, 0.26, 0.15, 0.04, { label: 'start_ledge' }),
      lr(0.50, 0.38, 0.26, 0.03, { label: 'box_top',   color: '#ff6b35' }),
      lr(0.38, 0.52, 0.03, 0.30, { label: 'box_left',  color: '#ff6b35' }),
      lr(0.62, 0.52, 0.03, 0.30, { label: 'box_right', color: '#ff6b35' }),
      lr(0.28, 0.32, 0.06, 0.18, { label: 'blocker' }),
    ],
    ball: { xF: 0.12, yF: 0.16, radius: 14 },
    goal: { xF: 0.50, yF: 0.82, radius: 28 },
    glitchEvents: [
      { time: 8000, type: 'object_vanish', targetLabel: 'box_top', duration: 1600, message: '⚡ REALITY BREACH: OBJECT UNSTABLE ⚡' },
    ],
    aiMessages: [
      { time: 2000,  text: 'The objective is a lie. Look below the box.' },
      { time: 12000, text: 'The orange structure is not your friend.' },
    ],
    bgTint: 'rgba(255,107,53,0.04)',
  },

  /* ─── 04 DELETE PROTOCOL ─────────────────────────────────── */
  {
    id: 4, name: 'DELETE PROTOCOL', difficulty: 'HARD',
    inkBudget: 400, timeLimit: 90,
    par: { time: 45, ink: 70, rewinds: 0 },
    displayObjective: 'Bridge the gap — the AI is watching',
    objects: [
      lr(0.10, 0.50, 0.18, 0.04, { label: 'ledge_l' }),
      lr(0.88, 0.50, 0.18, 0.04, { label: 'ledge_r' }),
      lr(0.28, 0.72, 0.03, 0.42, { label: 'pit_l'   }),
      lr(0.72, 0.72, 0.03, 0.42, { label: 'pit_r'   }),
      lr(0.50, 0.25, 0.22, 0.03, { label: 'overhead', color: '#2d1b69' }),
    ],
    ball: { xF: 0.10, yF: 0.42, radius: 15 },
    goal: { xF: 0.88, yF: 0.40, radius: 26 },
    glitchEvents: [
      { time: 5000,  type: 'ai_delete_oldest', message: '⚡ AI: ERASING YOUR WORK ⚡'    },
      { time: 11000, type: 'ai_delete_oldest', message: '⚡ AI: TRY HARDER ⚡'            },
      { time: 17000, type: 'ai_delete_oldest', message: '⚡ AI: RESISTANCE IS FUTILE ⚡'  },
      { time: 23000, type: 'ai_delete_oldest', message: '⚡ AI: DELETING... ⚡'           },
      { time: 29000, type: 'ai_delete_oldest', message: '⚡ AI: YOU CANNOT WIN ⚡'        },
      { time: 35000, type: 'ai_delete_oldest', message: '⚡ AI: INITIATING DELETION ⚡'   },
      { time: 41000, type: 'ai_delete_oldest', message: '⚡ AI: CLEANING UP ⚡'           },
    ],
    aiMessages: [
      { time: 800,   text: 'I see you drawing. How... quaint.' },
      { time: 8000,  text: 'Your constructions are temporary, at best.' },
      { time: 14000, text: 'I deleted your first creation. You\'re welcome.' },
      { time: 24000, text: 'Perhaps you should draw faster, human.' },
    ],
    bgTint: 'rgba(255,45,85,0.04)',
  },

  /* ─── 05 CHAOS THEORY ────────────────────────────────────── */
  {
    id: 5, name: 'CHAOS THEORY', difficulty: 'EXTREME',
    inkBudget: 120, timeLimit: 120,
    par: { time: 60, ink: 80, rewinds: 2 },
    displayObjective: 'Survive and reach the shifting goal',
    objects: [
      lr(0.10, 0.40, 0.14, 0.03, { label: 'plat_a' }),
      lr(0.35, 0.30, 0.10, 0.03, { label: 'plat_b' }),
      lr(0.58, 0.45, 0.14, 0.03, { label: 'plat_c' }),
      lr(0.78, 0.33, 0.12, 0.03, { label: 'plat_d' }),
      lr(0.02, 0.55, 0.03, 0.65, { label: 'wall_l' }),
      lr(0.98, 0.55, 0.03, 0.65, { label: 'wall_r' }),
      lr(0.50, 0.02, 1.00, 0.04, { label: 'ceiling' }),
      lr(0.25, 0.58, 0.09, 0.03, { label: 'blk_a', color: '#2d1b69' }),
      lr(0.65, 0.62, 0.09, 0.03, { label: 'blk_b', color: '#2d1b69' }),
    ],
    ball: { xF: 0.12, yF: 0.30, radius: 14 },
    goal: { xF: 0.80, yF: 0.22, radius: 24, moving: true },
    glitchEvents: [
      { time: 3000,  type: 'time_slow',     duration: 3000,  message: '⚡ TIME DILATION ⚡'      },
      { time: 8000,  type: 'gravity_flip',  duration: 4000,  message: '⚡ GRAVITY BREACH ⚡'     },
      { time: 14000, type: 'collision_off', duration: 2500,  message: '⚡ COLLISION DISABLED ⚡' },
      { time: 18000, type: 'object_vanish', targetLabel: 'plat_b', duration: 3000, message: '⚡ PLATFORM UNSTABLE ⚡' },
      { time: 24000, type: 'gravity_flip',  duration: 5000,  message: '⚡ DOUBLE FLIP ⚡'        },
      { time: 30000, type: 'time_fast',     duration: 2500,  message: '⚡ TIME ACCELERATION ⚡'  },
      { time: 35000, type: 'ai_delete_oldest',               message: '⚡ AI: CHAOS MAXIMIZED ⚡' },
      { time: 40000, type: 'collision_off', duration: 2000,  message: '⚡ PHASE SHIFT ⚡'        },
      { time: 46000, type: 'gravity_flip',  duration: 99999, message: '⚡ PERMANENT INVERSION ⚡' },
    ],
    aiMessages: [
      { time: 1000,  text: 'Welcome to the final test, artist.'          },
      { time: 7000,  text: 'Your reality is unstable. As intended.'      },
      { time: 20000, text: 'Impressive persistence. It changes nothing.' },
      { time: 40000, text: 'The chaos is the point. Always was.'         },
    ],
    bgTint: 'rgba(57,255,20,0.03)',
  },

  /* ─── 06 THE FUNNEL ──────────────────────────────────────── */
  {
    id: 6, name: 'THE FUNNEL', difficulty: 'MEDIUM',
    inkBudget: 160, timeLimit: 50,
    par: { time: 22, ink: 50, rewinds: 0 },
    displayObjective: 'Thread the ball through the gaps',
    objects: [
      lr(0.08, 0.18, 0.14, 0.03, { label: 'shelf' }),
      lr(0.08, 0.42, 0.03, 0.38, { label: 'fl1', color: '#1e3a5f' }),
      lr(0.30, 0.42, 0.03, 0.38, { label: 'fl2', color: '#1e3a5f' }),
      lr(0.36, 0.55, 0.03, 0.30, { label: 'fl3', color: '#1e3a5f' }),
      lr(0.58, 0.55, 0.03, 0.30, { label: 'fl4', color: '#1e3a5f' }),
      lr(0.64, 0.65, 0.03, 0.22, { label: 'fl5', color: '#1e3a5f' }),
      lr(0.86, 0.65, 0.03, 0.22, { label: 'fl6', color: '#1e3a5f' }),
      lr(0.19, 0.40, 0.22, 0.03, { label: 'div1', color: '#2d1b69' }),
      lr(0.47, 0.54, 0.17, 0.03, { label: 'div2', color: '#2d1b69' }),
    ],
    ball: { xF: 0.12, yF: 0.08, radius: 12 },
    goal: { xF: 0.75, yF: 0.82, radius: 26 },
    glitchEvents: [
      { time: 20000, type: 'collision_off', duration: 1800, message: '⚡ WALLS PHASE-SHIFTED ⚡' },
    ],
    aiMessages: [
      { time: 2000,  text: 'Precision is required here. Draw carefully.' },
      { time: 25000, text: 'The walls just got a little more cooperative.' },
    ],
    bgTint: 'rgba(0,212,255,0.03)',
  },

  /* ─── 07 PENDULUM ────────────────────────────────────────── */
  {
    id: 7, name: 'PENDULUM', difficulty: 'HARD',
    inkBudget: 220, timeLimit: 80,
    par: { time: 40, ink: 55, rewinds: 1 },
    displayObjective: 'Reach the side pocket while gravity swings',
    objects: [
      lr(0.50, 0.50, 0.22, 0.04, { label: 'centre' }),
      lr(0.06, 0.42, 0.03, 0.24, { label: 'pocket_l_wall',  color: '#1e3a5f' }),
      lr(0.14, 0.55, 0.16, 0.03, { label: 'pocket_l_floor', color: '#1e3a5f' }),
      lr(0.97, 0.50, 0.03, 0.65, { label: 'wall_r' }),
      lr(0.50, 0.03, 1.00, 0.04, { label: 'ceil' }),
      lr(0.30, 0.30, 0.10, 0.03, { label: 'obs_a', color: '#2d1b69' }),
      lr(0.68, 0.35, 0.10, 0.03, { label: 'obs_b', color: '#2d1b69' }),
      lr(0.50, 0.22, 0.14, 0.03, { label: 'obs_c', color: '#2d1b69' }),
    ],
    ball: { xF: 0.50, yF: 0.42, radius: 15 },
    goal: { xF: 0.10, yF: 0.46, radius: 26 },
    glitchEvents: [
      { time: 7000,  type: 'gravity_flip', duration: 3000, message: '⚡ PENDULUM SWING ⚡' },
      { time: 14000, type: 'gravity_flip', duration: 3000, message: '⚡ PENDULUM SWING ⚡' },
      { time: 21000, type: 'gravity_flip', duration: 3000, message: '⚡ PENDULUM SWING ⚡' },
      { time: 35000, type: 'time_slow',    duration: 4000, message: '⚡ TIME DILATION ⚡'  },
    ],
    aiMessages: [
      { time: 1000,  text: 'Feel the rhythm. Time your drawing to the swings.' },
      { time: 22000, text: 'The oscillation has stopped. Now act.' },
    ],
    bgTint: 'rgba(168,85,247,0.04)',
  },

  /* ─── 08 GHOST RUN ───────────────────────────────────────── */
  {
    id: 8, name: 'GHOST RUN', difficulty: 'EXTREME',
    inkBudget: 150, timeLimit: 70,
    par: { time: 35, ink: 45, rewinds: 1 },
    displayObjective: 'Phase through the barriers to the goal',
    objects: [
      lr(0.08, 0.30, 0.14, 0.03, { label: 'start' }),
      lr(0.30, 0.50, 0.04, 0.55, { label: 'bar1', color: '#ff6b35' }),
      lr(0.54, 0.50, 0.04, 0.55, { label: 'bar2', color: '#ff6b35' }),
      lr(0.78, 0.50, 0.04, 0.55, { label: 'bar3', color: '#ff6b35' }),
      lr(0.19, 0.80, 0.22, 0.03, { label: 'floor1', color: '#1e3a5f' }),
      lr(0.43, 0.80, 0.22, 0.03, { label: 'floor2', color: '#1e3a5f' }),
      lr(0.67, 0.80, 0.22, 0.03, { label: 'floor3', color: '#1e3a5f' }),
    ],
    ball: { xF: 0.10, yF: 0.22, radius: 14 },
    goal: { xF: 0.91, yF: 0.60, radius: 26 },
    glitchEvents: [
      { time: 5000,  type: 'collision_off', duration: 2000, message: '⚡ PHASE WINDOW: GO! ⚡' },
      { time: 10000, type: 'collision_off', duration: 2000, message: '⚡ PHASE WINDOW: GO! ⚡' },
      { time: 15000, type: 'collision_off', duration: 2000, message: '⚡ PHASE WINDOW: GO! ⚡' },
      { time: 20000, type: 'collision_off', duration: 2000, message: '⚡ PHASE WINDOW: GO! ⚡' },
      { time: 25000, type: 'collision_off', duration: 2000, message: '⚡ PHASE WINDOW: GO! ⚡' },
      { time: 30000, type: 'collision_off', duration: 3000, message: '⚡ EXTENDED PHASE ⚡'    },
      { time: 40000, type: 'collision_off', duration: 3000, message: '⚡ LAST CHANCE ⚡'       },
    ],
    aiMessages: [
      { time: 1000,  text: 'The barriers are solid... most of the time.'       },
      { time: 4500,  text: 'Watch the orange walls. They will yield, briefly.' },
      { time: 31000, text: 'Three seconds. Enough for a well-placed stroke.'   },
    ],
    bgTint: 'rgba(255,107,53,0.05)',
  },

  /* ─── 09 MIRROR WORLD ────────────────────────────────────── */
  {
    id: 9, name: 'MIRROR WORLD', difficulty: 'EXTREME',
    inkBudget: 180, timeLimit: 65,
    par: { time: 35, ink: 50, rewinds: 1 },
    displayObjective: 'Bring the ball DOWN — gravity is inverted',
    objects: [
      lr(0.50, 0.08, 0.32, 0.04, { label: 'ceil_ledge', color: '#1e3a5f' }),
      lr(0.03, 0.50, 0.03, 0.80, { label: 'wall_l' }),
      lr(0.97, 0.50, 0.03, 0.80, { label: 'wall_r' }),
      lr(0.50, 0.97, 1.00, 0.04, { label: 'floor'  }),
      lr(0.25, 0.60, 0.03, 0.28, { label: 'b1', color: '#2d1b69' }),
      lr(0.50, 0.55, 0.03, 0.20, { label: 'b2', color: '#2d1b69' }),
      lr(0.75, 0.60, 0.03, 0.28, { label: 'b3', color: '#2d1b69' }),
      lr(0.37, 0.75, 0.16, 0.03, { label: 'b4', color: '#2d1b69' }),
      lr(0.63, 0.75, 0.16, 0.03, { label: 'b5', color: '#2d1b69' }),
    ],
    ball: { xF: 0.50, yF: 0.16, radius: 15 },
    goal: { xF: 0.50, yF: 0.86, radius: 28 },
    glitchEvents: [
      { time: 0,     type: 'gravity_flip',     duration: 99999, message: '⚡ MIRROR WORLD ACTIVE ⚡'    },
      { time: 30000, type: 'time_slow',         duration: 4000,  message: '⚡ TIME DILATION ⚡'          },
      { time: 50000, type: 'ai_delete_oldest',                   message: '⚡ AI: ADJUSTING STRATEGY ⚡' },
    ],
    aiMessages: [
      { time: 500,   text: 'Down is up here. Plan accordingly.'       },
      { time: 15000, text: 'Draw ramps that guide the ball downward.' },
      { time: 32000, text: 'Slow motion incoming. Use it.'            },
    ],
    bgTint: 'rgba(77,255,238,0.03)',
  },

  /* ─── 10 THE ABYSS ───────────────────────────────────────── */
  {
    id: 10, name: 'THE ABYSS', difficulty: 'NIGHTMARE',
    inkBudget: 80, timeLimit: 180,
    par: { time: 90, ink: 90, rewinds: 3 },
    displayObjective: '???',
    objects: [
      lr(0.10, 0.25, 0.12, 0.03, { label: 'p1' }),
      lr(0.30, 0.18, 0.08, 0.03, { label: 'p2' }),
      lr(0.55, 0.30, 0.10, 0.03, { label: 'p3' }),
      lr(0.75, 0.20, 0.10, 0.03, { label: 'p4' }),
      lr(0.85, 0.42, 0.10, 0.03, { label: 'p5' }),
      lr(0.60, 0.55, 0.10, 0.03, { label: 'p6', color: '#2d1b69' }),
      lr(0.35, 0.62, 0.10, 0.03, { label: 'p7', color: '#2d1b69' }),
      lr(0.15, 0.50, 0.10, 0.03, { label: 'p8', color: '#2d1b69' }),
      lr(0.02, 0.50, 0.03, 0.80, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.80, { label: 'wall_r' }),
      lr(0.50, 0.02, 1.00, 0.03, { label: 'ceil'   }),
    ],
    ball: { xF: 0.10, yF: 0.18, radius: 13 },
    goal: { xF: 0.75, yF: 0.55, radius: 22, moving: true },
    glitchEvents: [
      { time: 2000,  type: 'gravity_flip',     duration: 3500,  message: '⚡ REALITY FRACTURE ⚡'    },
      { time: 7000,  type: 'time_fast',         duration: 2000,  message: '⚡ TEMPORAL SPIKE ⚡'      },
      { time: 10000, type: 'ai_delete_oldest',                   message: '⚡ AI: ERASURE PROTOCOL ⚡' },
      { time: 13000, type: 'collision_off',     duration: 2000,  message: '⚡ PHASE ANOMALY ⚡'       },
      { time: 17000, type: 'gravity_flip',      duration: 4000,  message: '⚡ INVERSION CASCADE ⚡'   },
      { time: 22000, type: 'object_vanish',     targetLabel: 'p3', duration: 5000, message: '⚡ PLATFORM COLLAPSE ⚡' },
      { time: 25000, type: 'time_slow',         duration: 3500,  message: '⚡ TIME FRACTURE ⚡'       },
      { time: 30000, type: 'ai_delete_oldest',                   message: '⚡ AI: SECOND WAVE ⚡'     },
      { time: 35000, type: 'gravity_flip',      duration: 5000,  message: '⚡ GRAVITY STORM ⚡'       },
      { time: 42000, type: 'collision_off',     duration: 2500,  message: '⚡ PHASE RUPTURE ⚡'       },
      { time: 47000, type: 'ai_delete_oldest',                   message: '⚡ AI: THIRD STRIKE ⚡'    },
      { time: 52000, type: 'time_fast',         duration: 3000,  message: '⚡ CHRONO BURST ⚡'        },
      { time: 57000, type: 'gravity_flip',      duration: 99999, message: '⚡ PERMANENT COLLAPSE ⚡'  },
      { time: 65000, type: 'ai_delete_oldest',                   message: '⚡ AI: ENDGAME ⚡'         },
    ],
    aiMessages: [
      { time: 500,   text: 'You should not have come this far.'                      },
      { time: 8000,  text: 'Every stroke you make, I will unmake.'                   },
      { time: 20000, text: 'You are wasting ink. I will enjoy watching you run out.' },
      { time: 40000, text: 'Impressive. You still have ink. That ends now.'          },
      { time: 60000, text: 'You cannot win. This level was designed to break you.'   },
      { time: 90000, text: '...'                                                     },
    ],
    bgTint: 'rgba(255,45,85,0.06)',
  },

  /* ═══════════════════════════════════════════════════════════
     CHAPTER 2: WIND & NEW MECHANICS  (levels 11–20)
  ═══════════════════════════════════════════════════════════ */

  /* ─── 11 LABYRINTH ───────────────────────────────────────── */
  /* Dense winding maze. Players draw guide rails around corners.
     No glitches — pure navigation puzzle with tight ink budget. */
  {
    id: 11, name: 'LABYRINTH', difficulty: 'HARD',
    inkBudget: 200, timeLimit: 70,
    par: { time: 35, ink: 55, rewinds: 0 },
    displayObjective: 'Wind through the maze to reach the exit',
    objects: [
      // Outer walls
      lr(0.02, 0.50, 0.03, 0.90, { label: 'w_l',  color: '#1e3a5f' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'w_r',  color: '#1e3a5f' }),
      lr(0.50, 0.03, 1.00, 0.05, { label: 'w_t',  color: '#1e3a5f' }),
      lr(0.50, 0.97, 1.00, 0.05, { label: 'w_b',  color: '#1e3a5f' }),
      // Maze interior — horizontal shelves with gaps
      lr(0.35, 0.22, 0.65, 0.03, { label: 'm1', color: '#2d1b69' }),  // gap on left
      lr(0.62, 0.38, 0.72, 0.03, { label: 'm2', color: '#2d1b69' }),  // gap on right
      lr(0.35, 0.54, 0.65, 0.03, { label: 'm3', color: '#2d1b69' }),  // gap on left
      lr(0.62, 0.70, 0.72, 0.03, { label: 'm4', color: '#2d1b69' }),  // gap on right
      // Vertical divider in middle section
      lr(0.55, 0.31, 0.03, 0.18, { label: 'v1', color: '#1e3a5f' }),
      lr(0.40, 0.62, 0.03, 0.18, { label: 'v2', color: '#1e3a5f' }),
    ],
    ball: { xF: 0.12, yF: 0.12, radius: 13 },
    goal: { xF: 0.88, yF: 0.88, radius: 25 },
    glitchEvents: [],
    aiMessages: [
      { time: 3000,  text: 'The gaps are your path. Draw small guides to direct the ball.' },
      { time: 30000, text: 'Slippery material works well for rounding corners.' },
    ],
    bgTint: 'rgba(0,212,255,0.02)',
  },

  /* ─── 12 WIND TUNNEL ─────────────────────────────────────── */
  /* Constant rightward wind from T=0. Player must draw walls /
     angled shelves that funnel the ball up-left toward the goal.
     Introduces the wind mechanic cleanly. */
  {
    id: 12, name: 'WIND TUNNEL', difficulty: 'MEDIUM',
    inkBudget: 220, timeLimit: 60,
    par: { time: 28, ink: 50, rewinds: 1 },
    displayObjective: 'Fight the wind — reach the goal on the left',
    objects: [
      lr(0.88, 0.30, 0.18, 0.04, { label: 'start_shelf', color: '#1e3a5f' }),
      // Wind deflectors (decorative level geometry)
      lr(0.65, 0.55, 0.03, 0.30, { label: 'def1', color: '#2d1b69' }),
      lr(0.40, 0.70, 0.03, 0.25, { label: 'def2', color: '#2d1b69' }),
      lr(0.65, 0.80, 0.50, 0.03, { label: 'floor_r', color: '#1e3a5f' }),
      lr(0.10, 0.60, 0.18, 0.03, { label: 'goal_shelf', color: '#1e3a5f' }),
      lr(0.03, 0.50, 0.03, 0.80, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.80, { label: 'wall_r' }),
    ],
    ball: { xF: 0.88, yF: 0.22, radius: 15 },
    goal: { xF: 0.12, yF: 0.52, radius: 28 },
    glitchEvents: [
      { time: 0, type: 'wind_right', duration: 99999, strength: 0.75, message: '⚡ WIND DETECTED — EASTWARD FORCE ⚡' },
    ],
    aiMessages: [
      { time: 1000,  text: 'A persistent wind pushes right. Draw barriers to fight it.' },
      { time: 12000, text: 'Try angled walls to redirect the ball\'s drift.' },
      { time: 30000, text: 'The goal is sheltered. One final push.' },
    ],
    bgTint: 'rgba(77,255,238,0.04)',
  },

  /* ─── 13 ELEVATOR SHAFT ──────────────────────────────────── */
  /* Tall level — goal is at the top right. Normal gravity.
     Player must build a series of ascending ramps or a channel.
     No glitches, but the tight shaft makes precision critical. */
  {
    id: 13, name: 'ELEVATOR SHAFT', difficulty: 'MEDIUM',
    inkBudget: 250, timeLimit: 55,
    par: { time: 30, ink: 60, rewinds: 0 },
    displayObjective: 'Lift the ball to the top of the shaft',
    objects: [
      // Starting floor
      lr(0.20, 0.92, 0.38, 0.04, { label: 'floor_l', color: '#1e3a5f' }),
      // Shaft walls (narrow central column)
      lr(0.35, 0.50, 0.03, 0.80, { label: 'shaft_l', color: '#2d1b69' }),
      lr(0.65, 0.50, 0.03, 0.80, { label: 'shaft_r', color: '#2d1b69' }),
      // Anti-shortcuts — horizontal blockers inside shaft
      lr(0.50, 0.68, 0.27, 0.03, { label: 'blk1', color: '#ff6b35' }),
      lr(0.50, 0.50, 0.27, 0.03, { label: 'blk2', color: '#ff6b35' }),
      lr(0.50, 0.32, 0.27, 0.03, { label: 'blk3', color: '#ff6b35' }),
      // Top landing
      lr(0.80, 0.12, 0.35, 0.04, { label: 'top_landing', color: '#1e3a5f' }),
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
    ],
    ball: { xF: 0.14, yF: 0.82, radius: 14 },
    goal: { xF: 0.82, yF: 0.05, radius: 26 },
    glitchEvents: [
      { time: 25000, type: 'gravity_partial', duration: 6000, strength: 0.30,
        message: '⚡ LOW GRAVITY WINDOW — DRAW NOW ⚡' },
    ],
    aiMessages: [
      { time: 2000,  text: 'The orange blockers can be erased. Use your eraser tool.' },
      { time: 20000, text: 'A brief low-gravity window is coming. Prepare a ramp.' },
    ],
    bgTint: 'rgba(168,85,247,0.03)',
  },

  /* ─── 14 STICKY SITUATION ────────────────────────────────── */
  /* First level specifically designed around the Sticky material.
     The ball must be caught and redirected by sticky pads.
     Wind pushes it sideways; sticky walls stop the slide. */
  {
    id: 14, name: 'STICKY SITUATION', difficulty: 'MEDIUM',
    inkBudget: 200, timeLimit: 50,
    par: { time: 22, ink: 45, rewinds: 0 },
    displayObjective: 'Use sticky surfaces to redirect the ball',
    objects: [
      lr(0.12, 0.20, 0.20, 0.04, { label: 'start', color: '#1e3a5f' }),
      // Two angled deflectors the ball must bounce between
      lr(0.38, 0.42, 0.10, 0.03, { label: 'def_a', color: '#2d1b69' }),
      lr(0.58, 0.62, 0.10, 0.03, { label: 'def_b', color: '#2d1b69' }),
      // Deep pocket at the bottom right
      lr(0.88, 0.65, 0.03, 0.60, { label: 'pocket_r', color: '#1e3a5f' }),
      lr(0.73, 0.92, 0.32, 0.04, { label: 'pocket_f', color: '#1e3a5f' }),
      lr(0.03, 0.50, 0.03, 0.90, { label: 'wall_l' }),
    ],
    ball: { xF: 0.12, yF: 0.12, radius: 15 },
    goal: { xF: 0.80, yF: 0.78, radius: 27 },
    glitchEvents: [
      { time: 5000, type: 'wind_right', duration: 12000, strength: 0.55,
        message: '⚡ LATERAL WIND ACTIVE ⚡' },
      { time: 25000, type: 'wind_right', duration: 10000, strength: 0.55,
        message: '⚡ WIND AGAIN ⚡' },
    ],
    aiMessages: [
      { time: 1500,  text: 'Draw a sticky wall to stop the ball mid-flight.' },
      { time: 8000,  text: 'Wind pushes right. A sticky pad can anchor the ball.' },
      { time: 28000, text: 'Almost there. One sticky redirect should do it.' },
    ],
    bgTint: 'rgba(224,64,251,0.04)',
  },

  /* ─── 15 BOUNCE PALACE ───────────────────────────────────── */
  /* Introduce the Electric material. The entire floor is high-bounce.
     Ball ricochets wildly — player must draw funnels, not ramps.
     Electric lines draw the path from chaotic bounces to goal. */
  {
    id: 15, name: 'BOUNCE PALACE', difficulty: 'HARD',
    inkBudget: 180, timeLimit: 65,
    par: { time: 35, ink: 50, rewinds: 1 },
    displayObjective: 'Harness the bouncy chaos — reach the goal',
    objects: [
      // Pinball-like bumpers
      lr(0.30, 0.30, 0.08, 0.08, { label: 'bump1', color: '#ffe600' }),
      lr(0.60, 0.22, 0.08, 0.08, { label: 'bump2', color: '#ffe600' }),
      lr(0.50, 0.48, 0.08, 0.08, { label: 'bump3', color: '#ffe600' }),
      lr(0.20, 0.58, 0.08, 0.08, { label: 'bump4', color: '#ffe600' }),
      lr(0.75, 0.55, 0.08, 0.08, { label: 'bump5', color: '#ffe600' }),
      // Bouncy floor
      lr(0.50, 0.96, 1.00, 0.06, { label: 'floor_b', color: '#b5ff4d' }),
      // Walls
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
      lr(0.50, 0.02, 1.00, 0.04, { label: 'ceiling' }),
      // Goal alcove
      lr(0.88, 0.68, 0.03, 0.32, { label: 'goal_l', color: '#1e3a5f' }),
    ],
    ball: { xF: 0.50, yF: 0.12, radius: 14 },
    goal: { xF: 0.91, yF: 0.52, radius: 25 },
    glitchEvents: [
      { time: 15000, type: 'time_slow', duration: 4000,
        message: '⚡ TIME DILATION — PLAN YOUR NEXT MOVE ⚡' },
      { time: 40000, type: 'time_slow', duration: 4000,
        message: '⚡ ANOTHER WINDOW ⚡' },
    ],
    aiMessages: [
      { time: 1000,  text: 'The yellow bumpers are very bouncy. Draw deflectors, not ramps.' },
      { time: 10000, text: 'Electric material gives even more bounce. Try it on your lines.' },
      { time: 18000, text: 'Use slow-motion windows to draw precise redirects.' },
    ],
    bgTint: 'rgba(255,230,0,0.04)',
  },

  /* ─── 16 TIME SCULPTOR ───────────────────────────────────── */
  /* Three freeze windows (time_pause) interspersed with
     fast-forward phases. Player must draw complex structures
     during freeze windows, then watch them work during fast time. */
  {
    id: 16, name: 'TIME SCULPTOR', difficulty: 'HARD',
    inkBudget: 300, timeLimit: 90,
    par: { time: 55, ink: 60, rewinds: 1 },
    displayObjective: 'Sculpt your path during the freeze windows',
    objects: [
      lr(0.10, 0.25, 0.18, 0.04, { label: 'start',   color: '#1e3a5f' }),
      lr(0.50, 0.42, 0.22, 0.03, { label: 'mid_pl',  color: '#2d1b69' }),
      lr(0.30, 0.58, 0.08, 0.03, { label: 'step_a',  color: '#2d1b69' }),
      lr(0.55, 0.68, 0.08, 0.03, { label: 'step_b',  color: '#2d1b69' }),
      lr(0.72, 0.55, 0.08, 0.03, { label: 'step_c',  color: '#2d1b69' }),
      lr(0.86, 0.72, 0.20, 0.04, { label: 'landing', color: '#1e3a5f' }),
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
    ],
    ball: { xF: 0.10, yF: 0.17, radius: 15 },
    goal: { xF: 0.87, yF: 0.62, radius: 27 },
    glitchEvents: [
      { time: 3000,  type: 'time_pause',  duration: 5000, message: '⚡ TIME FROZEN — DRAW NOW ⚡'     },
      { time: 8000,  type: 'time_fast',   duration: 4000, message: '⚡ ACCELERATING ⚡'                },
      { time: 22000, type: 'time_pause',  duration: 5000, message: '⚡ FREEZE — SECOND WINDOW ⚡'     },
      { time: 27000, type: 'time_fast',   duration: 4000, message: '⚡ FAST ⚡'                        },
      { time: 45000, type: 'time_pause',  duration: 6000, message: '⚡ FINAL FREEZE — USE IT ⚡'      },
      { time: 51000, type: 'time_fast',   duration: 5000, message: '⚡ FINAL ACCELERATION ⚡'          },
    ],
    aiMessages: [
      { time: 1000,  text: 'Time will freeze shortly. Use every frozen second to draw.' },
      { time: 9500,  text: 'Watch how fast time moves now. Your drawings hold.' },
      { time: 23000, text: 'Second freeze window. Reinforce your path.' },
      { time: 46000, text: 'Last chance to perfect your design.' },
    ],
    bgTint: 'rgba(168,85,247,0.05)',
  },

  /* ─── 17 CROSS WIND ──────────────────────────────────────── */
  /* Wind alternates direction every 8 seconds (wind_oscillate).
     The player must build a symmetric path that works in both
     wind directions — a genuine engineering challenge. */
  {
    id: 17, name: 'CROSS WIND', difficulty: 'EXTREME',
    inkBudget: 200, timeLimit: 80,
    par: { time: 45, ink: 60, rewinds: 2 },
    displayObjective: 'Navigate the shifting wind to the centre goal',
    objects: [
      lr(0.50, 0.12, 0.30, 0.04, { label: 'start',   color: '#1e3a5f' }),
      lr(0.20, 0.38, 0.12, 0.03, { label: 'plat_l',  color: '#2d1b69' }),
      lr(0.80, 0.38, 0.12, 0.03, { label: 'plat_r',  color: '#2d1b69' }),
      lr(0.35, 0.60, 0.12, 0.03, { label: 'plat_ml', color: '#2d1b69' }),
      lr(0.65, 0.60, 0.12, 0.03, { label: 'plat_mr', color: '#2d1b69' }),
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
      lr(0.50, 0.97, 1.00, 0.04, { label: 'floor'   }),
    ],
    ball: { xF: 0.50, yF: 0.05, radius: 14 },
    goal: { xF: 0.50, yF: 0.82, radius: 26 },
    glitchEvents: [
      { time: 0, type: 'wind_oscillate', duration: 99999, strength: 0.65, period: 7000,
        message: '⚡ CROSSWIND ACTIVE ⚡' },
      { time: 35000, type: 'ai_delete_oldest', message: '⚡ AI: REMOVING OLD LINES ⚡' },
    ],
    aiMessages: [
      { time: 500,   text: 'The wind shifts every 7 seconds. Draw paths that work both ways.' },
      { time: 14000, text: 'Try a funnel shape — wide at top, narrow below.' },
      { time: 36000, text: 'I\'ve deleted your oldest stroke. Adapt.' },
    ],
    bgTint: 'rgba(77,255,238,0.05)',
  },

  /* ─── 18 THE PLANNER ─────────────────────────────────────── */
  /* Drawing is DISABLED during live phases.
     Three freeze windows (time_pause) are the ONLY times you can draw.
     Tests whether players can pre-plan their entire solution. */
  {
    id: 18, name: 'THE PLANNER', difficulty: 'EXTREME',
    inkBudget: 280, timeLimit: 100,
    par: { time: 60, ink: 50, rewinds: 1 },
    displayObjective: 'Draw ONLY during freeze windows',
    objects: [
      lr(0.10, 0.22, 0.18, 0.04, { label: 'launch',  color: '#1e3a5f' }),
      lr(0.40, 0.40, 0.15, 0.03, { label: 'step1',   color: '#2d1b69' }),
      lr(0.62, 0.56, 0.12, 0.03, { label: 'step2',   color: '#2d1b69' }),
      lr(0.44, 0.70, 0.12, 0.03, { label: 'step3',   color: '#2d1b69' }),
      lr(0.78, 0.80, 0.18, 0.04, { label: 'landing', color: '#1e3a5f' }),
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
    ],
    ball: { xF: 0.10, yF: 0.14, radius: 15 },
    goal: { xF: 0.80, yF: 0.70, radius: 27 },
    glitchEvents: [
      // Start locked
      { time: 0,     type: 'drawing_disabled', duration: 4000,  message: '⚡ DRAWING LOCKED — STUDY THE LEVEL ⚡' },
      { time: 4000,  type: 'time_pause',        duration: 6000,  message: '⚡ DRAW WINDOW 1/3 ⚡'                 },
      { time: 10000, type: 'drawing_disabled',  duration: 8000,  message: '⚡ DRAWING LOCKED ⚡'                  },
      { time: 18000, type: 'time_pause',        duration: 6000,  message: '⚡ DRAW WINDOW 2/3 ⚡'                 },
      { time: 24000, type: 'drawing_disabled',  duration: 10000, message: '⚡ DRAWING LOCKED ⚡'                  },
      { time: 34000, type: 'time_pause',        duration: 7000,  message: '⚡ FINAL DRAW WINDOW 3/3 ⚡'           },
      { time: 41000, type: 'drawing_disabled',  duration: 99999, message: '⚡ ALL DRAWING LOCKED — FINAL RUN ⚡'  },
    ],
    aiMessages: [
      { time: 500,   text: 'Plan first. Your drawing windows are short and finite.' },
      { time: 5000,  text: 'First window open. Draw your first ramp.' },
      { time: 11000, text: 'Observe the result. What needs correcting?' },
      { time: 19000, text: 'Second window. Adjust your plan.' },
      { time: 35000, text: 'Final window. Make it count.' },
      { time: 42000, text: 'The pen is gone. Only your work remains.' },
    ],
    bgTint: 'rgba(255,45,85,0.04)',
  },

  /* ─── 19 STORM SURGE ─────────────────────────────────────── */
  /* Wind + gravity flips + AI deletions cascade simultaneously.
     The most chaotic level outside the final boss.
     Moving goal adds an extra layer of timing. */
  {
    id: 19, name: 'STORM SURGE', difficulty: 'NIGHTMARE',
    inkBudget: 150, timeLimit: 120,
    par: { time: 70, ink: 70, rewinds: 3 },
    displayObjective: 'Survive the storm — reach the shifting goal',
    objects: [
      lr(0.15, 0.25, 0.20, 0.04, { label: 'start',   color: '#1e3a5f' }),
      lr(0.50, 0.40, 0.16, 0.03, { label: 'mid',     color: '#2d1b69' }),
      lr(0.80, 0.55, 0.16, 0.03, { label: 'right',   color: '#2d1b69' }),
      lr(0.30, 0.65, 0.16, 0.03, { label: 'lower_l', color: '#2d1b69' }),
      lr(0.62, 0.72, 0.14, 0.03, { label: 'lower_r', color: '#2d1b69' }),
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
      lr(0.50, 0.97, 1.00, 0.04, { label: 'floor'   }),
      lr(0.50, 0.02, 1.00, 0.04, { label: 'ceiling' }),
    ],
    ball: { xF: 0.15, yF: 0.17, radius: 14 },
    goal: { xF: 0.78, yF: 0.30, radius: 24, moving: true },
    glitchEvents: [
      { time: 2000,  type: 'wind_right',      duration: 6000,  strength: 0.8,  message: '⚡ EASTWIND ⚡'          },
      { time: 9000,  type: 'gravity_flip',    duration: 5000,               message: '⚡ GRAVITY FLIP ⚡'         },
      { time: 15000, type: 'wind_left',       duration: 6000,  strength: 0.8,  message: '⚡ WESTWIND ⚡'          },
      { time: 22000, type: 'ai_delete_oldest',                               message: '⚡ AI: FIRST ERASURE ⚡'   },
      { time: 25000, type: 'gravity_flip',    duration: 4000,               message: '⚡ FLIP AGAIN ⚡'           },
      { time: 30000, type: 'wind_oscillate',  duration: 10000, strength: 0.6, period: 3000, message: '⚡ TURBULENCE ⚡' },
      { time: 41000, type: 'ai_delete_oldest',                               message: '⚡ AI: SECOND ERASURE ⚡'  },
      { time: 45000, type: 'gravity_flip',    duration: 5000,               message: '⚡ INVERSION ⚡'            },
      { time: 52000, type: 'wind_right',      duration: 99999, strength: 1.0, message: '⚡ PERMANENT STORM ⚡'   },
      { time: 60000, type: 'ai_delete_oldest',                               message: '⚡ AI: FINAL ERASURE ⚡'   },
      { time: 70000, type: 'ink_restore',     amount: 25,                    message: '⚡ SYSTEM: INK RESTORED ⚡' },
    ],
    aiMessages: [
      { time: 500,   text: 'A real storm is coming. Brace yourself.' },
      { time: 10000, text: 'The wind and gravity fight each other. Use it.' },
      { time: 23000, text: 'I deleted your oldest line. How\'s your plan holding up?' },
      { time: 53000, text: 'The wind is permanent now. Draw angled walls.' },
      { time: 71000, text: 'A gift — extra ink. Because you\'ve earned it.' },
    ],
    bgTint: 'rgba(0,212,255,0.06)',
  },

  /* ─── 20 FINAL GLITCH ────────────────────────────────────── */
  /* The true final boss. Everything fires. Ink is critically scarce.
     Moving goal. AI deletes every 8 seconds. Wind oscillates.
     Gravity flips are permanent after T=40s.
     An ink_restore at T=60s gives one last lifeline.
     Solving this is a genuine achievement. */
  {
    id: 20, name: 'FINAL GLITCH', difficulty: 'NIGHTMARE',
    inkBudget: 70, timeLimit: 240,
    par: { time: 120, ink: 95, rewinds: 4 },
    displayObjective: '[ CLASSIFIED ]',
    objects: [
      // Sparse scaffolding — the player must build almost everything
      lr(0.08, 0.18, 0.12, 0.03, { label: 'p_a' }),
      lr(0.28, 0.12, 0.08, 0.03, { label: 'p_b' }),
      lr(0.50, 0.22, 0.08, 0.03, { label: 'p_c' }),
      lr(0.72, 0.14, 0.08, 0.03, { label: 'p_d' }),
      lr(0.88, 0.30, 0.08, 0.03, { label: 'p_e' }),
      lr(0.68, 0.45, 0.08, 0.03, { label: 'p_f', color: '#2d1b69' }),
      lr(0.45, 0.55, 0.08, 0.03, { label: 'p_g', color: '#2d1b69' }),
      lr(0.25, 0.48, 0.08, 0.03, { label: 'p_h', color: '#2d1b69' }),
      lr(0.15, 0.65, 0.08, 0.03, { label: 'p_i', color: '#2d1b69' }),
      lr(0.40, 0.72, 0.08, 0.03, { label: 'p_j', color: '#2d1b69' }),
      lr(0.65, 0.68, 0.08, 0.03, { label: 'p_k', color: '#2d1b69' }),
      lr(0.85, 0.60, 0.08, 0.03, { label: 'p_l', color: '#2d1b69' }),
      // Boundaries
      lr(0.02, 0.50, 0.03, 0.90, { label: 'wall_l' }),
      lr(0.98, 0.50, 0.03, 0.90, { label: 'wall_r' }),
      lr(0.50, 0.02, 1.00, 0.04, { label: 'ceiling' }),
      lr(0.50, 0.98, 1.00, 0.04, { label: 'floor'   }),
    ],
    ball: { xF: 0.08, yF: 0.10, radius: 13 },
    goal: { xF: 0.75, yF: 0.50, radius: 22, moving: true },
    glitchEvents: [
      // Early phase — establish chaos
      { time: 3000,  type: 'wind_right',      duration: 7000,  strength: 0.7,  message: '⚡ EASTWIND ⚡'                },
      { time: 8000,  type: 'ai_delete_oldest',                               message: '⚡ AI: INITIATING ⚡'            },
      { time: 11000, type: 'gravity_flip',    duration: 4000,               message: '⚡ FLIP ⚡'                       },
      { time: 16000, type: 'wind_left',       duration: 6000,  strength: 0.7,  message: '⚡ WESTWIND ⚡'                },
      { time: 22000, type: 'collision_off',   duration: 2000,               message: '⚡ PHASE ⚡'                      },
      { time: 25000, type: 'time_fast',       duration: 3000,               message: '⚡ ACCELERATION ⚡'               },
      // Mid phase — deletion wave
      { time: 30000, type: 'ai_delete_oldest',                               message: '⚡ AI: SECOND STRIKE ⚡'         },
      { time: 33000, type: 'wind_oscillate',  duration: 12000, strength: 0.7, period: 2500, message: '⚡ TURBULENCE ⚡' },
      { time: 38000, type: 'gravity_flip',    duration: 5000,               message: '⚡ INVERSION ⚡'                  },
      { time: 44000, type: 'ai_delete_oldest',                               message: '⚡ AI: THIRD STRIKE ⚡'          },
      { time: 47000, type: 'object_vanish',   targetLabel: 'p_c', duration: 8000, message: '⚡ PLATFORM COLLAPSE ⚡'    },
      { time: 52000, type: 'time_slow',       duration: 4000,               message: '⚡ DILATION ⚡'                   },
      // Late phase — permanent destabilisation
      { time: 58000, type: 'ai_delete_oldest',                               message: '⚡ AI: FOURTH STRIKE ⚡'         },
      { time: 60000, type: 'ink_restore',     amount: 20,                    message: '⚡ SYSTEM: 20 INK RESTORED ⚡'   },
      { time: 63000, type: 'gravity_flip',    duration: 99999,              message: '⚡ PERMANENT INVERSION ⚡'        },
      { time: 68000, type: 'wind_right',      duration: 99999, strength: 0.8, message: '⚡ PERMANENT STORM ⚡'          },
      { time: 75000, type: 'ai_delete_oldest',                               message: '⚡ AI: FIFTH STRIKE ⚡'          },
      { time: 85000, type: 'collision_off',   duration: 3000,               message: '⚡ FINAL PHASE WINDOW ⚡'         },
      { time: 95000, type: 'ai_delete_oldest',                               message: '⚡ AI: ENDGAME PROTOCOL ⚡'      },
      { time: 110000, type: 'drawing_disabled', duration: 5000,             message: '⚡ AI: PENULTIMATE LOCK ⚡'       },
    ],
    aiMessages: [
      { time: 500,    text: 'You came back. I didn\'t think you would.' },
      { time: 9000,   text: 'Each stroke you draw, I study. And delete.' },
      { time: 24000,  text: 'The phase window is brief. Did you use it?' },
      { time: 32000,  text: 'Third deletion coming. I hope you\'re watching.' },
      { time: 53000,  text: 'Slow time. Your last window to rebuild.' },
      { time: 61000,  text: 'A gift of ink. I am not entirely without mercy.' },
      { time: 64000,  text: 'Gravity is now permanently inverted. Adapt or fail.' },
      { time: 76000,  text: 'I am running out of things to take from you.' },
      { time: 96000,  text: 'You are still here. Remarkable.' },
      { time: 120000, text: '...' },
      { time: 150000, text: 'I see now. You will not stop.' },
      { time: 180000, text: 'Then neither will I.' },
    ],
    bgTint: 'rgba(255,45,85,0.08)',
  },

]; // end LEVELS

/* ═══════════════════════════════════════════════════════════════
   LOOKUP + SERIALIZATION
═══════════════════════════════════════════════════════════════ */
window.getLevelById = (id) => window.LEVELS.find(l => l.id === id) ?? null;

window.serializeLevel   = (level) => JSON.stringify(level, null, 2);

window.deserializeLevel = (json) => {
  const l = JSON.parse(json);
  if (!l.id || !l.name || !Array.isArray(l.objects) || !l.ball || !l.goal) {
    throw new Error('Invalid level: missing required fields (id, name, objects, ball, goal)');
  }
  l.inkBudget        = l.inkBudget        ?? 200;
  l.timeLimit        = l.timeLimit        ?? 60;
  l.difficulty       = l.difficulty       ?? 'CUSTOM';
  l.displayObjective = l.displayObjective ?? 'Reach the goal';
  l.glitchEvents     = l.glitchEvents     ?? [];
  l.aiMessages       = l.aiMessages       ?? [];
  l.bgTint           = l.bgTint           ?? null;
  l.par              = l.par              ?? { time: 60, ink: 60, rewinds: 2 };
  return l;
};
