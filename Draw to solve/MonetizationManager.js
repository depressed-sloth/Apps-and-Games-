/**
 * MonetizationManager.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Crystal economy, rewarded ads, daily login rewards, shop, and
 * continue-after-fail dialog — all self-contained.
 *
 * CRYSTAL ECONOMY (no dark patterns — generous free income)
 * ──────────────────────────────────────────────────────────
 *   EARN  ★ per star at win (1-3), +5 first clear, +2 perfect run
 *         🏆 +3 per achievement unlock
 *         🎁 Daily login streak (10→60 crystals over 7 days)
 *         📺 +5 bonus crystals after watching a rewarded ad
 *
 *   SPEND 💧 Ink Refill         — 40 crystals (mid-level)
 *         ⏱ +45 Seconds        — 20 crystals (mid-level)
 *         ⏭ Skip Level         — 80 crystals (coward mode)
 *         ↩ Continue after fail — 60 crystals (or free rewarded ad)
 *         💎 IAP crystal packs  — real money (stubs for production)
 *
 * REWARDED ADS
 * ────────────
 *   Browser: 5-second simulated countdown (placeholder UI)
 *   Native:  Drop in Capacitor AdMob calls inside _runNativeAd()
 *
 * INTEGRATION POINTS (wired in main.js)
 *   G.mono = new MonetizationManager(G.bus)  — in DOMContentLoaded
 *   G.mono.maybeShowDaily()                  — after audio unlock
 *   G.mono.awardWin(stars, levelId)          — called on LEVEL_WIN
 *
 * EVENTS EMITTED
 *   'mono:gems'   { total, delta, why }   — balance changed
 *
 * EVENTS CONSUMED
 *   LEVEL_WIN, LEVEL_FAIL, LEVEL_START, INK_EMPTY, 'achievement:unlock'
 * ─────────────────────────────────────────────────────────────────
 */
