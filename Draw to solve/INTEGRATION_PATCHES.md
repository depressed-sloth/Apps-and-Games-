# MonetizationManager Integration Patches
# Apply these changes to index.html and main.js

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 FILE: index.html
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

────────────────────────────────────────
CHANGE 1 — Add SHOP button + gem counter to main menu
────────────────────────────────────────

FIND:
        <button class="btn-neon dim"    id="btn-achievements">🏆 &nbsp;ACHIEVEMENTS</button>
        <button class="btn-neon dim"    id="btn-skins">🔮 &nbsp;BALL SKINS</button>
        <button class="btn-neon dim"    id="btn-settings">⚙ &nbsp;SETTINGS</button>
      </div>
      <div class="menu-stars" id="menu-stars">⭐ 0 / 60</div>

REPLACE WITH:
        <button class="btn-neon dim"    id="btn-achievements">🏆 &nbsp;ACHIEVEMENTS</button>
        <button class="btn-neon dim"    id="btn-skins">🔮 &nbsp;BALL SKINS</button>
        <button class="btn-neon dim"    id="btn-shop">💎 &nbsp;SHOP</button>
        <button class="btn-neon dim"    id="btn-settings">⚙ &nbsp;SETTINGS</button>
      </div>
      <div class="menu-stars" id="menu-stars">⭐ 0 / 60</div>
      <div class="menu-gems">💎 <span class="mono-crystal-count">50</span></div>


────────────────────────────────────────
CHANGE 2 — Add win-gems-bonus to win overlay (after win-stats div)
────────────────────────────────────────

FIND:
      <div class="win-stats" id="win-stats"></div>
      <button class="btn-neon"     id="btn-next"    >→ NEXT LEVEL</button>

REPLACE WITH:
      <div class="win-stats" id="win-stats"></div>
      <div id="win-gems-bonus" style="display:none"></div>
      <button class="btn-neon"     id="btn-next"    >→ NEXT LEVEL</button>


────────────────────────────────────────
CHANGE 3 — Add Shop screen (paste BEFORE the closing </div><!-- /game-container --> tag)
────────────────────────────────────────

PASTE BEFORE  </div><!-- /game-container -->:

  <!-- SHOP SCREEN -->
  <div id="screen-shop" class="screen">
    <div class="ls-header">
      <button class="btn-icon" id="btn-back-shop">&#8592;</button>
      <h2>💎 SHOP</h2>
      <div class="spacer"></div>
    </div>
    <div id="mono-shop-body" class="mono-shop-body"></div>
  </div>


────────────────────────────────────────
CHANGE 4 — Add MonetizationManager script tag (before main.js)
────────────────────────────────────────

FIND:
<script src="AchievementToast.js"></script>

REPLACE WITH:
<script src="AchievementToast.js"></script>
<script src="MonetizationManager.js"></script>


━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 FILE: main.js
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

────────────────────────────────────────
CHANGE 5 — Add mono to G object declaration
────────────────────────────────────────

FIND:
  // Systems v2.4+
  achievements: null,
  haptics:      null,
  tutorial:     null,
  settings:     null,
  skins:        null,
  replay:       null,
  debug:        null,
  cap:          null,

REPLACE WITH:
  // Systems v2.4+
  achievements: null,
  haptics:      null,
  tutorial:     null,
  settings:     null,
  skins:        null,
  replay:       null,
  debug:        null,
  cap:          null,
  mono:         null,


────────────────────────────────────────
CHANGE 6 — Initialize MonetizationManager in bootstrap
────────────────────────────────────────

FIND:
  G.cap       = new CapacitorBridge(G.bus);
  // Minimap is a global singleton (window.minimap)

REPLACE WITH:
  G.cap       = new CapacitorBridge(G.bus);
  G.mono      = new MonetizationManager(G.bus);
  // Minimap is a global singleton (window.minimap)

  // Expose internals needed by MonetizationManager cross-calls
  window._startLevel = _startLevel;
  window._goState    = _goState;


