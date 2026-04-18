/**
 * Minimap.js  v1.0
 * ─────────────────────────────────────────────────────────────────
 * Renders a live minimap overlay in the top-right corner of the
 * game canvas during play.  Shows:
 *   • Level geometry (static, rendered once on level load)
 *   • Ball position (live dot)
 *   • Goal position (green ring)
 *   • Drawn bodies (live, simplified as line segments)
 *   • Wind direction arrow (when wind is active)
 *
 * DESIGN
 *   • Drawn on the DYNAMIC canvas above the game via ctx.save/restore.
 *   • Size: 15vw capped at 120px, minimum 80px.
 *   • Semi-transparent background; fully non-interactive.
 *   • Fades to 40% opacity during active drawing so it's unobtrusive.
 *   • Fully toggleable via toggle() — persisted in SettingsManager.
 *
 * INTEGRATION
 *   Renderer.renderDynamic() calls minimap.draw(ctx, physics) at the
 *   very end (after glitch overlay, before particles).
 *   Minimap keeps its own static canvas for the level geometry layer.
 * ─────────────────────────────────────────────────────────────────
 */
window.Minimap = class Minimap {

  static SIZE_FRAC = 0.15;    // fraction of canvas width
  static MIN_SIZE  = 80;
  static MAX_SIZE  = 120;
  static PADDING   = 10;      // px from canvas edge
  static BG_ALPHA  = 0.75;
  static BORDER    = 'rgba(0,212,255,0.35)';

  constructor() {
    this.enabled       = true;
    this._levelCache   = null;   // { config, W, H, imageData }
    this._isDriving    = false;  // true while player is drawing
  }

  // ─── Called when a new level is loaded ────────────────────────
  /**
   * Pre-render static geometry into an offscreen canvas so we
   * don't recompute it every frame.
   */
  prepareLevel(levelConfig, worldW, worldH) {
    this._levelCache = null;
    if (!levelConfig) return;

    const size    = this._size(worldW);
    const scaleX  = size / worldW;
    const scaleY  = size / worldH;

    const oc  = document.createElement('canvas');
    oc.width  = size;
    oc.height = size;
    const ctx = oc.getContext('2d');

    // Background
    ctx.fillStyle = 'rgba(8,12,20,0.9)';
    ctx.fillRect(0, 0, size, size);

    // Level geometry
    for (const obj of levelConfig.objects || []) {
      if (obj.type !== 'rect') continue;
      const x = obj.xF * worldW * scaleX;
      const y = obj.yF * worldH * scaleY;
      const w = obj.wF * worldW * scaleX;
      const h = obj.hF * worldH * scaleY;
      ctx.fillStyle   = obj.color || '#1a2a4a';
      ctx.fillRect(x - w/2, y - h/2, Math.max(w, 2), Math.max(h, 2));
    }

    // Goal ring
    const g  = levelConfig.goal;
    const gx = g.xF * worldW * scaleX;
    const gy = g.yF * worldH * scaleY;
    const gr = Math.max(g.radius * scaleX, 3);
    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth   = 1.5;
    ctx.beginPath(); ctx.arc(gx, gy, gr, 0, Math.PI * 2); ctx.stroke();

    this._levelCache = {
      config: levelConfig,
      worldW, worldH,
      canvas: oc,
      scaleX, scaleY,
    };
  }

  // ─── Draw onto the main dynamic canvas ───────────────────────
  /**
   * @param {CanvasRenderingContext2D} ctx  — dynamic canvas context
   * @param {PhysicsManager}           pm   — physics state
   * @param {boolean}                  isDriving — true if pen is down
   */
  draw(ctx, pm, isDriving = false) {
    if (!this.enabled || !this._levelCache || !pm.ballBody) return;

    const { worldW, worldH, canvas, scaleX, scaleY } = this._levelCache;
    const size    = canvas.width;
    const pad     = Minimap.PADDING;
    const cW      = ctx.canvas?.width  || worldW;
    const cH      = ctx.canvas?.height || worldH;
    const mapX    = cW - size - pad;
    const mapY    = pad;
    const alpha   = isDriving ? 0.38 : 0.88;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Border
    ctx.strokeStyle = Minimap.BORDER;
    ctx.lineWidth   = 1;
    ctx.strokeRect(mapX - 0.5, mapY - 0.5, size + 1, size + 1);

    // Clip to map bounds
    ctx.beginPath();
    ctx.rect(mapX, mapY, size, size);
    ctx.clip();

    // Static level layer
    ctx.drawImage(canvas, mapX, mapY);

    // Drawn bodies (live — simplified as lines)
    ctx.save();
    ctx.translate(mapX, mapY);
    for (const entry of pm.drawnBodies) {
      const mat = window.MATERIAL_DEFS?.[entry.material] ?? window.MATERIAL_DEFS?.default;
      if (!mat) continue;

      const body = entry.bodies[0];
      const renderParts = body.parts.length > 1 ? body.parts.slice(1) : body.parts;

      ctx.strokeStyle = (mat.color ?? '#00d4ff') + 'cc';
      ctx.lineWidth   = 1.5;
      ctx.lineCap     = 'round';

      for (const part of renderParts) {
        const verts = part.vertices;
        if (!verts?.length) continue;
        ctx.beginPath();
        // Scale vertices from world space to minimap space
        ctx.moveTo(verts[0].x * scaleX, verts[0].y * scaleY);
        for (let i = 1; i < verts.length; i++) {
          ctx.lineTo(verts[i].x * scaleX, verts[i].y * scaleY);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();

    // Ball dot
    const bx = mapX + pm.ballBody.position.x * scaleX;
    const by = mapY + pm.ballBody.position.y * scaleY;
    ctx.fillStyle   = '#00d4ff';
    ctx.shadowBlur  = 6;
    ctx.shadowColor = '#00d4ff';
    ctx.beginPath(); ctx.arc(bx, by, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur  = 0;

    // Wind arrow (when horizontal gravity ≠ 0)
    const windX = pm.engine?.gravity?.x ?? 0;
    if (Math.abs(windX) > 0.05) {
      const arrowX = mapX + size / 2;
      const arrowY = mapY + size - 10;
      const dir    = windX > 0 ? 1 : -1;
      const len    = Math.min(Math.abs(windX) / 1.5, 1) * (size * 0.35);
      ctx.save();
      ctx.strokeStyle = '#4dffee';
      ctx.lineWidth   = 1.5;
      ctx.beginPath();
      ctx.moveTo(arrowX - dir * len / 2, arrowY);
      ctx.lineTo(arrowX + dir * len / 2, arrowY);
      // Arrowhead
      ctx.lineTo(arrowX + dir * len / 2 - dir * 5, arrowY - 3);
      ctx.moveTo(arrowX + dir * len / 2, arrowY);
      ctx.lineTo(arrowX + dir * len / 2 - dir * 5, arrowY + 3);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  // ─── Helpers ──────────────────────────────────────────────────
  _size(worldW) {
    return Math.max(
      Minimap.MIN_SIZE,
      Math.min(Minimap.MAX_SIZE, worldW * Minimap.SIZE_FRAC)
    );
  }

  toggle() { this.enabled = !this.enabled; }
  setEnabled(v) { this.enabled = v; }
};

window.minimap = new Minimap();
