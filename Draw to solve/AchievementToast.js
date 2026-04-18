/**
 * AchievementToast.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Shows an animated slide-in toast when an achievement is unlocked.
 *
 * DESIGN
 *   • Slides in from the top-right corner.
 *   • Displays the achievement icon, title, and description.
 *   • Auto-dismisses after 4 seconds with a slide-out animation.
 *   • Queues multiple unlocks so they never overlap.
 *   • Self-contained — injects its own CSS and DOM.
 *   • No external dependencies beyond the event bus.
 *
 * USAGE
 *   new AchievementToast(G.bus);   // self-contained — no ref needed
 *
 * EVENTS CONSUMED
 *   'achievement:unlock'  { id, ach: { icon, title, desc } }
 * ─────────────────────────────────────────────────────────────────
 */
window.AchievementToast = class AchievementToast {

  static DISPLAY_MS = 4000;   // how long each toast is visible
  static ANIM_MS    = 380;    // slide-in / slide-out duration

  constructor(bus) {
    this.bus    = bus;
    this._queue = [];
    this._busy  = false;
    this._el    = null;

    this._injectCSS();
    this._buildDOM();
    this._bind();
  }

  // ─── DOM setup ───────────────────────────────────────────────
  _buildDOM() {
    const el = document.createElement('div');
    el.id    = 'ach-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="acht-icon"  id="acht-icon" aria-hidden="true"></div>
      <div class="acht-body">
        <div class="acht-label">ACHIEVEMENT UNLOCKED</div>
        <div class="acht-title" id="acht-title"></div>
        <div class="acht-desc"  id="acht-desc"></div>
      </div>
      <div class="acht-bar" id="acht-bar"></div>
    `;
    // Insert into the game container so it sits above everything
    const container = document.getElementById('game-container') ?? document.body;
    container.appendChild(el);
    this._el = el;
  }

  _injectCSS() {
    if (document.getElementById('acht-css')) return;
    const s = document.createElement('style');
    s.id = 'acht-css';
    s.textContent = `
#ach-toast {
  position: absolute;
  top: 64px;           /* below HUD */
  right: -340px;       /* starts off-screen */
  width: min(310px, 88vw);
  background: rgba(13, 18, 32, 0.97);
  border: 1px solid rgba(255, 230, 0, 0.45);
  border-left: 3px solid #ffe600;
  z-index: 300;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px 10px;
  pointer-events: none;
  overflow: hidden;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 4px 24px rgba(255, 230, 0, 0.15);
  transition: right 0.38s cubic-bezier(0.22, 1, 0.36, 1);
}
#ach-toast.visible {
  right: 12px;
}
.acht-icon {
  font-size: 28px;
  line-height: 1;
  flex-shrink: 0;
  filter: drop-shadow(0 0 6px rgba(255, 230, 0, 0.6));
  animation: acht-pop 0.4s ease;
}
@keyframes acht-pop {
  0%   { transform: scale(0.4) rotate(-15deg); opacity: 0; }
  60%  { transform: scale(1.2) rotate(5deg); }
  100% { transform: scale(1) rotate(0); opacity: 1; }
}
.acht-body {
  flex: 1;
  min-width: 0;
}
.acht-label {
  font-family: 'Orbitron', monospace;
  font-size: 8px;
  letter-spacing: 3px;
  color: #ffe600;
  margin-bottom: 3px;
  opacity: 0.85;
}
.acht-title {
  font-family: 'Orbitron', monospace;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #e2e8f0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.acht-desc {
  font-family: 'Share Tech Mono', monospace;
  font-size: 10px;
  color: #718096;
  margin-top: 2px;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* Progress bar that drains to show time remaining */
.acht-bar {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  width: 100%;
  background: #ffe600;
  transform-origin: left;
  transform: scaleX(1);
}
.acht-bar.draining {
  transition: transform var(--acht-dur, 4s) linear;
  transform: scaleX(0);
}
    `;
    document.head.appendChild(s);
  }

  // ─── Bus subscription ─────────────────────────────────────────
  _bind() {
    this.bus.on('achievement:unlock', ({ ach }) => {
      this._queue.push(ach);
      if (!this._busy) this._showNext();
    });
  }

  // ─── Queue processing ─────────────────────────────────────────
  _showNext() {
    if (!this._queue.length) { this._busy = false; return; }
    this._busy = true;
    const ach  = this._queue.shift();
    this._show(ach);
  }

  _show(ach) {
    const el     = this._el;
    const bar    = document.getElementById('acht-bar');
    const iconEl = document.getElementById('acht-icon');
    const titleEl= document.getElementById('acht-title');
    const descEl = document.getElementById('acht-desc');

    if (!el) return;

    // Populate content
    if (iconEl)  iconEl.textContent  = ach.icon  ?? '🏆';
    if (titleEl) titleEl.textContent = ach.title ?? 'Achievement';
    if (descEl)  descEl.textContent  = ach.desc  ?? '';

    // Reset progress bar
    if (bar) {
      bar.classList.remove('draining');
      bar.style.setProperty('--acht-dur', (AchievementToast.DISPLAY_MS / 1000) + 's');
      bar.style.transform = 'scaleX(1)';
    }

    // Slide in
    el.classList.add('visible');

    // Start bar drain (next tick so transition fires)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        bar?.classList.add('draining');
      });
    });

    // Auto-dismiss
    this._dismissTO = setTimeout(() => this._hide(), AchievementToast.DISPLAY_MS);
  }

  _hide() {
    const el = this._el;
    if (!el) return;

    // Slide out
    el.classList.remove('visible');

    // Wait for slide-out animation, then show next in queue
    setTimeout(() => {
      const bar = document.getElementById('acht-bar');
      if (bar) bar.classList.remove('draining');
      this._showNext();
    }, AchievementToast.ANIM_MS + 40);
  }
};