────────────────────────────────────────
CHANGE 7 — Show daily reward after audio unlock
────────────────────────────────────────

FIND:
function _unlockAudio() {
  G.audio.bootstrap();
  if (G.audio.ctx && G.audio.master && !G.music.ctx) {
    G.music.attach(G.audio.ctx, G.audio.master);
    // Apply persisted audio volumes now that AudioContext exists
    G.settings.applyAll();
    // Native init (safe to call multiple times)
    G.cap?.init?.();
    G.cap?.applySafeAreaInsets?.();
  }
}

REPLACE WITH:
function _unlockAudio() {
  G.audio.bootstrap();
  if (G.audio.ctx && G.audio.master && !G.music.ctx) {
    G.music.attach(G.audio.ctx, G.audio.master);
    // Apply persisted audio volumes now that AudioContext exists
    G.settings.applyAll();
    // Native init (safe to call multiple times)
    G.cap?.init?.();
    G.cap?.applySafeAreaInsets?.();
    // Daily reward check (after slight delay so game finishes rendering)
    setTimeout(() => G.mono?.maybeShowDaily?.(), 1800);
  }
}


────────────────────────────────────────
CHANGE 8 — Add SHOP state to _goState switch
────────────────────────────────────────

FIND:
    case 'SKINS':
      G.loop.stop();
      _buildSkinsScreen();
      G.ui.showScreen('skins');
      break;

REPLACE WITH:
    case 'SKINS':
      G.loop.stop();
      _buildSkinsScreen();
      G.ui.showScreen('skins');
      break;

    case 'SHOP':
      G.loop.stop();
      G.mono?.rebuildShop?.();
      G.ui.showScreen('shop');
      break;


────────────────────────────────────────
CHANGE 9 — Wire Shop buttons in _wireButtons
────────────────────────────────────────

FIND:
  _btn('btn-achievements',    () => _goState('ACHIEVEMENTS'));
  _btn('btn-skins',           () => _goState('SKINS'));
  _btn('btn-settings',        () => _goState('SETTINGS'));
  _btn('btn-back-settings',   () => _goState(GameState.MENU));
  _btn('btn-back-skins',      () => _goState(GameState.MENU));
  _btn('btn-back-ach',        () => _goState(GameState.MENU));

REPLACE WITH:
  _btn('btn-achievements',    () => _goState('ACHIEVEMENTS'));
  _btn('btn-skins',           () => _goState('SKINS'));
  _btn('btn-shop',            () => _goState('SHOP'));
  _btn('btn-settings',        () => _goState('SETTINGS'));
  _btn('btn-back-settings',   () => _goState(GameState.MENU));
  _btn('btn-back-skins',      () => _goState(GameState.MENU));
  _btn('btn-back-ach',        () => _goState(GameState.MENU));
  _btn('btn-back-shop',       () => _goState(GameState.MENU));


────────────────────────────────────────
CHANGE 10 — Update _updateMenuStars to also show gem count
────────────────────────────────────────

FIND:
function _updateMenuStars() {
  const el    = document.getElementById('menu-stars');
  const total = window.Save.getTotalStars();
  const max   = window.LEVELS.length * 3;
  if (el) el.textContent = `⭐ ${total} / ${max}`;
}

REPLACE WITH:
function _updateMenuStars() {
  const el    = document.getElementById('menu-stars');
  const total = window.Save.getTotalStars();
  const max   = window.LEVELS.length * 3;
  if (el) el.textContent = `⭐ ${total} / ${max}`;
  // Sync gem display (MonetizationManager also syncs, but update here too)
  G.mono?._syncDisplays?.();
}


━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 OPTIONAL: Pause menu Shop shortcut
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

In index.html, inside #overlay-pause .overlay-box, add after the tutorial button:

      <button class="btn-neon dim"    id="btn-pause-shop">💎 SHOP</button>

In main.js _wireButtons, add:
  _btn('btn-pause-shop', () => {
    document.getElementById('overlay-pause')?.classList.add('hidden');
    _goState('SHOP');
  });