window.MonetizationManager = class MonetizationManager {

  static SAVE_KEY = 'dr_mono_v1';

  /** Crystals awarded per day on a consecutive login streak (day 1–7, then loops) */
  static DAILY = [10, 15, 20, 25, 30, 40, 60];

  /** Shop item catalogue */
  static SHOP = [
    // ── In-game boosts (spend crystals) ──────────────────────
    {
      id: 'ink_refill',
      icon: '💧', name: 'INK REFILL',
      desc: 'Restore ink to 100% right now.',
      type: 'crystal', cost: 40,
    },
    {
      id: 'time_extend',
      icon: '⏱', name: '+45 SECONDS',
      desc: 'Add 45 seconds to the level timer.',
      type: 'crystal', cost: 20,
    },
    {
      id: 'skip_level',
      icon: '⏭', name: 'SKIP LEVEL',
      desc: 'Auto-complete current level with 1 ★.',
      type: 'crystal', cost: 80,
    },
    // ── IAP crystal packs (real money — stubs) ───────────────
    {
      id: 'iap_100',
      icon: '💎', name: '100 CRYSTALS',
      desc: 'Starter pack. Support development!',
      type: 'iap', cost: 0.99, grant: 100,
    },
    {
      id: 'iap_500',
      icon: '💎💎', name: '500 CRYSTALS',
      desc: 'Best value. Five times the crystals.',
      type: 'iap', cost: 3.99, grant: 500,
    },
    {
      id: 'iap_1200',
      icon: '💎💎💎', name: '1200 CRYSTALS',
      desc: 'The completionist bundle.',
      type: 'iap', cost: 7.99, grant: 1200,
    },
  ];

  /** Crystal cost for a paid continue after fail */
  static CONTINUE_COST = 60;
  /** Simulated ad length in seconds */
  static AD_SECS = 5;

  // ─────────────────────────────────────────────────────────────
  constructor(bus) {
    this.bus   = bus;
    this._d    = this._load();
    this._adIv = null;

    this._injectCSS();
    this._buildAllDOM();
    this._bindBus();

    // Initial display sync
    this._syncDisplays();
  }

  // ═══════════════════════════════════════════════════════════════
  //  PERSISTENCE
  // ═══════════════════════════════════════════════════════════════

  _load() {
    try {
      const raw = localStorage.getItem(MonetizationManager.SAVE_KEY);
      const d   = raw ? JSON.parse(raw) : {};
      return {
        gems:      d.gems      ?? 50,    // 50 crystal welcome gift
        lastDaily: d.lastDaily ?? null,  // ISO date string
        streak:    d.streak    ?? 0,
        adUsed:    d.adUsed    ?? {},    // { [levelId]: true } — free ad continue claimed
      };
    } catch {
      return { gems: 50, lastDaily: null, streak: 0, adUsed: {} };
    }
  }

  _persist() {
    try { localStorage.setItem(MonetizationManager.SAVE_KEY, JSON.stringify(this._d)); } catch {}
  }

  // ═══════════════════════════════════════════════════════════════
  //  CRYSTAL WALLET
  // ═══════════════════════════════════════════════════════════════

  get gems() { return this._d.gems; }

  /**
   * Award crystals to the player.
   * @param {number} n     — amount to add
   * @param {string} why   — reason label (for analytics/debugging)
   */
  earn(n, why = '') {
    n = Math.max(0, Math.round(n));
    if (!n) return;
    this._d.gems += n;
    this._persist();
    this.bus.emit('mono:gems', { total: this._d.gems, delta: n, why });
    this._syncDisplays();
    this._floatGems(n);
  }

  /**
   * Attempt to spend crystals.
   * @returns {boolean} true if successful, false if insufficient balance
   */
  spend(n) {
    n = Math.max(0, Math.round(n));
    if (this._d.gems < n) return false;
    this._d.gems -= n;
    this._persist();
    this.bus.emit('mono:gems', { total: this._d.gems, delta: -n });
    this._syncDisplays();
    return true;
  }

  // ═══════════════════════════════════════════════════════════════
  //  DAILY REWARD
  // ═══════════════════════════════════════════════════════════════

  _todayStr() { return new Date().toDateString(); }

  _canClaimToday() {
    return !this._d.lastDaily ||
      this._todayStr() !== new Date(this._d.lastDaily).toDateString();
  }

  /**
   * Check if a daily reward is available and show it.
   * Call after the first user gesture (audio unlock).
   */
  maybeShowDaily() {
    if (!this._canClaimToday()) return;

    // Break streak if more than 48 hours have elapsed
    if (this._d.lastDaily) {
      const msAgo = Date.now() - new Date(this._d.lastDaily).getTime();
      if (msAgo > 172_800_000) this._d.streak = 0;
    }

    this._d.streak++;
    this._d.lastDaily = new Date().toISOString();
    this._persist();

    const idx  = Math.min(this._d.streak - 1, MonetizationManager.DAILY.length - 1);
    const gems = MonetizationManager.DAILY[idx];
    this.earn(gems, 'daily');

    this._showDailyPopup(gems, this._d.streak);
  }

  // ═══════════════════════════════════════════════════════════════
  //  REWARDED AD
  // ═══════════════════════════════════════════════════════════════

  /**
   * Show a rewarded ad. Calls onRewarded() after full view.
   * In production swap the body of this method with native AdMob calls.
   */
  showAd(onRewarded, onCancelled) {
    // ── Native AdMob hook (Capacitor) ─────────────────────────
    // const { AdMob } = window.Capacitor?.Plugins ?? {};
    // if (AdMob) { this._runNativeAd(AdMob, onRewarded, onCancelled); return; }

    // ── Simulated browser ad ──────────────────────────────────
    this._runSimulatedAd(onRewarded, onCancelled);
  }

  _runSimulatedAd(onRewarded, onCancelled) {
    const overlay = document.getElementById('mono-ad');
    const bar     = document.getElementById('mono-ad-bar');
    const numEl   = document.getElementById('mono-ad-num');
    const closeEl = document.getElementById('mono-ad-close');
    if (!overlay) { onRewarded?.(); return; }

    clearInterval(this._adIv);
    overlay.classList.remove('hidden');

    let s = MonetizationManager.AD_SECS;
    if (numEl)  numEl.textContent  = s;
    if (bar)    bar.style.width    = '0%';
    if (closeEl) closeEl.style.display = 'none';

    this._adIv = setInterval(() => {
      s--;
      const pct = (1 - s / MonetizationManager.AD_SECS) * 100;
      if (numEl) numEl.textContent = Math.max(0, s);
      if (bar)   bar.style.width   = pct + '%';

      if (s <= 0) {
        clearInterval(this._adIv);
        if (closeEl) closeEl.style.display = 'block';
        overlay.classList.add('hidden');
        // Small bonus crystals for watching
        this.earn(5, 'ad_bonus');
        onRewarded?.();
      }
    }, 1000);

    closeEl?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      clearInterval(this._adIv);
      overlay.classList.add('hidden');
      onCancelled?.();
    }, { once: true });
  }

  // Stub for real native ad integration
  // _runNativeAd(AdMob, onRewarded, onCancelled) {
  //   AdMob.prepareRewardVideoAd({ adId: 'ca-app-pub-XXXXXXXX/XXXXXXXX' })
  //     .then(() => AdMob.showRewardVideoAd())
  //     .then(({ type, amount }) => { this.earn(5,'ad_bonus'); onRewarded?.(); })
  //     .catch(() => onCancelled?.());
  // }

  // ═══════════════════════════════════════════════════════════════
  //  CONTINUE AFTER FAIL
  // ═══════════════════════════════════════════════════════════════

  /**
   * Show the continue-after-fail dialog on top of the fail overlay.
   * @param {number} levelId — current level id
   */
  showContinue(levelId) {
    const el       = document.getElementById('mono-continue');
    const adBtn    = document.getElementById('mono-con-ad');
    const gemBtn   = document.getElementById('mono-con-gem');
    const retryBtn = document.getElementById('mono-con-retry');
    const menuBtn  = document.getElementById('mono-con-menu');
    const costEl   = document.getElementById('mono-con-cost');
    if (!el) return;

    // Free ad continue: only once per level per session
    const adFree = !this._d.adUsed[levelId];
    if (adBtn) adBtn.style.display = adFree ? '' : 'none';

    if (costEl) costEl.textContent = MonetizationManager.CONTINUE_COST;

    const canAfford = this.gems >= MonetizationManager.CONTINUE_COST;
    if (gemBtn) {
      gemBtn.disabled    = !canAfford;
      gemBtn.style.opacity = canAfford ? '1' : '0.4';
    }

    el.classList.remove('hidden');

    const close = () => el.classList.add('hidden');

    adBtn?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      close();
      this._d.adUsed[levelId] = true;
      this._persist();
      this.showAd(() => this._doRestart(true), () => {});
    }, { once: true });

    gemBtn?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (!this.spend(MonetizationManager.CONTINUE_COST)) return;
      close();
      this._doRestart(true);
    }, { once: true });

    retryBtn?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      close();
      this._doRestart(false);
    }, { once: true });

    menuBtn?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      close();
      // Use the exposed _goState from main.js
      window._goState?.('MENU');
    }, { once: true });
  }

  /** Restart the current level, optionally granting full ink (the continue bonus). */
  _doRestart(withInkBonus) {
    const G = window.G;
    if (!G?.levelConfig) return;
    window._startLevel(G.levelConfig);
    if (withInkBonus) {
      setTimeout(() => {
        G?.draw?.refillInk();
      }, 200);
    }
  }

  // ═══════════════════════════════════════════════════════════════
  //  INK RESCUE PROMPT
  // ═══════════════════════════════════════════════════════════════

  _offerInkRescue() {
    const G = window.G;
    if (!G || G.state !== 'PLAYING') return;
    if (G._inkRescued) return;  // only once per level run
    if (G.draw && G.draw.ink > 0) return; // ink may have been restored already

    G._inkRescued = true;

    const el = document.getElementById('mono-ink-rescue');
    if (!el) return;
    el.classList.remove('hidden');

    const hide = () => el.classList.add('hidden');
    const autoTO = setTimeout(hide, 8000); // auto-dismiss after 8s

    document.getElementById('mono-ink-ad')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      clearTimeout(autoTO); hide();
      this.showAd(() => {
        G?.draw?.refillInk();
      }, () => {});
    }, { once: true });

    document.getElementById('mono-ink-gem')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      if (!this.spend(30)) {
        this._shopMsg('NOT ENOUGH CRYSTALS 💎', false);
        return;
      }
      clearTimeout(autoTO); hide();
      G?.draw?.refillInk();
    }, { once: true });

    document.getElementById('mono-ink-dismiss')?.addEventListener('pointerup', (e) => {
      e.preventDefault();
      clearTimeout(autoTO); hide();
    }, { once: true });
  }

  // ═══════════════════════════════════════════════════════════════
  //  SHOP
  // ═══════════════════════════════════════════════════════════════

  /** Call when entering the shop screen to rebuild with current balance. */
  rebuildShop() {
    const body = document.getElementById('mono-shop-body');
    if (!body) return;
    body.innerHTML = '';

    // Balance card
    body.insertAdjacentHTML('beforeend', `
      <div class="mono-balance">
        <span class="mono-bal-icon">💎</span>
        <span class="mono-crystal-count mono-bal-num">${this.gems}</span>
        <span class="mono-bal-lbl">CRYSTALS</span>
      </div>
    `);

    // Free earning info
    body.insertAdjacentHTML('beforeend', `
      <div class="mono-earn-info">
        <div class="mono-earn-title">FREE WAYS TO EARN 💎</div>
        <div>⭐ Win a level — 1 to 3 crystals</div>
        <div>🏁 First clear bonus — +5 crystals</div>
        <div>✨ Perfect run (3★) — +2 extra</div>
        <div>🏆 Achievement unlock — +3 each</div>
        <div>🎁 Daily login streak — 10 to 60</div>
        <div>📺 Rewarded ads — +5 each time</div>
      </div>
    `);

    // Boosts section
    body.insertAdjacentHTML('beforeend', `<div class="mono-sec-hdr">⚡ IN-GAME BOOSTS</div>`);
    MonetizationManager.SHOP
      .filter(i => i.type === 'crystal')
      .forEach(item => body.appendChild(this._buildShopCard(item)));

    // IAP section
    body.insertAdjacentHTML('beforeend', `<div class="mono-sec-hdr">💎 GET CRYSTALS</div>`);
    MonetizationManager.SHOP
      .filter(i => i.type === 'iap')
      .forEach(item => body.appendChild(this._buildShopCard(item)));

    // Status message
    const msg = document.createElement('div');
    msg.id = 'mono-shop-msg';
    msg.className = 'mono-shop-msg';
    body.appendChild(msg);
  }

  _buildShopCard(item) {
    const card = document.createElement('div');
    card.className = 'mono-shop-card';

    const btnHtml = item.type === 'iap'
      ? `<span class="mono-iap-price">$${item.cost.toFixed(2)}</span>`
      : `<span class="mono-gem-price">💎 ${item.cost}</span>`;

    card.innerHTML = `
      <span class="mono-card-icon">${item.icon}</span>
      <div class="mono-card-info">
        <div class="mono-card-name">${item.name}</div>
        <div class="mono-card-desc">${item.desc}</div>
      </div>
      ${btnHtml}
    `;
    card.addEventListener('pointerup', (e) => { e.preventDefault(); this.buyItem(item.id); });
    return card;
  }

  buyItem(id) {
    const item = MonetizationManager.SHOP.find(s => s.id === id);
    if (!item) return;

    if (item.type === 'iap') {
      this._handleIAP(item);
      return;
    }

    if (!this.spend(item.cost)) {
      this._shopMsg('NOT ENOUGH CRYSTALS 💎', false);
      return;
    }

    this._applyBoost(item);
    this._shopMsg(`${item.icon} ${item.name} APPLIED!`, true);
  }

  _applyBoost(item) {
    const G = window.G;
    switch (item.id) {
      case 'ink_refill':
        G?.draw?.refillInk();
        break;

      case 'time_extend':
        // Extend the timer limit and shift the start anchor forward
        if (G?.ui) {
          G.ui._timerLimit = (G.ui._timerLimit ?? 0) + 45;
        }
        break;

      case 'skip_level':
        if (G?.levelConfig && G.state === 'PLAYING') {
          // Record a 1-star completion then trigger win
          window.Save?.recordCompletion(G.levelConfig, { timeS: 9999, inkPct: 99, rewinds: 99 });
          G.bus.emit(window.EVENTS.BALL_IN_GOAL, {});
        } else {
          this._shopMsg('ONLY AVAILABLE DURING A LEVEL', false);
          // Refund
          this.earn(item.cost, 'refund');
        }
        break;
    }
  }

  /** IAP stub — in production replace with Capacitor's InAppPurchase2 / Google Play Billing */
  _handleIAP(item) {
    const confirmed = confirm(
      `Purchase "${item.name}" for $${item.cost.toFixed(2)}?\n\n` +
      `⚠ IAP not live in this build.\n` +
      `Tap OK to receive ${item.grant} crystals for testing.`
    );
    if (confirmed) {
      this.earn(item.grant, 'iap_test');
      this._shopMsg(`+${item.grant} 💎 CRYSTALS ADDED!`, true);
    }
  }

  _shopMsg(text, ok) {
    const el = document.getElementById('mono-shop-msg');
    if (!el) return;
    el.textContent   = text;
    el.style.color   = ok ? '#39ff14' : '#ff2d55';
    el.style.opacity = '1';
    clearTimeout(this._shopMsgTO);
    this._shopMsgTO = setTimeout(() => { el.style.opacity = '0'; }, 2800);
  }

  // ═══════════════════════════════════════════════════════════════
  //  BUS WIRING
  // ═══════════════════════════════════════════════════════════════

  _bindBus() {
    const E = window.EVENTS;

    // Award crystals on win and show the bonus on the win overlay
    this.bus.on(E.LEVEL_WIN, ({ stars, wasFirstClear }) => {
      const G = window.G;
      const firstClear   = wasFirstClear ? 5 : 0;
      const perfectBonus = stars === 3 ? 2 : 0;
      const total        = stars + firstClear + perfectBonus;
      this.earn(total, `win_l${G?.levelId}`);
      const el = document.getElementById('win-gems-bonus');
      if (el) { el.textContent = `+${total} 💎`; el.style.display = 'block'; }
    });

    // +3 crystals per achievement
    this.bus.on('achievement:unlock', () => this.earn(3, 'achievement'));

    // Show continue dialog after fail (slight delay so fail overlay renders first)
    this.bus.on(E.LEVEL_FAIL, () => {
      const G = window.G;
      setTimeout(() => this.showContinue(G?.levelId), 700);
    });

    // Offer ink rescue when ink depletes mid-level
    this.bus.on(E.INK_EMPTY, () => {
      setTimeout(() => this._offerInkRescue(), 700);
    });

    // Reset per-run flags and hide all prompts on level start
    this.bus.on(E.LEVEL_START, () => {
      const G = window.G;
      if (G) G._inkRescued = false;
      document.getElementById('mono-continue')?.classList.add('hidden');
      document.getElementById('mono-ink-rescue')?.classList.add('hidden');
      // Rebuild shop balance on re-entry
      const shopBody = document.getElementById('mono-shop-body');
      if (shopBody?.children.length) this.rebuildShop();
    });
  }

  // ═══════════════════════════════════════════════════════════════
  //  UI HELPERS
  // ═══════════════════════════════════════════════════════════════

  _syncDisplays() {
    document.querySelectorAll('.mono-crystal-count').forEach(el => {
      el.textContent = this._d.gems;
    });
  }

  /** Floating "+N 💎" toast near the HUD for immediate feedback */
  _floatGems(n) {
    const gc = document.getElementById('game-container') ?? document.body;
    const el = document.createElement('div');
    el.className = 'mono-gem-float';
    el.textContent = `+${n} 💎`;
    gc.appendChild(el);
    // CSS animation handles the float-up and fade; remove after
    setTimeout(() => el.remove(), 1400);
  }

  // ═══════════════════════════════════════════════════════════════
  //  DOM BUILDERS
  // ═══════════════════════════════════════════════════════════════

  _buildAllDOM() {
    this._buildContinueEl();
    this._buildAdEl();
    this._buildDailyEl();
    this._buildInkRescueEl();
    // Shop body is built lazily via rebuildShop() when screen is shown
  }

  _buildContinueEl() {
    if (document.getElementById('mono-continue')) return;
    const el = document.createElement('div');
    el.id = 'mono-continue';
    el.className = 'mono-overlay hidden';
    el.innerHTML = `
      <div class="mono-dialog">
        <div class="mono-dlg-icon">💀</div>
        <div class="mono-dlg-title">CONTINUE?</div>
        <div class="mono-dlg-sub">Your drawn lines will be reset, but you keep your progress.</div>

        <button class="mono-dlg-btn mono-btn-ad" id="mono-con-ad">
          📺 WATCH AD &nbsp;<span class="mono-tag-free">FREE</span>
        </button>

        <button class="mono-dlg-btn mono-btn-gem" id="mono-con-gem">
          💎 SPEND <span id="mono-con-cost">60</span> CRYSTALS
        </button>

        <button class="mono-dlg-btn mono-btn-retry" id="mono-con-retry">↺ RETRY FROM START</button>
        <button class="mono-dlg-btn mono-btn-menu"  id="mono-con-menu">⌂ QUIT TO MENU</button>
      </div>
    `;
    (document.getElementById('game-container') ?? document.body).appendChild(el);
  }

  _buildAdEl() {
    if (document.getElementById('mono-ad')) return;
    const el = document.createElement('div');
    el.id = 'mono-ad';
    el.className = 'mono-overlay hidden';
    el.style.zIndex = '400';  // above everything
    el.innerHTML = `
      <div class="mono-ad-box">
        <div class="mono-ad-label">[ ADVERTISEMENT ]</div>
        <div class="mono-ad-art">
          <div class="mono-ad-emoji">🎮</div>
          <div class="mono-ad-brand">Totally Real Game Ad™</div>
          <div class="mono-ad-cta">Download now on the App Store</div>
        </div>
        <div class="mono-ad-footer">
          <div class="mono-ad-track"><div class="mono-ad-bar" id="mono-ad-bar"></div></div>
          <span class="mono-ad-num" id="mono-ad-num">5</span>s
          <button class="mono-ad-close" id="mono-ad-close" style="display:none">✕ CLOSE</button>
        </div>
      </div>
    `;
    (document.getElementById('game-container') ?? document.body).appendChild(el);
  }

  _buildDailyEl() {
    if (document.getElementById('mono-daily')) return;
    const el = document.createElement('div');
    el.id = 'mono-daily';
    el.className = 'mono-overlay hidden';
    el.innerHTML = `
      <div class="mono-dialog">
        <div class="mono-dlg-icon">🎁</div>
        <div class="mono-dlg-title">DAILY REWARD</div>
        <div class="mono-daily-gems"  id="mono-daily-gems">+10 💎</div>
        <div class="mono-daily-label" id="mono-daily-label">Day 1 streak</div>
        <div class="mono-day-track"   id="mono-day-track"></div>
        <button class="mono-dlg-btn mono-btn-gem" id="mono-daily-ok">CLAIM REWARD</button>
      </div>
    `;
    (document.getElementById('game-container') ?? document.body).appendChild(el);
    document.getElementById('mono-daily-ok')?.addEventListener('pointerup', () => {
      document.getElementById('mono-daily')?.classList.add('hidden');
    });
  }

  _showDailyPopup(gems, streak) {
    const el  = document.getElementById('mono-daily');
    const gEl = document.getElementById('mono-daily-gems');
    const lEl = document.getElementById('mono-daily-label');
    const tEl = document.getElementById('mono-day-track');
    if (!el) return;

    if (gEl) gEl.textContent = `+${gems} 💎`;
    if (lEl) lEl.textContent = streak <= 1 ? 'Welcome back!' : `Day ${streak} streak 🔥`;

    if (tEl) {
      tEl.innerHTML = '';
      MonetizationManager.DAILY.forEach((g, i) => {
        const pip = document.createElement('div');
        const dayNum = i + 1;
        const done   = dayNum < streak;
        const active = dayNum === streak || (streak > 7 && dayNum === 7);
        pip.className = `mono-day-pip${done ? ' done' : ''}${active ? ' active' : ''}`;
        pip.innerHTML = `<span class="mono-pip-val">${g}</span><span class="mono-pip-gem">💎</span>`;
        tEl.appendChild(pip);
      });
    }

    el.classList.remove('hidden');
  }

  _buildInkRescueEl() {
    if (document.getElementById('mono-ink-rescue')) return;
    const el = document.createElement('div');
    el.id = 'mono-ink-rescue';
    el.className = 'hidden';
    el.innerHTML = `
      <div class="mono-rescue-text">
        <b class="mono-rescue-title">INK DEPLETED</b>
        Refill to keep drawing!
      </div>
      <button class="mono-rescue-ad"  id="mono-ink-ad">📺 FREE AD</button>
      <button class="mono-rescue-gem" id="mono-ink-gem">💎 30</button>
      <button class="mono-rescue-x"   id="mono-ink-dismiss">✕</button>
    `;
    (document.getElementById('game-container') ?? document.body).appendChild(el);
  }

  // ═══════════════════════════════════════════════════════════════
  //  CSS INJECTION
  // ═══════════════════════════════════════════════════════════════

  _injectCSS() {
    if (document.getElementById('mono-css')) return;
    const s = document.createElement('style');
    s.id = 'mono-css';
    s.textContent = `

/* ════════════════════════════════════════════════════
   MONETIZATION — MonetizationManager  v1.0
════════════════════════════════════════════════════ */

/* ── Generic overlay backdrop ───────────────────────── */
.mono-overlay {
  position: absolute;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8,12,20,0.82);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}
.mono-overlay.hidden { display: none !important; }

/* ── Dialog card ─────────────────────────────────────── */
.mono-dialog {
  background: #0d1220;
  border: 1px solid rgba(0,212,255,0.32);
  border-top: 2px solid #00d4ff;
  box-shadow: 0 0 40px rgba(0,212,255,0.10);
  padding: 28px 22px 22px;
  width: min(310px, 92vw);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 11px;
}
.mono-dlg-icon {
  font-size: 36px;
  line-height: 1;
  filter: drop-shadow(0 0 8px rgba(0,212,255,0.5));
}
.mono-dlg-title {
  font-family: 'Orbitron', monospace;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 3px;
  color: #00d4ff;
}
.mono-dlg-sub {
  font-family: 'Share Tech Mono', monospace;
  font-size: 11px;
  color: #718096;
  text-align: center;
  line-height: 1.5;
  margin-bottom: 4px;
}

/* ── Dialog buttons ──────────────────────────────────── */
.mono-dlg-btn {
  width: 100%;
  padding: 13px 14px;
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  border-radius: 3px;
  cursor: pointer;
  border: 1.5px solid;
  background: none;
  outline: none;
  -webkit-appearance: none;
  transition: background 0.18s, box-shadow 0.18s;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}
.mono-btn-ad {
  border-color: #39ff14;
  color: #39ff14;
}
.mono-btn-ad:hover { background: rgba(57,255,20,0.10); box-shadow: 0 0 10px rgba(57,255,20,0.2); }

.mono-btn-gem {
  border-color: #a855f7;
  color: #a855f7;
}
.mono-btn-gem:hover { background: rgba(168,85,247,0.10); }
.mono-btn-gem:disabled { opacity: 0.4; cursor: not-allowed; }

.mono-btn-retry {
  border-color: #4a5568;
  color: #718096;
}
.mono-btn-retry:hover { border-color: #718096; color: #e2e8f0; }

.mono-btn-menu {
  border-color: #2d3748;
  color: #4a5568;
  font-size: 10px;
}
.mono-btn-menu:hover { border-color: #4a5568; color: #718096; }

.mono-tag-free {
  background: #39ff14;
  color: #080c14;
  font-size: 8px;
  padding: 2px 6px;
  border-radius: 2px;
  font-weight: 900;
  letter-spacing: 1px;
}

/* ── Ad overlay ──────────────────────────────────────── */
.mono-ad-box {
  background: #111827;
  border: 1px solid #1e2d4a;
  width: min(320px, 90vw);
  overflow: hidden;
}
.mono-ad-label {
  font-family: 'Share Tech Mono', monospace;
  font-size: 9px;
  letter-spacing: 2px;
  color: #4a5568;
  text-align: center;
  padding: 6px 10px;
  border-bottom: 1px solid #1e2d4a;
}
.mono-ad-art {
  height: 160px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: linear-gradient(160deg, #0d1220 0%, #1a0d3a 100%);
}
.mono-ad-emoji  { font-size: 52px; }
.mono-ad-brand  { font-family: 'Orbitron', monospace; font-size: 13px; color: #e2e8f0; letter-spacing: 2px; }
.mono-ad-cta    { font-size: 10px; color: #4a5568; }
.mono-ad-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid #1e2d4a;
  background: #080c14;
}
.mono-ad-track {
  flex: 1;
  height: 4px;
  background: #1e2d4a;
  border-radius: 2px;
  overflow: hidden;
}
.mono-ad-bar {
  height: 100%;
  width: 0%;
  background: #00d4ff;
  border-radius: 2px;
  transition: width 1s linear;
}
.mono-ad-num {
  font-family: 'Orbitron', monospace;
  font-size: 13px;
  color: #00d4ff;
  min-width: 16px;
}
.mono-ad-close {
  font-family: 'Orbitron', monospace;
  font-size: 9px;
  letter-spacing: 1px;
  padding: 6px 10px;
  border: 1px solid #4a5568;
  background: none;
  color: #e2e8f0;
  cursor: pointer;
  border-radius: 3px;
  outline: none;
}

/* ── Daily reward ────────────────────────────────────── */
.mono-daily-gems {
  font-family: 'Orbitron', monospace;
  font-size: 32px;
  font-weight: 900;
  color: #ffe600;
  letter-spacing: 2px;
  text-shadow: 0 0 16px rgba(255,230,0,0.55);
  animation: mono-gem-pop 0.4s ease;
}
.mono-daily-label {
  font-family: 'Share Tech Mono', monospace;
  font-size: 12px;
  color: #a855f7;
  margin-bottom: 4px;
}
.mono-day-track {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
  justify-content: center;
  margin: 2px 0 8px;
}
.mono-day-pip {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  width: 34px;
  padding: 5px 3px;
  border: 1px solid #1e2d4a;
  border-radius: 3px;
  font-family: 'Orbitron', monospace;
  background: #080c14;
}
.mono-pip-val { font-size: 10px; color: #4a5568; font-weight: 700; }
.mono-pip-gem { font-size: 9px; }
.mono-day-pip.done .mono-pip-val  { color: #ffe600; }
.mono-day-pip.done                { border-color: rgba(255,230,0,0.5); background: rgba(255,230,0,0.06); }
.mono-day-pip.active .mono-pip-val{ color: #a855f7; }
.mono-day-pip.active              { border-color: #a855f7; background: rgba(168,85,247,0.10); box-shadow: 0 0 8px rgba(168,85,247,0.2); }

/* ── Shop screen ─────────────────────────────────────── */
#screen-shop { flex-direction: column; }

.mono-shop-body {
  flex: 1;
  overflow-y: auto;
  padding: 14px 16px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mono-balance {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 18px 16px;
  background: rgba(255,230,0,0.06);
  border: 1px solid rgba(255,230,0,0.28);
  border-radius: 4px;
}
.mono-bal-icon { font-size: 26px; }
.mono-bal-num {
  font-family: 'Orbitron', monospace;
  font-size: 32px;
  font-weight: 900;
  color: #ffe600;
  text-shadow: 0 0 12px rgba(255,230,0,0.4);
}
.mono-bal-lbl {
  font-family: 'Orbitron', monospace;
  font-size: 9px;
  letter-spacing: 2px;
  color: rgba(255,230,0,0.55);
}

.mono-sec-hdr {
  font-family: 'Orbitron', monospace;
  font-size: 9px;
  letter-spacing: 3px;
  color: #4a5568;
  padding: 6px 0 4px;
  border-bottom: 1px solid #1e2d4a;
  margin-top: 4px;
}

.mono-earn-info {
  background: rgba(0,212,255,0.04);
  border: 1px solid rgba(0,212,255,0.14);
  border-radius: 3px;
  padding: 12px 14px;
  font-family: 'Share Tech Mono', monospace;
  font-size: 11px;
  color: #718096;
  line-height: 1.9;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mono-earn-title {
  font-family: 'Orbitron', monospace;
  font-size: 9px;
  letter-spacing: 2px;
  color: #00d4ff;
  margin-bottom: 4px;
}

.mono-shop-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 13px 12px;
  background: #0d1220;
  border: 1px solid #1e2d4a;
  border-radius: 3px;
  cursor: pointer;
  transition: border-color 0.18s, background 0.18s;
  -webkit-tap-highlight-color: transparent;
}
.mono-shop-card:hover  { border-color: #00d4ff; background: rgba(0,212,255,0.05); }
.mono-shop-card:active { transform: scale(0.98); }
.mono-card-icon { font-size: 22px; flex-shrink: 0; }
.mono-card-info { flex: 1; min-width: 0; }
.mono-card-name {
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  color: #e2e8f0;
  letter-spacing: 1px;
}
.mono-card-desc {
  font-family: 'Share Tech Mono', monospace;
  font-size: 10px;
  color: #718096;
  margin-top: 2px;
}
.mono-gem-price {
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  color: #a855f7;
  border: 1px solid rgba(168,85,247,0.4);
  padding: 6px 9px;
  border-radius: 3px;
  white-space: nowrap;
  flex-shrink: 0;
}
.mono-iap-price {
  font-family: 'Orbitron', monospace;
  font-size: 12px;
  font-weight: 700;
  color: #39ff14;
  border: 1px solid rgba(57,255,20,0.4);
  padding: 6px 9px;
  border-radius: 3px;
  white-space: nowrap;
  flex-shrink: 0;
}
.mono-shop-msg {
  font-family: 'Orbitron', monospace;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  text-align: center;
  padding: 8px 0;
  min-height: 28px;
  transition: opacity 0.5s;
}

/* ── Ink rescue prompt ───────────────────────────────── */
#mono-ink-rescue {
  position: absolute;
  bottom: 78px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 190;
  width: min(340px, 92vw);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(8,12,20,0.96);
  border: 1px solid rgba(0,212,255,0.35);
  border-top: 2px solid #00d4ff;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  animation: mono-slide-up 0.28s ease;
}
#mono-ink-rescue.hidden { display: none !important; }
.mono-rescue-text { flex: 1; font-family: 'Share Tech Mono', monospace; font-size: 11px; color: #e2e8f0; }
.mono-rescue-title { display: block; font-family: 'Orbitron', monospace; font-size: 9px; letter-spacing: 2px; color: #00d4ff; margin-bottom: 2px; }
.mono-rescue-ad, .mono-rescue-gem {
  font-family: 'Orbitron', monospace;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 1px;
  padding: 8px 10px;
  border-radius: 3px;
  cursor: pointer;
  border: none;
  white-space: nowrap;
  outline: none;
  -webkit-appearance: none;
}
.mono-rescue-ad  { background: rgba(57,255,20,0.15);  border: 1px solid #39ff14; color: #39ff14; }
.mono-rescue-gem { background: rgba(168,85,247,0.15); border: 1px solid #a855f7; color: #a855f7; }
.mono-rescue-x   { background: none; border: none; color: #4a5568; font-size: 16px; cursor: pointer; padding: 4px 6px; }

/* ── Crystal count in menu ───────────────────────────── */
.menu-gems {
  font-family: 'Orbitron', monospace;
  font-size: 12px;
  letter-spacing: 2px;
  color: #ffe600;
  text-shadow: 0 0 10px rgba(255,230,0,0.35);
  margin-top: 6px;
}

/* ── Win crystal bonus display ───────────────────────── */
#win-gems-bonus {
  font-family: 'Orbitron', monospace;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #ffe600;
  text-shadow: 0 0 14px rgba(255,230,0,0.55);
  animation: mono-gem-pop 0.4s ease;
}

/* ── Floating gem toast ──────────────────────────────── */
.mono-gem-float {
  position: absolute;
  top: 56px;
  right: 14px;
  font-family: 'Orbitron', monospace;
  font-size: 14px;
  font-weight: 700;
  color: #ffe600;
  text-shadow: 0 0 10px rgba(255,230,0,0.6);
  pointer-events: none;
  z-index: 350;
  animation: mono-float-up 1.3s ease forwards;
}

/* ── Animations ──────────────────────────────────────── */
@keyframes mono-gem-pop {
  0%   { transform: scale(0.5); opacity: 0; }
  60%  { transform: scale(1.2); }
  100% { transform: scale(1);   opacity: 1; }
}
@keyframes mono-float-up {
  0%   { opacity: 1; transform: translateY(0); }
  70%  { opacity: 1; }
  100% { opacity: 0; transform: translateY(-40px); }
}
@keyframes mono-slide-up {
  from { opacity: 0; transform: translateX(-50%) translateY(16px); }
  to   { opacity: 1; transform: translateX(-50%) translateY(0); }
}

    `;
    document.head.appendChild(s);
  }
};
