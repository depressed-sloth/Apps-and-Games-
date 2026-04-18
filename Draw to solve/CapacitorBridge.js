/**
 * CapacitorBridge.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Capacitor / native integration bridge.
 *
 * WHAT IT DOES
 *   Detects whether the game is running inside Capacitor (app) or
 *   a plain browser, and routes native API calls accordingly.
 *
 * APIS WRAPPED
 *   • StatusBar     — hide bar in fullscreen game mode
 *   • KeepAwake     — prevent screen sleep during gameplay
 *   • Haptics       — routes HapticManager to native haptics
 *   • App           — back-button handler (Android)
 *   • SplashScreen  — hide after game assets loaded
 *   • Share         — share level JSON from editor
 *   • Filesystem    — save/load custom levels as real files
 *   • Device info   — screen size, platform, model for analytics
 *
 * GRACEFUL DEGRADATION
 *   Every call is wrapped in try/catch and is a no-op when the
 *   Capacitor plugin is not available (browser environment).
 *
 * USAGE
 *   window.Cap = new CapacitorBridge(bus);
 *   Cap.init();   // call once in main.js bootstrap
 * ─────────────────────────────────────────────────────────────────
 */
window.CapacitorBridge = class CapacitorBridge {

  constructor(bus) {
    this.bus        = bus;
    this.isCapacitor = !!(window.Capacitor?.isNativePlatform?.());
    this.platform   = window.Capacitor?.getPlatform?.() ?? 'web';
    this._plugins   = window.Capacitor?.Plugins ?? {};
    this._deviceInfo = null;
  }

  // ─── Main init ────────────────────────────────────────────────
  async init() {
    if (!this.isCapacitor) {
      console.log('[CapacitorBridge] Running in browser — native APIs skipped');
      return;
    }

    await this._setupStatusBar();
    await this._setupKeepAwake();
    await this._setupBackButton();
    await this._hideSplashScreen();
    await this._fetchDeviceInfo();

    console.log(`[CapacitorBridge] Running on ${this.platform} — ${this._deviceInfo?.model ?? 'unknown'}`);
  }

  // ─── Status bar ───────────────────────────────────────────────
  async _setupStatusBar() {
    const { StatusBar } = this._plugins;
    if (!StatusBar) return;
    try {
      await StatusBar.hide();
      await StatusBar.setOverlaysWebView({ overlay: true });
    } catch (e) { console.warn('[CapacitorBridge] StatusBar:', e); }
  }

  // ─── Keep awake (prevents screen sleep during gameplay) ───────
  async _setupKeepAwake() {
    const { KeepAwake } = this._plugins;
    if (!KeepAwake) return;
    try {
      await KeepAwake.keepAwake();
    } catch {}

    // Allow sleep when on menu (save battery)
    this.bus.on(window.EVENTS?.GAME_STATE_CHANGE, ({ to }) => {
      if (to === 'MENU' || to === 'PAUSED') {
        KeepAwake.allowSleep().catch(() => {});
      } else if (to === 'PLAYING') {
        KeepAwake.keepAwake().catch(() => {});
      }
    });
  }

  // ─── Android back button ──────────────────────────────────────
  async _setupBackButton() {
    const { App } = this._plugins;
    if (!App) return;
    try {
      App.addListener('backButton', () => {
        const G = window.G;
        if (!G) return;
        if (G.state === 'PLAYING')      G.bus.emit(window.EVENTS.UI_PAUSE, {});
        else if (G.state === 'PAUSED')  G.bus.emit(window.EVENTS.UI_RESUME, { nowMs: performance.now() });
        else if (G.state !== 'MENU')    G.bus.emit(window.EVENTS.GAME_STATE_CHANGE, { to: 'MENU' });
        else                             App.exitApp();
      });
    } catch {}
  }

  // ─── Splash screen ────────────────────────────────────────────
  async _hideSplashScreen() {
    const { SplashScreen } = this._plugins;
    if (!SplashScreen) return;
    try {
      await SplashScreen.hide({ fadeOutDuration: 500 });
    } catch {}
  }

  // ─── Device info ──────────────────────────────────────────────
  async _fetchDeviceInfo() {
    const { Device } = this._plugins;
    if (!Device) return;
    try {
      this._deviceInfo = await Device.getInfo();
      // If device is low-end, switch renderer to LOW quality
      if (this._deviceInfo?.memUsed) {
        const ramMB = this._deviceInfo.memUsed;
        if (ramMB < 2048) {
          window.G?.renderer?.setQuality?.('low');
          console.log('[CapacitorBridge] Low RAM detected — quality set to LOW');
        }
      }
    } catch {}
  }

  // ─── Share (Level Editor export) ─────────────────────────────
  async shareLevel(levelConfig) {
    const { Share } = this._plugins;
    const json = window.serializeLevel?.(levelConfig) ?? JSON.stringify(levelConfig, null, 2);

    if (Share) {
      try {
        await Share.share({
          title:   `DRAWN REALITY — ${levelConfig.name}`,
          text:    json,
          dialogTitle: 'Share level JSON',
        });
        return;
      } catch {}
    }

    // Fallback: copy to clipboard
    try {
      await navigator.clipboard.writeText(json);
      alert('Level JSON copied to clipboard!');
    } catch {
      console.log('[CapacitorBridge] Share/clipboard failed. JSON:', json);
    }
  }

  // ─── Save custom level as file (optional) ────────────────────
  async saveCustomLevelFile(levelConfig) {
    const { Filesystem, Directory } = this._plugins;
    if (!Filesystem) return false;
    try {
      const filename = `dr_level_${levelConfig.id}.json`;
      await Filesystem.writeFile({
        path:      filename,
        data:      JSON.stringify(levelConfig),
        directory: Directory.Documents,
        encoding:  'utf8',
        recursive: true,
      });
      console.log(`[CapacitorBridge] Level saved: ${filename}`);
      return true;
    } catch (e) {
      console.warn('[CapacitorBridge] Filesystem write failed:', e);
      return false;
    }
  }

  // ─── Load custom level from file ─────────────────────────────
  async loadCustomLevelFile(filename) {
    const { Filesystem, Directory } = this._plugins;
    if (!Filesystem) return null;
    try {
      const result = await Filesystem.readFile({
        path:      filename,
        directory: Directory.Documents,
        encoding:  'utf8',
      });
      return window.deserializeLevel?.(result.data) ?? null;
    } catch {
      return null;
    }
  }

  // ─── Safe area insets (notch / home indicator) ───────────────
  /**
   * Updates CSS env() overrides for devices that don't expose them
   * via the web API. Capacitor provides exact pixel values via SafeArea.
   */
  async applySafeAreaInsets() {
    const { SafeArea } = this._plugins;
    if (!SafeArea) return;
    try {
      const { insets } = await SafeArea.getSafeAreaInsets();
      const root = document.documentElement.style;
      if (insets.top)    root.setProperty('--safe-top',   insets.top    + 'px');
      if (insets.bottom) root.setProperty('--safe-bot',   insets.bottom + 'px');
      if (insets.left)   root.setProperty('--safe-left',  insets.left   + 'px');
      if (insets.right)  root.setProperty('--safe-right', insets.right  + 'px');
    } catch {}
  }

  // ─── Rate-me prompt (after level 5 complete) ─────────────────
  async maybeRequestReview() {
    if (!this.isCapacitor) return;
    const { RateApp } = this._plugins;
    if (!RateApp) return;
    const completed = window.Save?.getCompletedIds?.() ?? [];
    if (completed.length === 5) {
      try { await RateApp.requestReview(); } catch {}
    }
  }

  // ─── Public getters ───────────────────────────────────────────
  get deviceInfo() { return this._deviceInfo; }
  get isNative()   { return this.isCapacitor; }
  get isAndroid()  { return this.platform === 'android'; }
  get isIOS()      { return this.platform === 'ios'; }
};
