/*
 * Liquid Glass Navbar — an iOS 26 style tab bar for Home Assistant dashboards.
 *
 * A frosted bar with a glass lens that lifts off the selected tab, runs to the new one and sinks back into a pill.
 * Reads the same route format as navbar-card (routes, badges, popups, [[[ JS templates ]]]), so an existing
 * navbar-card config can be moved over as it is. Plain JavaScript, no build step, no external libraries.
 */
(() => {
  const VERSION = "0.4.2";
  const TAG = "liquid-glass-navbar";
  if (customElements.get(TAG)) return;

  // ------------------------------------------------------------------------------------------------ helpers
  const TPL = /^\s*\[\[\[([\s\S]*)\]\]\]\s*$/;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // style writes only when the value really changes (the animation writes many properties every frame)
  const put = (el, prop, v) => { const c = el.__c || (el.__c = {}); if (c[prop] !== v) { c[prop] = v; el.style[prop] = v; } };
  // a capsule as an SVG sub-path
  const cap = (X, Y, W, H) => {
    const r = Math.min(H, W) / 2, f = (v) => v.toFixed(1);
    return `M${f(X + r)} ${f(Y)}H${f(X + W - r)}A${f(r)} ${f(r)} 0 0 1 ${f(X + W - r)} ${f(Y + H)}H${f(X + r)}A${f(r)} ${f(r)} 0 0 1 ${f(X + r)} ${f(Y)}Z`;
  };
  // walk up through shadow roots
  const ancestors = function* (el) { let n = el; while (n) { yield n; n = n.parentNode || (n instanceof ShadowRoot ? n.host : null); } };
  const huiRoot = () => {
    const main = document.querySelector("home-assistant")?.shadowRoot?.querySelector("home-assistant-main");
    return main?.shadowRoot?.querySelector("ha-panel-lovelace")?.shadowRoot?.querySelector("hui-root") || null;
  };

  // Every dashboard view has its own copy of the bar, and HA swaps views the moment a tab is tapped. The lens state is
  // therefore shared: the new view's bar picks the lens up where the old one left it and finishes the run. Only the
  // bar that currently owns it moves it (the card editor preview keeps a private state).
  const newState = () => ({
    S: { x: 0, w: 60, vx: 0, vw: 0, tx: 0, tw: 60, L: 0, vL: 0, tL: 0, J: 0, vJ: 0, tJ: 0, p: 0, vp: 0, tp: 0 },
    SPR: { x: [430, 30], w: [520, 40], L: [1300, 52], Ldown: [620, 44], J: [1100, 26], p: [520, 40] },
    dir: 1, arrived: 0, owner: null,
  });
  const SH = newState();
  // Views HA has already built. The first visit to a view blocks the page for ~100 ms while HA builds it: that would
  // freeze the lens mid-run, so the first time the page is changed only once the lens has arrived.
  const SEEN = new Set();
  // whether the mini player was hidden in the last bar on screen, and whether it was swiped away while paused (shared
  // between views, like the lens)
  const NP = { off: true, gone: false };
  const NP_ICON = {
    play: "M7 4.8C7 3.8 8 3.2 8.900 3.700L20.300 10.600C21.200 11.100 21.200 12.900 20.300 13.400L8.900 20.300C8 20.800 7 20.200 7 19.200Z",
    pause: "M7 4H9.600A1 1 0 0 1 10.600 5V19A1 1 0 0 1 9.600 20H7A1 1 0 0 1 6 19V5A1 1 0 0 1 7 4ZM14.400 4H17A1 1 0 0 1 18 5V19A1 1 0 0 1 17 20H14.400A1 1 0 0 1 13.400 19V5A1 1 0 0 1 14.400 4Z",
    next: "M1.500 6.600C1.500 5.700 2.400 5.200 3.200 5.700L11.500 11V6.600C11.500 5.700 12.400 5.200 13.200 5.700L22 11.200C22.600 11.600 22.600 12.400 22 12.800L13.200 18.300C12.400 18.800 11.500 18.300 11.500 17.400V13L3.200 18.300C2.400 18.800 1.500 18.300 1.500 17.400Z",
    note: "M12 3V13.550A4 4 0 1 0 14 17V7H18V3Z",
  };
  const npIcon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${NP_ICON[n]}"/></svg>`;
  const settleShared = () => {
    const S = SH.S;
    S.x = S.tx; S.w = S.tw; S.p = S.tp; S.L = S.tL = 0; S.J = S.tJ = 0;
    S.vx = S.vw = S.vp = S.vL = S.vJ = 0; SH.arrived = 0;
  };

  const sourceConfig = (ll, raw) => {
    if (!ll) return null;
    if (raw.template) return ll["navbar-templates"]?.[raw.template] || null;
    const v = (ll.views || []).find((x) => x.path === raw.from_view);
    const c = v?.footer?.card;
    return c && c.type === `custom:${TAG}` && Array.isArray(c.routes) ? c : null;
  };

  // ------------------------------------------------------------------------------------------------ styles
  const CSS = `
/* selected tab: the iOS system blue of the App Store tab bar (light #007AFF, dark #0A84FF), unless selected_color is set */
:host{display:block;--lgn-ink:var(--primary-text-color,#1b1f27);--lgn-sel:var(--lgn-sel-base,#007aff);
  --lgn-ca1:#ffb300;--lgn-ca2:#d63cff;--lgn-rest:rgba(118,118,128,.16);--lgn-lens-fill:rgba(255,255,255,.10);--lgn-lens-edge:rgba(255,255,255,.55);
  --lgn-lens-rim:rgba(255,255,255,.95);--lgn-lens-line:rgba(0,0,0,.16);--lgn-scrim:rgba(20,24,32,.18);
  --lgn-glass-edge:rgba(255,255,255,.85);--lgn-glass-edge2:rgba(255,255,255,.35);--lgn-menu:rgba(255,255,255,.62);--lgn-press:rgba(255,255,255,.72);
  --lgn-shadow:0 10px 34px rgba(20,30,60,.18),0 2px 6px rgba(20,30,60,.08)}
:host(.dark){--lgn-sel:var(--lgn-sel-base,#0a84ff);--lgn-ca1:#ffd54a;--lgn-ca2:#ff6bf0;--lgn-rest:rgba(0,0,0,.42);--lgn-lens-fill:rgba(255,255,255,.05);--lgn-lens-edge:rgba(255,255,255,.22);
  --lgn-lens-rim:rgba(255,255,255,.5);--lgn-lens-line:rgba(255,255,255,.18);--lgn-scrim:rgba(0,0,0,.35);
  --lgn-glass-edge:rgba(255,255,255,.28);--lgn-glass-edge2:rgba(255,255,255,.08);--lgn-menu:rgba(52,57,70,.62);--lgn-press:rgba(255,255,255,.14);
  --lgn-shadow:0 12px 36px rgba(0,0,0,.55),0 2px 8px rgba(0,0,0,.35)}
*{box-sizing:border-box}
.wrap{position:fixed;z-index:4;display:flex;pointer-events:none;font-family:inherit}
/* sizes measured on the App Store tab bar (iPhone, 430 pt wide): 62 pt tall, 21 pt from the bottom, ~20.5 pt side margins */
.wrap.h{left:0;right:0;bottom:max(10px,calc(env(safe-area-inset-bottom,0px) - 13px));justify-content:center}
.wrap.v{top:0;bottom:0;left:12px;align-items:center}
:host(.preview) .wrap{position:relative;left:auto;right:auto;top:auto;bottom:auto;padding:10px 0}
/* liquid glass */
.glass{background:var(--lgn-bar);-webkit-backdrop-filter:blur(var(--lgn-blur)) saturate(210%) brightness(1.06);backdrop-filter:blur(var(--lgn-blur)) saturate(210%) brightness(1.06);
  box-shadow:var(--lgn-shadow),inset 0 1px 0 var(--lgn-glass-edge),inset 0 -1px 0 var(--lgn-glass-edge2),inset 0 0 0 .5px var(--lgn-glass-edge2)}
.glass::before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,255,255,.38),rgba(255,255,255,0) 42%),radial-gradient(120% 60% at 50% 120%,rgba(255,255,255,.18),transparent 60%);mix-blend-mode:soft-light;opacity:.9}
.glass::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;padding:1px;
  background:linear-gradient(140deg,rgba(255,255,255,.9),rgba(255,255,255,.05) 35%,rgba(255,255,255,0) 60%,rgba(255,255,255,.45));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;opacity:.75}
/* the bar's glass is its own background layer, not the bar itself: in Safari a frosted, blended parent groups its
   children into a rectangle, and the lens sticking out of the bar would show that rectangle's corners */
.barbg{position:absolute;inset:0;border-radius:inherit;z-index:0;pointer-events:none}
.bar{position:relative;pointer-events:auto;border-radius:34px;will-change:transform;touch-action:none;user-select:none;-webkit-user-select:none;overflow:visible}
.h .bar{height:62px;width:calc(100% - 42px);max-width:var(--lgn-max,420px)}
.v .bar{width:76px}
.tabs,.tint,.ringc{position:absolute;inset:5px;display:flex}
.v .tabs,.v .tint,.v .ringc{flex-direction:column}
.tabs{z-index:1}
.tab{flex:1 1 0;min-width:0;min-height:0;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:var(--lgn-ink);
  border:0;background:none;font:inherit;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent;outline:none}
.v .tab{height:62px;flex:none}
.tab ha-icon{--mdc-icon-size:24px;width:24px;height:24px;display:flex}
.lbl{font-size:10.5px;font-weight:500;letter-spacing:.01em;line-height:1.1;white-space:nowrap}
.nolabels .lbl{display:none}
.tab .badge{position:absolute;top:6px;left:calc(50% + 6px);min-width:16px;height:16px;border-radius:8px;padding:0 4px;font-size:10px;font-weight:700;line-height:16px;text-align:center;z-index:4}
.tab .dot{position:absolute;top:9px;left:calc(50% + 8px);width:8px;height:8px;border-radius:50%;z-index:4}
.av{width:26px;height:26px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 1.5px rgba(255,255,255,.7)}
/* resting selection: a soft grey pill */
.pill{position:absolute;left:0;top:0;border-radius:999px;background:var(--lgn-rest);pointer-events:none;will-change:transform,opacity;z-index:0}
.h .pill,.h .lens,.h .rim{top:5px;height:calc(100% - 10px)}
.v .pill,.v .lens,.v .rim{left:5px;width:66px}
/* selected colour lives in a copy of the tabs, clipped to the pill or lens */
.tintclip{position:absolute;inset:0;pointer-events:none;z-index:3;will-change:clip-path}
.tint{color:var(--lgn-sel);will-change:transform}
.tint .tab,.ringc .tab{cursor:default;color:inherit}
/* colour at the edge of the lens: blurred yellow / magenta copies under the blue one */
.ringc{opacity:0;visibility:hidden;filter:blur(1.4px);will-change:transform,opacity;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;
  -webkit-mask-image:radial-gradient(closest-side,transparent 52%,rgba(0,0,0,.55) 78%,#000 100%);mask-image:radial-gradient(closest-side,transparent 52%,rgba(0,0,0,.55) 78%,#000 100%)}
.ringc .badge,.ringc .dot{background:currentColor!important;color:transparent!important}
.ringc .av{opacity:0}
.ringc.c1{color:var(--lgn-ca1)} .ringc.c2{color:var(--lgn-ca2)}
/* the lens: clear glass, bright rim; bigger than the bar while it is lifted */
.lens,.rim{position:absolute;left:0;top:0;border-radius:999px;pointer-events:none;opacity:0;will-change:transform,opacity}
.lens{z-index:2;background:radial-gradient(105% 92% at 50% 50%,var(--lgn-lens-fill) 58%,var(--lgn-lens-edge) 100%);box-shadow:0 8px 22px rgba(0,0,0,.14),0 1px 3px rgba(0,0,0,.08)}
/* the rim clips its own highlights, so the top streak cannot poke out past the rounded shoulders of the tall lens */
.rim{z-index:4;overflow:hidden;box-shadow:0 0 0 .6px var(--lgn-lens-line),inset 0 0 0 1px var(--lgn-lens-rim),inset 0 2px 2px var(--lgn-lens-rim),inset 0 -2px 4px rgba(0,0,0,.04)}
.rim::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:2.5px;
  background:linear-gradient(135deg,rgba(255,255,255,.95),rgba(255,255,255,.15) 35%,rgba(255,255,255,0) 55%,rgba(255,255,255,.6));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.rim::after{content:"";position:absolute;left:18%;right:18%;top:1.5px;height:14%;border-radius:999px;background:linear-gradient(180deg,rgba(255,255,255,.7),rgba(255,255,255,0));opacity:.6}
/* now playing: the mini player of Apple Music, floating above the bar (47 pt tall, 8 pt apart, same width) */
.np{position:absolute;bottom:calc(100% + 8px);left:0;right:0;margin:0 auto;width:calc(100% - 42px);max-width:var(--lgn-max,420px);height:48px;border-radius:24px;
  display:flex;align-items:center;color:var(--lgn-ink);pointer-events:auto;user-select:none;-webkit-user-select:none;touch-action:none;
  transition:transform .42s cubic-bezier(.3,1.2,.4,1),translate .3s cubic-bezier(.3,1.1,.4,1),opacity .24s,visibility 0s}
.np.off{transform:translateY(22px) scale(.94);opacity:0;pointer-events:none;visibility:hidden;transition:transform .26s ease-in,opacity .2s,visibility 0s .26s}
.v .np{position:fixed;bottom:18px;left:var(--lgn-np-x,50%);right:auto;margin:0;width:380px;transform:translateX(-50%)}
.v .np.off{transform:translate(-50%,22px) scale(.94)}
.np.still,.np.drag{transition:none}
.np button{border:0;background:none;font:inherit;color:inherit;padding:0;margin:0;cursor:pointer;-webkit-tap-highlight-color:transparent;position:relative;z-index:1}
.np .np-open{flex:1;min-width:0;height:100%;display:flex;align-items:center;gap:9px;padding-left:15px;text-align:left}
.np-art{flex:none;width:31px;height:31px;border-radius:7px;overflow:hidden;position:relative;display:grid;place-items:center;background:var(--lgn-rest);box-shadow:0 1px 4px rgba(0,0,0,.18)}
.np-art svg{width:18px;height:18px;opacity:.6}
.np-art img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.np-txt{min-width:0;flex:1;line-height:1.22}
.np-txt b,.np-txt span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-txt b{font-size:14px;font-weight:600}
.np-txt span{font-size:12.5px;opacity:.78}
.np svg{fill:currentColor;display:block}
.np .np-b{flex:none;width:44px;height:48px;display:grid;place-items:center;transition:transform .15s,opacity .2s}
.np .np-b[hidden]{display:none}
.np .np-b:last-child{margin-right:9px}
.np .np-b svg{width:26px;height:26px}
.np .np-b:active{transform:scale(.84)}
.np .np-b.wait{opacity:.4}
.np button:focus-visible{outline:2px solid var(--lgn-sel);outline-offset:-3px;border-radius:14px}
:host(.preview) .np{display:none}
@media (prefers-reduced-motion:reduce){.np,.np.off{transition:opacity .2s}}
/* popup menu (Altro) */
.scrim{position:fixed;inset:0;background:var(--lgn-scrim);opacity:0;pointer-events:none;transition:opacity .3s;z-index:5}
.scrim.on{opacity:1;pointer-events:auto}
.menu{position:fixed;width:236px;max-height:70vh;overflow:auto;border-radius:26px;padding:6px;z-index:6;--lgn-bar:var(--lgn-menu);--lgn-blur:16px;
  transform:scale(.35);opacity:0;pointer-events:none;transition:transform .5s cubic-bezier(.3,1.45,.45,1),opacity .22s;scrollbar-width:none}
.menu.on{transform:none;opacity:1;pointer-events:auto}
.menu button{display:flex;align-items:center;gap:12px;width:100%;border:0;background:none;color:var(--lgn-ink);font:inherit;font-size:14.5px;padding:10px 12px;border-radius:18px;cursor:pointer;position:relative;z-index:1;text-align:left}
.menu button:active,.menu button.cur{background:var(--lgn-press)}
.menu ha-icon{--mdc-icon-size:21px;flex:none}
.menu img.av{width:24px;height:24px;margin:-1px -1.5px;flex:none;box-shadow:none}
.menu .rb{margin-left:auto;min-width:8px;height:8px;border-radius:4px}
.menu .rb.n{min-width:18px;height:18px;border-radius:9px;font-size:10.5px;font-weight:700;line-height:18px;text-align:center;padding:0 5px}
`;

  // ------------------------------------------------------------------------------------------------ the card
  class LiquidGlassNavbar extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: "open" });
      this._fns = new Map();
      this._st = newState();
      this._D = { bw: 0, bh: 0, tw: 0, th: 0, g: [], ex: [] };
      this._cur = -1; this._action = -1; this._last = 0; this._running = false;
      this._down = -1; this._dragging = false; this._hover = -1; this._sig = ""; this._openedAt = 0;
      this._onLoc = () => this._syncActive(true);
      this._onResize = () => this._layout();
    }

    get _S() { return this._st.S; }
    get _SPR() { return this._st.SPR; }
    get _dir() { return this._st.dir; }
    set _dir(v) { this._st.dir = v; }
    get _arrived() { return this._st.arrived; }
    set _arrived(v) { this._st.arrived = v; }
    get _shared() { return this._st === SH; }
    // the lens is still running or lifted (e.g. handed over from the previous view)
    _inFlight() { const S = this._S; return S.L > 0.01 || S.tL > 0 || Math.abs(S.x - S.tx) > 0.5 || Math.abs(S.vx) > 2; }

    static getStubConfig() {
      return { routes: [
        { icon: "mdi:home-outline", label: "Home", url: `${location.pathname.split("/").slice(0, 2).join("/")}/0` },
        { icon: "mdi:cog", label: "Settings", url: "/config/dashboard" },
      ] };
    }

    static getConfigElement() { return document.createElement(`${TAG}-editor`); }

    setConfig(config) {
      if (!config || (!config.template && !config.from_view && (!Array.isArray(config.routes) || !config.routes.length)))
        throw new Error("liquid-glass-navbar: 'routes', 'from_view' or 'template' is required");
      this._raw = config; this._src = null;
      this._config = config.template || config.from_view ? null : config;
      this._fns.clear();
      this._sig = "";
      if (this._hass && this._resolve()) this._update();
    }

    // The same bar sits in the footer of every view. One view holds the full configuration (edited with the visual
    // editor); the others point at it with 'from_view: <path>'. 'template: <name>' reads navbar-card's navbar-templates.
    // The card's own keys override what it reads.
    _resolve() {
      if (!this._raw.template && !this._raw.from_view) return !!this._config;
      // read again whenever the dashboard is saved (HA replaces the config object), so an edit of the main bar shows
      // up in every view straight away
      const src = sourceConfig(huiRoot()?.lovelace?.config, this._raw);
      if (!src) return !!this._config;
      if (src === this._src && this._config) return true;
      this._src = src; this._fns.clear(); this._sig = "";
      const { template, from_view, type, ...own } = this._raw;
      this._config = { ...src, ...own, desktop: { ...src.desktop, ...own.desktop }, mobile: { ...src.mobile, ...own.mobile } };
      return true;
    }

    set hass(hass) {
      const first = !this._built;
      this._hass = hass;
      this.classList.toggle("dark", !!hass.themes?.darkMode);
      if (this._raw && this._resolve()) { this._update(first); this._built = true; }
    }

    // HA sets 'preview' on the footer card while the dashboard is in edit mode: the bar is then drawn in place inside
    // the footer, so HA's edit overlay (tap to edit) has something to sit on instead of hiding under a pinned bar
    set preview(v) {
      const was = !!this._editing; this._editing = !!v;
      if (was !== this._editing) this._applyPreview();
    }
    get preview() { return !!this._editing; }

    _applyPreview() {
      this.classList.toggle("preview", !!(this._dialog || this._editing));
      this._sig = "";
      if (this._raw && this._hass && this._resolve()) this._update(true);
    }

    getCardSize() { return 0; }
    getGridOptions() { return { columns: "full", rows: "auto" }; }

    connectedCallback() {
      window.addEventListener("location-changed", this._onLoc);
      window.addEventListener("popstate", this._onLoc);
      window.addEventListener("hashchange", this._onLoc);
      window.addEventListener("resize", this._onResize);
      // in the card editor preview the bar is drawn in place, not pinned to the screen
      this._dialog = [...ancestors(this)].some((n) => n.localName === "hui-card-preview" || n.localName === "hui-dialog-edit-card");
      this.classList.toggle("preview", !!(this._dialog || this._editing));
      if (!this._dialog) { this._st = SH; SH.owner = this; SEEN.add(location.pathname); }
      if (this.$ && !this._ro) { this._ro = new ResizeObserver(() => this._layout()); this._ro.observe(this.$.bar); }
      if (this._raw && this._hass && this._resolve()) {
        this._update(true); this._built = true;
        this._measure();
        const k = this._matchRoute();
        this._cur = k; this._tabs?.forEach((t, j) => t.toggleAttribute("aria-current", j === k));
        // a lens handed over mid-run keeps going to the tab of this page; otherwise the bar simply appears in place
        if (k >= 0) { if (this._inFlight()) this._target(k); else this._target(k, true); }
        this._render();
      }
    }

    disconnectedCallback() {
      window.removeEventListener("location-changed", this._onLoc);
      window.removeEventListener("popstate", this._onLoc);
      window.removeEventListener("hashchange", this._onLoc);
      window.removeEventListener("resize", this._onResize);
      this._ro?.disconnect(); this._ro = null;
      this._padView(0); clearTimeout(this._npTimer);
      // the next view's bar may already be in place and need that room
      if (this._shared && SH.owner !== this) this._padB = null; else this._padBottom(0);
      this._down = -1; this._dragging = false; this._action = -1; this._running = false;
      clearTimeout(this._navTimer); this._navTo = null;   // the dashboard was left before the lens arrived
      if (this.$) { this.$.menu.classList.remove("on"); this.$.scrim.classList.remove("on"); }
      // the next view's bar normally takes the lens over within a frame or two; if nobody does (dashboard left), the lens
      // is settled, so it never comes back frozen mid-animation
      if (this._shared && SH.owner === this) { SH.owner = null; setTimeout(() => { if (!SH.owner) settleShared(); }, 400); }
      else if (!this._shared) { this._st = newState(); }
    }

    // -------------------------------------------------------------------- templates
    _tpl(v, fallback) {
      if (typeof v !== "string") return v ?? fallback;
      const m = v.match(TPL);
      if (!m) return v;
      let fn = this._fns.get(v);
      if (!fn) {
        try { fn = new Function("states", "user", "hass", "navbar", m[1]); }
        catch (e) { console.warn(`${TAG}: invalid template`, v, e); fn = () => fallback; }
        this._fns.set(v, fn);
      }
      try { return fn(this._hass.states, this._hass.user, this._hass, { isDesktop: this._desktop, isMobile: !this._desktop }); }
      catch (e) { return fallback; }
    }

    _badge(b) {
      if (!b) return null;
      const color = this._tpl(b.color, "var(--red-color, #e5484d)"), text = b.text_color ? this._tpl(b.text_color) : null;
      // native badge: entities in a given state (a number, or a dot)
      if (Array.isArray(b.entities)) {
        const want = String(b.state ?? "on").split(",").map((x) => x.trim()), st = this._hass.states;
        const n = b.entities.filter((id) => want.includes(st[id]?.state)).length;
        if (!n) return null;
        return { count: b.count === false || b.mode === "dot" ? null : n, color, text };
      }
      const show = this._tpl(b.show, false);
      if (!show) return null;
      const count = b.count !== undefined ? this._tpl(b.count, null) : null;
      return { count: count === null || count === undefined || count === "" ? null : count, color, text };
    }

    // native visibility: who sees the item (user names) and on which kind of screen; 'hidden' templates still work
    _visible(r) {
      if (this._tpl(r.hidden, false)) return false;
      if (Array.isArray(r.visible_to) && r.visible_to.length && !r.visible_to.includes(this._hass.user?.name)) return false;
      if (r.show_on === "mobile" && this._desktop) return false;
      if (r.show_on === "desktop" && !this._desktop) return false;
      return true;
    }

    _image(r) {
      if (r.person) return this._hass.states[r.person]?.attributes?.entity_picture || null;
      return r.image ? this._tpl(r.image, null) : null;
    }

    // -------------------------------------------------------------------- state from config + hass
    _update(first) {
      const c = this._config, mq = c.desktop?.min_width ?? 768, wide = window.matchMedia(`(min-width: ${mq}px)`).matches;
      this._desktop = wide && !this.classList.contains("preview");
      this._vertical = this._desktop && c.desktop?.position === "left";
      // names follow the screen it is seen on, also in edit mode (where the bar is drawn in place, horizontally)
      const labels = (wide ? c.desktop?.show_labels : c.mobile?.show_labels) ?? true;
      // what each visible route looks like right now
      const routes = c.routes.map((r, i) => ({ r, i })).filter(({ r }) => this._visible(r));
      this._routes = routes.map(({ r, i }) => ({
        i, r, label: this._tpl(r.label, "") ?? "", icon: this._tpl(r.icon, "mdi:circle-outline"), image: this._image(r),
        badge: this._badge(r.badge),
        popup: Array.isArray(r.popup) ? r.popup.filter((p) => this._visible(p)) : null,
      }));
      // the bar is rebuilt only when its structure changes; badges (lights on, doors open…) are updated in place
      const sig = JSON.stringify([this._vertical, labels, this.classList.contains("dark"), c.transparency, c.selected_color, c.max_width, !!c.now_playing,
        this._routes.map((x) => [x.i, x.label, x.icon, x.image])]);
      let rebuilt = false;
      if (sig !== this._sig) { this._sig = sig; this._bsig = ""; this._build(labels); rebuilt = true; }
      const bsig = JSON.stringify(this._routes.map((x) => x.badge));
      if (bsig !== this._bsig) { this._bsig = bsig; this._setBadges(); }
      this._syncActive(!first && !rebuilt);
      this._nowPlaying();
    }

    _tabHTML(x) {
      const ic = x.image ? `<img class="av" src="${esc(x.image)}" alt="">` : `<ha-icon icon="${esc(x.icon)}"></ha-icon>`;
      return `<button class="tab" type="button" aria-label="${esc(x.label)}">${ic}<span class="lbl">${esc(x.label)}</span></button>`;
    }

    _badgeHTML(b) {
      if (!b) return "";
      return b.count !== null
        ? `<span class="badge" style="background:${esc(b.color)}${b.text ? `;color:${esc(b.text)}` : ""}">${esc(b.count)}</span>`
        : `<span class="dot" style="background:${esc(b.color)}"></span>`;
    }

    // badges live in every copy of the tabs (black, blue, and the two coloured halos)
    _setBadges() {
      if (!this.$) return;
      const conts = [this.$.tabsBox, this.$.tint, ...this.$.rings];
      this._routes.forEach((x, j) => {
        const html = this._badgeHTML(x.badge);
        for (const c of conts) { const btn = c.children[j]; if (!btn) continue; btn.querySelector(".badge,.dot")?.remove(); if (html) btn.insertAdjacentHTML("beforeend", html); }
      });
      this._badgeContrast();
    }

    // readable number on any badge colour: dark text on light colours (yellow), white on dark ones (red).
    // Needs the computed colour, so it runs again once the card is on the page
    _badgeContrast() {
      if (!this.$ || !this.isConnected) return;
      this._routes.forEach((x, j) => {
        if (!x.badge || x.badge.count === null || x.badge.text) return;
        const el = this.$.tabsBox.children[j]?.querySelector(".badge"); if (!el) return;
        const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g); if (!m) return;
        const lum = (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255, col = lum > 0.6 ? "#1b1f27" : "#fff";
        for (const c of [this.$.tabsBox, this.$.tint]) { const bd = c.children[j]?.querySelector(".badge"); if (bd) bd.style.color = col; }
      });
    }

    _build(labels) {
      const c = this._config, sr = this.shadowRoot;
      // transparency 0 (frosted, almost opaque) … 100 (clear); 75 is the look of the preview
      const t = clamp(Number(c.transparency ?? 75), 0, 100) / 100, dark = this.classList.contains("dark");
      // the preview's glass: white (light) or graphite (dark) at 26-30% with a 9 px blur at the default 75
      const a = 0.78 - 0.69 * t, blur = 22 - 17 * t;
      this.style.setProperty("--lgn-bar", dark ? `rgba(28,31,38,${(a + 0.04).toFixed(3)})` : `rgba(255,255,255,${a.toFixed(3)})`);
      this.style.setProperty("--lgn-blur", `${blur.toFixed(1)}px`);
      if (c.selected_color) this.style.setProperty("--lgn-sel-base", c.selected_color); else this.style.removeProperty("--lgn-sel-base");
      if (c.max_width) this.style.setProperty("--lgn-max", `${c.max_width}px`);
      const tabs = this._routes.map((x) => this._tabHTML(x)).join("");
      sr.innerHTML = `<style>${CSS}</style>
        <div class="scrim"></div><div class="menu glass" role="menu"></div>
        <div class="wrap ${this._vertical ? "v" : "h"}${labels ? "" : " nolabels"}"><nav class="bar" aria-label="${strings(this._hass).nav}">
          <div class="barbg glass" aria-hidden="true"></div>
          <div class="pill"></div>
          <div class="tabs">${tabs}</div>
          <div class="tintclip" aria-hidden="true"><div class="ringc c1">${tabs}</div><div class="ringc c2">${tabs}</div><div class="tint">${tabs}</div></div>
          <div class="lens"></div><div class="rim"></div>
        </nav>${c.now_playing ? `<div class="np glass off" role="group" aria-label="${strings(this._hass).npBar}">
          <button type="button" class="np-open" data-np="open"><span class="np-art">${npIcon("note")}</span><span class="np-txt"><b></b><span></span></span></button>
          <button type="button" class="np-b" data-np="play"></button>
          <button type="button" class="np-b" data-np="next" aria-label="${strings(this._hass).npNext}">${npIcon("next")}</button></div>` : ""}</div>`;
      const q = (s) => sr.querySelector(s);
      this.$ = { bar: q(".bar"), pill: q(".pill"), tabsBox: q(".tabs"), tint: q(".tint"), clip: q(".tintclip"), lens: q(".lens"), rim: q(".rim"),
        rings: [...sr.querySelectorAll(".ringc")], scrim: q(".scrim"), menu: q(".menu"), np: q(".np") };
      if (this.$.np) { this.$.np.__v = {}; this.$.np.addEventListener("click", (e) => this._npTap(e)); this._npSwipe(this.$.np); }
      sr.querySelectorAll(".tint button, .ringc button").forEach((b) => { b.tabIndex = -1; b.setAttribute("aria-hidden", "true"); });
      this._tabs = [...this.$.tabsBox.children];
      this._bindPointer();
      // iOS sends the tap that opened the menu again as a click where the finger was: by then the scrim covers the bar
      // and would close the menu straight away (now and then, depending on timing)
      this.$.scrim.addEventListener("click", () => { if (performance.now() - this._openedAt > 400) this._closeMenu(); });
      this._ro?.disconnect();
      this._ro = new ResizeObserver(() => this._layout());
      this._ro.observe(this.$.bar);
      this._cur = -1; this._action = -1;
      this._layout();
    }

    // -------------------------------------------------------------------- layout (measured once, never inside the animation)
    // HA builds a view's bar (setConfig, hass) before attaching it, when every tab measures 0: the sizes are read again
    // once the bar is on the page
    _measure() {
      const { bar, tabsBox } = this.$, V = this._vertical, D = this._D;
      if (V) bar.style.height = `${this._tabs.length * 62 + 10}px`; else bar.style.height = "";
      D.bw = bar.clientWidth; D.bh = bar.clientHeight; D.tw = tabsBox.offsetWidth; D.th = tabsBox.offsetHeight;
      D.g = this._tabs.map((t) => V ? { x: t.offsetTop + 5, w: t.offsetHeight } : { x: t.offsetLeft + 5, w: t.offsetWidth });
      // the resting pill is at least as wide as the label plus some air (horizontal bar only)
      D.ex = this._tabs.map((t) => { const lb = t.querySelector(".lbl"); return V || !lb ? 0 : Math.max(0, lb.offsetWidth + 24 - t.offsetWidth); });
    }

    _layout() {
      if (!this.$) return;
      this._measure();
      const V = this._vertical, D = this._D;
      // centre the bar on the dashboard area (not under the HA sidebar), and keep the content clear of a left bar
      const view = huiRoot()?.shadowRoot?.querySelector("#view");
      const vr = view?.getBoundingClientRect();
      const wrap = this.shadowRoot.querySelector(".wrap");
      const preview = this.classList.contains("preview");
      if (preview) { wrap.style.left = wrap.style.right = ""; }
      else if (vr) {
        if (V) { wrap.style.left = `${vr.left + 12}px`; wrap.style.right = ""; }
        else { wrap.style.left = `${vr.left}px`; wrap.style.right = `${Math.max(0, window.innerWidth - vr.right)}px`; }
      }
      if (V && vr) this.style.setProperty("--lgn-np-x", `${Math.round((vr.left + D.bw + 24 + vr.right) / 2)}px`);
      this._padView(V && !preview ? D.bw + 24 : 0);
      this._badgeContrast();
      const k = this._idx();
      if (k >= 0) this._target(k, !this._running && !this._inFlight());
      this._render();
    }

    _padView(px) {
      const view = huiRoot()?.shadowRoot?.querySelector("#view");
      if (!view) return;
      if (px) { view.style.paddingLeft = `${px}px`; this._padded = view; }
      else if (this._padded) { this._padded.style.paddingLeft = ""; this._padded = null; }
    }

    // -------------------------------------------------------------------- which tab is selected
    _matchRoute() {
      const loc = location.pathname + location.hash;
      // an explicit 'selected' template wins
      let k = this._routes.findIndex((x) => x.r.selected !== undefined && this._tpl(x.r.selected, false));
      if (k >= 0) return k;
      // a popup opened by hash (Bubble Card, e.g. #alex) is selected while it is open
      if (location.hash) {
        k = this._routes.findIndex((x) => x.r.selected === undefined && x.r.url === location.hash);
        // …also when the popup was opened from a tab's menu (e.g. a profile in "More")
        if (k < 0) k = this._routes.findIndex((x) => x.popup?.some((p) => p.url === location.hash));
        if (k >= 0) return k;
      }
      let best = -1, bl = -1;
      this._routes.forEach((x, j) => {
        const u = x.r.url;
        if (!u || u.startsWith("#") || x.r.selected !== undefined) return;
        if ((loc === u || location.pathname === u || location.pathname.startsWith(u.endsWith("/") ? u : u + "/")) && u.length > bl) { best = j; bl = u.length; }
      });
      // a page reached from a popup (e.g. Energia in Altro) selects the tab that holds it
      if (best < 0) this._routes.forEach((x, j) => { if (best < 0 && x.popup?.some((p) => p.url && location.pathname === p.url)) best = j; });
      return best;
    }

    _idx() { return this._action >= 0 ? this._action : this._cur; }

    _syncActive(animate) {
      // while a page change waits for the lens, the address still shows the old page
      if (!this.$ || this._dragging || this._down >= 0 || this._navTo) return;
      const k = this._matchRoute();
      if (k === this._cur) return;
      this._cur = k;
      this._tabs.forEach((t, j) => t.toggleAttribute("aria-current", j === k));
      if (this._action >= 0 || k < 0) { this._render(); return; }
      if (animate) { this._S.tL = 1; this._target(k); }
      else if (this._inFlight()) this._target(k);
      else { this._target(k, true); this._render(); }
    }

    // -------------------------------------------------------------------- physics (from the preview, v24)
    _travel(n) { return (0.12 + 0.04 * n) * (this._config.speed ?? 1); }

    _target(k, jump) {
      const S = this._S, g = this._D.g[k];
      // not measured yet (bar still off the page): leave the target alone, so a lens handed over mid-run keeps heading
      // for the tab the previous view gave it instead of running back to the start of the bar
      if (!g || !(g.w > 0)) { if (this._shared && this.isConnected && this._inFlight()) this._kick(); return; }
      const d = g.x - S.x; S.tx = g.x; S.tw = g.w; S.tp = this._D.ex[k]; this._arrived = 0;
      if (jump) { S.x = g.x; S.w = g.w; S.p = S.tp; S.vx = S.vw = S.vp = 0; }
      else {
        // travel time grows with distance, so the spring is retuned for each move
        const n = Math.abs(d) / Math.max(40, g.w), om = 3.66 / this._travel(n);
        this._SPR.x = [om * om, 2 * 0.75 * om];
        if (Math.abs(d) > 1) this._dir = Math.sign(d);
      }
      this._kick();
    }

    _kick() {
      if (this._shared) SH.owner = this;   // the bar being touched or shown is the one that moves the lens
      if (!this._running) { this._running = true; this._last = performance.now(); requestAnimationFrame((t) => this._step(t)); }
    }

    _step(now) {
      const S = this._S, SPR = this._SPR, m = this._config.speed ?? 1;
      // rAF can hand back a time earlier than the kick, and slow frames make stiff springs blow up:
      // integrate in fixed 1/240 s sub-steps whatever the frame rate
      const dt = Math.max(0, Math.min(0.05, (now - this._last) / 1000)); this._last = Math.max(this._last, now);
      S.tJ = Math.min(1, Math.abs(S.vx) * m / 900);
      if (S.vx * this._dir < -40) S.tJ = 0;
      const keys = this._dragging ? ["w", "L", "J", "p"] : ["x", "w", "L", "J", "p"];
      const down = [620 / (m * m), 44 / m];
      for (let rest = dt; rest > 1e-6; rest -= 1 / 240) {
        const h = Math.min(1 / 240, rest);
        for (const k of keys) {
          const [K, Dm] = k === "L" && S.tL < S.L ? down : SPR[k];
          const a = K * (S["t" + k] - S[k]) - Dm * S["v" + k]; S["v" + k] += a * h; S[k] += S["v" + k] * h;
        }
      }
      for (const k of ["x", "w", "L", "J", "p"]) if (!Number.isFinite(S[k]) || !Number.isFinite(S["v" + k])) { S[k] = S["t" + k]; S["v" + k] = 0; }
      if (this._dragging) S.vx *= Math.pow(0.0005, dt);
      // a tap lifts the lens; it lingers a moment on the new tab, then sinks back into the pill
      if (this._down < 0 && !this._dragging && S.tL === 1 && (Math.abs(S.x - S.tx) < 3 || (S.tx - S.x) * this._dir < 0)) {
        if (!this._arrived) this._arrived = now; else if ((now - this._arrived) / 1000 > 0.12 * m) S.tL = 0;
      }
      // a first visit's page change goes out once the lens is (almost) there: HA's build pause then falls in the
      // moment the lens rests on the tab anyway
      if (this._navTo && (this._arrived || Math.abs(S.x - S.tx) < 0.15 * this._navDist)) this._flushNav();
      this._render();
      const settled = this._down < 0 && !this._dragging && Math.abs(S.x - S.tx) < 0.2 && Math.abs(S.vx) < 2 && Math.abs(S.w - S.tw) < 0.2 && Math.abs(S.vw) < 2
        && Math.abs(S.L - S.tL) < 0.003 && Math.abs(S.vL) < 0.03 && Math.abs(S.J) < 0.004 && Math.abs(S.vJ) < 0.05 && Math.abs(S.p - S.tp) < 0.2 && Math.abs(S.vp) < 2;
      if (!this.isConnected || (this._shared && SH.owner !== this)) { this._running = false; return; }
      if (settled) { S.L = S.tL; S.J = S.vJ = 0; this._render(); this._running = false; return; }
      requestAnimationFrame((t) => this._step(t));
    }

    _render() {
      if (!this.$ || !(this._D.bw > 0)) return;
      const { bar, pill, lens, rim, clip, tabsBox, tint, rings } = this.$, S = this._S, D = this._D, V = this._vertical;
      const f2 = (v) => v.toFixed(2), f3 = (v) => v.toFixed(3);
      const none = this._idx() < 0;
      // main axis = along the tabs (x on a bottom bar, y on a left bar); cross axis = the bar's thickness
      const MAIN = V ? D.bh : D.bw, CROSS = V ? D.bw : D.bh, H = CROSS - 10, L = Math.max(0, S.L);
      const J = Math.max(-0.6, Math.min(1, S.J)) * L;
      // elongated along the motion, and thicker than the bar (sticks out on both sides)
      const sm = 1 + L * 0.42 + 0.22 * J, sc = 1 + L * 0.36 - 0.04 * J;
      const cm = S.x + S.w / 2 - this._dir * Math.max(0, J) * S.w * 0.12;
      const W = S.w + Math.max(0, S.p) * Math.max(0, 1 - L * 1.5);
      const tr = (m, extra = "") => V ? `translate3d(0,${f2(m)}px,0)${extra}` : `translate3d(${f2(m)}px,0,0)${extra}`;
      put(pill, V ? "height" : "width", f2(W) + "px");
      put(pill, "transform", tr(S.x + S.w / 2 - W / 2));
      put(pill, "opacity", none ? "0" : f3(Math.max(0, 1 - L * 1.4)));
      const lt = tr(cm - W / 2, V ? ` scale(${f3(sc)},${f3(sm)})` : ` scale(${f3(sm)},${f3(sc)})`), lo = none ? "0" : f3(Math.min(1, L * 1.5));
      for (const el of [lens, rim]) { put(el, V ? "height" : "width", f2(W) + "px"); put(el, "transform", lt); put(el, "opacity", lo); }
      put(bar, "transform", `scale(${(1 + 0.025 * L).toFixed(4)})`);
      // the lens rectangle in bar coordinates
      const w = W * sm, h = H * sc, lm = cm - w / 2, lc = 5 + H / 2 - h / 2;
      const [rx, ry, rw, rh] = V ? [lc, lm, h, w] : [lm, lc, w, h];
      const r = Math.min(rw, rh) / 2;
      put(clip, "clipPath", none ? "inset(50%)" : `inset(${f2(ry)}px ${f2(D.bw - rx - rw)}px ${f2(D.bh - ry - rh)}px ${f2(rx)}px round ${f2(r)}px)`);
      put(tabsBox, "clipPath", none ? "none" : `path(evenodd, "M-20 -20H${D.tw + 20}V${D.th + 20}H-20Z ${cap(rx - 5, ry - 5, rw, rh)}")`);
      // magnified and smeared along the motion like through a drop of water
      const mm = 1 + 0.2 * L + 0.16 * J, mc = 1 + 0.2 * L - 0.05 * J;
      const org = V ? `50% ${f2(cm - 5)}px` : `${f2(cm - 5)}px 50%`;
      const sxy = (a, b) => V ? `scale(${f3(b)},${f3(a)})` : `scale(${f3(a)},${f3(b)})`;
      put(tint, "transformOrigin", org);
      put(tint, "transform", sxy(mm, mc));
      if (L > 0.01 && !none) {
        const k = 0.045 * L + 0.04 * Math.max(0, J), a = Math.min(1, L) * (0.5 + 0.5 * Math.min(1, Math.max(0, J)));
        const om = cm - 5, oc = H / 2;
        [[1 - k, 1 - k * 0.5], [1 + k, 1 + k * 0.5]].forEach(([fm, fc], i) => {
          const el = rings[i], km = mm * fm, kc = mc * fc;
          put(el, "visibility", "visible"); put(el, "opacity", a.toFixed(2));
          put(el, "transformOrigin", org); put(el, "transform", sxy(km, kc));
          // the mask lives in the copy's own (unscaled) coordinates: map the lens rectangle back through the scale
          const sm2 = w / km, sc2 = h / kc, pm = om + (lm - 5 - om) / km, pc = oc + (lc - 5 - oc) / kc;
          const ms = V ? `${f2(sc2)}px ${f2(sm2)}px` : `${f2(sm2)}px ${f2(sc2)}px`, mp = V ? `${f2(pc)}px ${f2(pm)}px` : `${f2(pm)}px ${f2(pc)}px`;
          put(el, "webkitMaskSize", ms); put(el, "maskSize", ms); put(el, "webkitMaskPosition", mp); put(el, "maskPosition", mp);
        });
      } else rings.forEach((el) => put(el, "visibility", "hidden"));
    }

    // -------------------------------------------------------------------- pointer: tap, hold, drag
    _bindPointer() {
      const bar = this.$.bar;
      let start = 0, lastMove = 0, held = false, holdTimer = 0, barC = 0;
      const local = (e) => { const D = this._D, s = 1 + 0.025 * Math.max(0, this._S.L); return this._vertical ? D.bh / 2 + (e.clientY - barC) / s : D.bw / 2 + (e.clientX - barC) / s; };
      const under = (m) => this._D.g.findIndex((g) => m >= g.x && m < g.x + g.w);
      const nearest = (m) => { let best = 0, bd = 1e9; this._D.g.forEach((g, j) => { const d = Math.abs(g.x + g.w / 2 - m); if (d < bd) { bd = d; best = j; } }); return best; };
      bar.addEventListener("pointerdown", (e) => {
        const S = this._S;
        const b = bar.getBoundingClientRect(); barC = this._vertical ? b.top + b.height / 2 : b.left + b.width / 2;
        // the tab is found by position: the clip hole under the lens is not hit-testable
        const k = under(local(e)); if (k < 0) return;
        this._down = k; this._dragging = false; held = false; start = this._vertical ? e.clientY : e.clientX;
        clearTimeout(holdTimer);
        if (this._routes[k].r.hold_action) holdTimer = setTimeout(() => { if (this._down === k && !this._dragging) { held = true; this._haptic("medium"); this._run(this._routes[k].r.hold_action, k); } }, 500);
        S.tL = 1; this._kick();
        try { bar.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
      });
      bar.addEventListener("pointermove", (e) => {
        if (this._down < 0) return;
        const S = this._S;
        const m = local(e), pos = this._vertical ? e.clientY : e.clientX;
        if (!this._dragging && Math.abs(pos - start) > 6) { this._dragging = true; lastMove = e.timeStamp; this._hover = -1; clearTimeout(holdTimer); }
        if (!this._dragging) return;
        const max = (this._vertical ? this._D.bh : this._D.bw) - S.w; let n = m - S.w / 2;
        if (n < 0) n *= 0.3; else if (n > max) n = max + (n - max) * 0.3;   // rubber band past the ends
        const dt = Math.max(1, e.timeStamp - lastMove) / 1000; lastMove = e.timeStamp;
        S.vx = 0.6 * S.vx + 0.4 * ((n - S.x) / dt); if (Math.abs(n - S.x) > 0.5) this._dir = Math.sign(n - S.x); S.x = S.tx = n;
        const k = nearest(m); if (k !== this._hover) { this._hover = k; S.tw = this._D.g[k].w; S.tp = this._D.ex[k]; this._haptic("selection"); }
        this._render(); this._kick();
      });
      const end = (e) => {
        if (this._down < 0) return;
        const S = this._S;
        const k0 = this._down; this._down = -1; clearTimeout(holdTimer);
        if (this._dragging) { this._dragging = false; this._activate(nearest(local(e)), true); return; }
        if (e.type === "pointercancel" || held) { S.tL = 0; if (held) { const k = this._idx(); if (k >= 0) this._target(k); } this._kick(); return; }
        this._activate(k0, false);
      };
      bar.addEventListener("pointerup", end); bar.addEventListener("pointercancel", end);
    }

    _haptic(kind) { this.dispatchEvent(new CustomEvent("haptic", { detail: kind, bubbles: true, composed: true })); }

    // a tab was chosen (tap, or released after a drag)
    _activate(k, dragged) {
      const x = this._routes[k], S = this._S;
      clearTimeout(this._navTimer); this._navTo = null;   // a new choice replaces a page change still waiting
      this._haptic("light");
      const act = x.r.tap_action;
      if (act && act.action === "open-popup") { this._openMenu(k); return; }
      this._closeMenu(true);
      if (act && act.action && act.action !== "navigate") { S.tL = 1; const c = this._idx(); if (c >= 0) this._target(c); this._run(act, k); return; }
      const url = act?.navigation_path || x.r.url;
      if (k === this._cur && !(url && url.startsWith("#"))) {
        // tapping the current tab scrolls back to the top, as on iOS
        S.tL = 1; this._target(k);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (!url) { S.tL = 1; const c = this._idx(); if (c >= 0) this._target(c); return; }
      // move the lens now, navigation follows
      this._cur = k; this._tabs.forEach((t, j) => t.toggleAttribute("aria-current", j === k));
      const from = S.x;
      S.tL = 1; this._target(k);
      if (this._shared && !/^https?:\/\//.test(url) && !SEEN.has(new URL(url, location.href).pathname)) {
        // first visit: wait for the lens (with a time limit in case frames stall)
        this._navTo = url; this._navDist = Math.max(1, Math.abs(S.tx - from));
        this._navTimer = setTimeout(() => this._flushNav(), 450 * (this._config.speed ?? 1));
        return;
      }
      this._navigate(url);
    }

    _flushNav() {
      clearTimeout(this._navTimer);
      const url = this._navTo; this._navTo = null;
      if (url) this._navigate(url);
    }

    _navigate(url) {
      if (/^https?:\/\//.test(url)) { window.open(url, "_blank", "noopener"); return; }
      if (url.startsWith("#")) { location.hash = url; return; }
      history.pushState(null, "", url);
      window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
    }

    // tap / hold actions besides plain navigation
    _run(act, k) {
      switch (act.action) {
        case "open-popup": this._openMenu(k); break;
        case "navigate": this._navigate(act.navigation_path); break;
        case "url": window.open(act.url_path, "_blank", "noopener"); break;
        case "toggle-menu": this.dispatchEvent(new CustomEvent("hass-toggle-menu", { bubbles: true, composed: true })); break;
        case "open-edit-mode": huiRoot()?.lovelace?.setEditMode(true); break;
        case "more-info": this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: act.entity }, bubbles: true, composed: true })); break;
        case "perform-action": case "call-service": {
          const [domain, service] = (act.perform_action || act.service || "").split(".");
          if (domain && service) this._hass.callService(domain, service, act.data || act.service_data || {}, act.target);
          break;
        }
        default: break;
      }
    }

    // -------------------------------------------------------------------- now playing
    // Each speaker can be playing in two ways, and the buttons must reach whoever is sending the music:
    //  - 'entity': its Music Assistant player;
    //  - 'direct': the speaker's own media player, for music sent to it straight from a phone (AirPlay).
    // While Music Assistant plays, the speaker says "AirPlay" too, with a title that arrives late and a "playing" that
    // lingers for a few seconds after a pause: Music Assistant always comes first, and right after it stops the speaker
    // is not believed yet.
    _nowOf(p, keep) {
      const st = this._hass.states, dead = ["unavailable", "unknown", "off", "standby"];
      const m = st[p.entity], d = st[p.direct], ma = m?.attributes || {}, da = d?.attributes || {};
      const mOk = !!m && !dead.includes(m.state), dOk = !!d && !dead.includes(d.state);
      // a grouped speaker follows its leader, which shows the music for the whole group
      const lead = Array.isArray(ma.group_members) && ma.group_members.length > 1 ? ma.group_members[0] : null;
      if (lead && lead !== p.entity && this._config.now_playing.players.some((x) => (x.entity || x) === lead)) return null;
      const sent = dOk && (da.source === undefined || (p.direct_sources || ["AirPlay"]).includes(da.source));
      const dState = sent && da.media_title ? String(da.playback ?? d.state) : null;
      const age = m ? Date.now() - new Date(m.last_changed).getTime() : Infinity;
      const as = (s, a, playing) => ({ id: s.entity_id, st: s, playing, title: a.media_title, artist: a.media_artist, art: a.entity_picture_local || a.entity_picture, name: p.name || a.friendly_name });
      if (mOk && ["playing", "buffering"].includes(m.state)) return as(m, ma, true);
      const same = String(ma.media_title || "").toLowerCase() === String(da.media_title || "").toLowerCase();
      const echo = mOk && !!ma.media_title && age < (same ? 60000 : 15000);
      if (dState === "playing" && !echo) return as(d, da, true);
      // paused: it stays until something else takes the speaker (TV, console). Music Assistant turns a pause into idle
      // after half a minute, but can still resume it
      const free = !p.direct || sent;
      if (mOk && ma.media_title && free && (m.state === "paused" || (m.state === "idle" && age < keep))) return as(m, ma, false);
      if (dState === "paused") return as(d, da, false);
      return null;
    }

    _nowPlaying() {
      const c = this._config?.now_playing, el = this.$?.np;
      clearTimeout(this._npTimer);
      if (!el || !c) { this._padBottom(0); return; }
      const keep = (c.keep_minutes ?? 5) * 60000, s = strings(this._hass);
      const on = (c.players || []).map((p) => this._nowOf(typeof p === "string" ? { entity: p } : p, keep)).filter(Boolean);
      const when = (x) => new Date(x.st.last_changed).getTime();
      const cur = on.sort((a, b) => b.playing - a.playing || when(b) - when(a))[0] || null;
      // swiped away while paused: it comes back when something plays again
      if (!cur || (cur.playing && !(this._npWant && this._npWant.id === cur.id && !this._npWant.playing && Date.now() - this._npWant.t < 6000))) NP.gone = false;
      const off = !cur || NP.gone;
      this._npCur = cur;
      if (cur) {
        if (this.isConnected) this._npTimer = setTimeout(() => this._nowPlaying(), 5000);   // some rules above depend on time only
        // a tapped button answers at once; the real state takes over when it arrives (or after 6 s)
        const w = this._npWant;
        if (w && (w.id !== cur.id || w.playing === cur.playing || Date.now() - w.t > 6000)) this._npWant = null;
        const playing = this._npWant ? this._npWant.playing : cur.playing;
        const title = cur.title || s.npNoTitle;
        const sub = [cur.artist, on.length > 1 ? cur.name : ""].filter(Boolean).join(" · ") || cur.name || "";
        const art = !cur.art ? "" : cur.art.startsWith("/") && this._hass.hassUrl ? this._hass.hassUrl(cur.art) : cur.art;
        const q = (x) => el.querySelector(x), set = (k, v, f) => { if (el.__v[k] !== v) { el.__v[k] = v; f(v); } };
        set("title", title, (v) => { q("b").textContent = v; });
        set("sub", sub, (v) => { q(".np-txt span").textContent = v; });
        set("art", art, (v) => {
          q(".np-art img")?.remove();
          if (!v) return;
          const i = new Image(); i.alt = ""; i.draggable = false; i.onerror = () => i.remove(); i.src = v; q(".np-art").append(i);
        });
        set("play", playing, (v) => { const b = q('[data-np="play"]'); b.innerHTML = npIcon(v ? "pause" : "play"); b.setAttribute("aria-label", v ? s.npPause : s.npPlay); });
        set("next", !!((cur.st.attributes.supported_features || 0) & 32), (v) => { q('[data-np="next"]').hidden = !v; });
        set("open", `${s.npOpen}: ${title}, ${sub}`, (v) => q(".np-open").setAttribute("aria-label", v));
      }
      // it slides only when the music starts or stops: the bar of the next view shows it already in place
      if (off !== el.classList.contains("off")) {
        const still = NP.off === off;
        el.classList.toggle("still", still); el.classList.toggle("off", off);
        if (still) { void el.offsetWidth; requestAnimationFrame(() => el.classList.remove("still")); }
      }
      if (this.isConnected) NP.off = off;
      this._padBottom(off || !this.isConnected || this._vertical || this.classList.contains("preview") ? 0 : 56);
    }

    // paused, the mini player can be swiped away to either side; while playing it only gives a little and springs back
    _npSwipe(el) {
      let d = null;
      const end = (e, cancelled) => {
        if (!d || d.id !== e.pointerId) return;
        const { on, dx, v, free } = d; d = null;
        if (!on) return;
        this._npDragged = performance.now();
        el.classList.remove("drag");
        if (cancelled || !free || (Math.abs(dx) < 90 && !(Math.abs(v) > 0.5 && Math.abs(dx) > 24 && v * dx > 0))) { el.style.translate = el.style.opacity = ""; return; }
        this._haptic("light");
        el.style.transition = "translate .22s ease-out,opacity .2s";
        el.style.translate = `${Math.sign(dx) * (el.offsetWidth + 40)}px`; el.style.opacity = "0";
        NP.gone = true;
        setTimeout(() => {
          NP.off = true;   // already out of sight: no second exit animation
          this._nowPlaying();
          el.style.translate = el.style.opacity = el.style.transition = "";
        }, 230);
      };
      el.addEventListener("pointerdown", (e) => {
        if (e.button || e.isPrimary === false || !this._npCur) return;
        d = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, lx: e.clientX, dx: 0, v: 0, on: false, free: !(this._npWant ? this._npWant.playing : this._npCur.playing) };
      });
      el.addEventListener("pointermove", (e) => {
        if (!d || d.id !== e.pointerId) return;
        const dx = e.clientX - d.x;
        if (!d.on) {
          if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
          d.on = true; el.classList.add("drag");
          try { el.setPointerCapture(e.pointerId); } catch (err) { /* the finger is already up */ }
        }
        const dt = e.timeStamp - d.t;
        if (dt > 0) { d.v = 0.6 * ((e.clientX - d.lx) / dt) + 0.4 * d.v; d.t = e.timeStamp; d.lx = e.clientX; }
        d.dx = dx;
        el.style.translate = `${d.free ? dx : Math.sign(dx) * Math.min(14, Math.abs(dx) * 0.12)}px`;
        el.style.opacity = d.free ? String(Math.max(0.25, 1 - Math.abs(dx) / 320)) : "";
      });
      el.addEventListener("pointerup", (e) => end(e, false));
      el.addEventListener("pointercancel", (e) => end(e, true));
    }

    _npTap(e) {
      const b = e.target.closest("button"), cur = this._npCur;
      if (!b || !cur || performance.now() - (this._npDragged || -1e9) < 300) return;
      this._haptic("light");
      const call = (service) => Promise.resolve(this._hass.callService("media_player", service, {}, { entity_id: cur.id }));
      if (b.dataset.np === "play") {
        const playing = this._npWant ? this._npWant.playing : cur.playing;
        this._npWant = { id: cur.id, playing: !playing, t: Date.now() };
        this._nowPlaying();
        call(playing ? "media_pause" : "media_play").catch(() => { this._npWant = null; this._nowPlaying(); });
      } else if (b.dataset.np === "next") {
        b.classList.add("wait");
        call("media_next_track").catch(() => {}).finally(() => setTimeout(() => b.classList.remove("wait"), 500));
      } else {
        const act = this._config.now_playing.tap_action;
        if (act) this._run(act, -1);
        else this.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId: cur.id }, bubbles: true, composed: true }));
      }
    }

    // room at the end of the page, so its last card can be scrolled clear of the mini player
    _padBottom(px) {
      if (!px && !this._padB) return;
      const view = this._padB || huiRoot()?.shadowRoot?.querySelector("#view");
      if (!view) return;
      view.style.paddingBottom = px ? `${px}px` : "";
      this._padB = px ? view : null;
    }

    // -------------------------------------------------------------------- popup menu
    _openMenu(k) {
      const { menu, scrim } = this.$, x = this._routes[k];
      if (this._action === k) { this._closeMenu(); return; }
      const items = x.popup || [];
      menu.innerHTML = items.map((p, j) => {
        const b = this._badge(p.badge);
        const rb = !b ? "" : b.count !== null ? `<span class="rb n" style="background:${esc(b.color)};color:${esc(b.text || "#fff")}">${esc(b.count)}</span>` : `<span class="rb" style="background:${esc(b.color)}"></span>`;
        const cur = p.url && location.pathname === p.url ? " cur" : "";
        const pic = this._image(p);
        const ic = pic ? `<img class="av" src="${esc(pic)}" alt="">` : `<ha-icon icon="${esc(this._tpl(p.icon, "mdi:circle-outline"))}"></ha-icon>`;
        return `<button type="button" role="menuitem" class="${cur}" data-j="${j}">${ic}${esc(this._tpl(p.label, ""))}${rb}</button>`;
      }).join("");
      menu.onclick = (e) => {
        const btn = e.target.closest("button"); if (!btn) return;
        const p = items[+btn.dataset.j]; this._haptic("light"); this._closeMenu();
        if (p.tap_action) this._run(p.tap_action, k); else if (p.url) this._navigate(p.url);
      };
      // the menu blooms out of its tab, and lines up with the end of the bar on that side. The bar may be slightly
      // swollen while the lens is up: use its size at rest, around its centre
      const tr = this._tabs[k].getBoundingClientRect(), br = this.$.bar.getBoundingClientRect(), D = this._D;
      const bx = br.left + br.width / 2, by = br.top + br.height / 2;
      const bar = { left: bx - D.bw / 2, right: bx + D.bw / 2, top: by - D.bh / 2 };
      menu.style.left = menu.style.right = menu.style.top = menu.style.bottom = "";
      if (this._vertical) {
        menu.style.left = `${bar.right + 10}px`;
        menu.style.top = `${clamp(tr.top - 10, 10, window.innerHeight - 20 - Math.min(items.length * 46 + 12, window.innerHeight * 0.7))}px`;
        menu.style.transformOrigin = "-10% 20%";
      } else {
        menu.style.bottom = `${window.innerHeight - bar.top + 12}px`;
        const cx = tr.left + tr.width / 2, ox = (x) => `${clamp(x / 236 * 100, 10, 90).toFixed(0)}% 110%`;
        if (cx > window.innerWidth / 2) { menu.style.right = `${window.innerWidth - bar.right}px`; menu.style.transformOrigin = ox(236 - (bar.right - cx)); }
        else { menu.style.left = `${bar.left}px`; menu.style.transformOrigin = ox(cx - bar.left); }
      }
      menu.classList.add("on"); scrim.classList.add("on"); this._openedAt = performance.now();
      this._action = k; this._S.tL = 1; this._target(k);
    }

    _closeMenu(silent) {
      if (!this.$ || this._action < 0) return;
      this.$.menu.classList.remove("on"); this.$.scrim.classList.remove("on");
      this._action = -1;
      if (!silent && this._cur >= 0) { this._S.tL = 1; this._target(this._cur); } else this._render();
    }
  }

  // ------------------------------------------------------------------------------------------------ navbar-card import
  // Turns navbar-card's JS templates into the card's own fields, for the patterns a navbar-card config usually has:
  // a list of entities in a state (badges), "user.name != X" (visibility), navbar.isDesktop / isMobile, a person's
  // picture, and 'selected' templates the card no longer needs. Anything else is left as it is.
  const fromNavbarCard = (item) => {
    const r = { ...item }, txt = (v) => (typeof v === "string" && TPL.test(v) ? v.match(TPL)[1] : null);
    const ids = (t) => { const m = t && t.match(/\[([^\]]*)\]/); return m ? [...m[1].matchAll(/["']([\w.]+)["']/g)].map((x) => x[1]) : null; };
    if (r.badge) {
      const t = txt(r.badge.show), list = ids(t), st = t && t.match(/state\s*===?\s*["']([^"']+)["']/);
      if (list && st) {
        const b = { entities: list, state: st[1], mode: r.badge.count !== undefined ? "count" : "dot" };
        if (r.badge.color) b.color = r.badge.color;
        r.badge = b;
      }
    }
    const h = txt(r.hidden);
    if (h) {
      const u = h.match(/user\.name\s*!==?\s*["']([^"']+)["']/);
      if (u) { r.visible_to = [u[1]]; delete r.hidden; }
      else if (/navbar\.isDesktop/.test(h)) { r.show_on = "mobile"; delete r.hidden; }
      else if (/navbar\.isMobile/.test(h)) { r.show_on = "desktop"; delete r.hidden; }
    } else if (r.hidden === false) delete r.hidden;
    const im = txt(r.image), pm = im && im.match(/states\[\s*["'](person\.[\w]+)["']\s*\]/);
    if (pm) { r.person = pm[1]; delete r.image; }
    const sel = txt(r.selected);
    if (sel && (/location\.hash/.test(sel) || /startsWith/.test(sel))) delete r.selected;
    if (Array.isArray(r.popup)) r.popup = r.popup.map(fromNavbarCard);
    return r;
  };
  const importConfig = (src) => {
    const out = { type: `custom:${TAG}`, routes: (src.routes || []).map(fromNavbarCard) };
    for (const k of ["desktop", "mobile", "transparency", "speed", "selected_color", "max_width", "now_playing"]) if (src[k] !== undefined) out[k] = src[k];
    if (out.desktop) out.desktop = { position: out.desktop.position, min_width: out.desktop.min_width, show_labels: out.desktop.show_labels };
    if (out.mobile) out.mobile = { show_labels: out.mobile.show_labels };
    return JSON.parse(JSON.stringify(out));
  };

  // ------------------------------------------------------------------------------------------------ visual editor
  // Italian when the Home Assistant frontend is in Italian, English otherwise
  const STR = {
    it: {
      labels: {
        transparency: "Trasparenza del vetro (0 coprente, 100 trasparente)", speed: "Durata dell'animazione (1 = normale, più alto = più lenta)",
        selected_color: "Colore della scheda selezionata (vuoto = blu di iOS)", mobile_labels: "Nomi sotto le icone sul telefono",
        desktop_position: "Posizione su computer", desktop_min_width: "Da quale larghezza è «computer» (px)", desktop_labels: "Nomi sotto le icone su computer",
        label: "Nome", icon: "Icona", tap: "Al tocco", url: "Pagina o popup (es. /lovelace/home oppure #alex)",
        person: "Foto di una persona al posto dell'icona", visible_to: "Visibile solo a (vuoto = tutti)", show_on: "Mostra su",
        badge_entities: "Badge: entità da contare", badge_state: "Badge: stato che conta (es. on, playing; più stati separati da virgola)",
        badge_mode: "Badge: tipo", badge_color: "Badge: colore", hold: "Tenendo premuto", from_view: "Prendi la configurazione dalla vista",
      },
      colors: ["Rosso", "Giallo", "Verde", "Blu", "Arancione", "Viola", "Colore principale del tema"],
      linkedView: (v) => `Questa barra usa la configurazione della vista <b>${v}</b>, così è uguale in tutte le viste. Per cambiare schede, badge e aspetto apri l'editor della barra in quella vista.`,
      linkedTpl: (t) => `Questa barra legge il template di navbar-card <b>${t}</b>.`,
      importHere: "Importa qui e rendi modificabile", makeOwn: "Rendi indipendente e modificabile qui",
      linked: "Barra collegata", appearance: "Aspetto", desktop: "Su computer", tabs: "Schede", menuItems: "Voci del menu",
      tplWarn: "Alcune voci usano ancora template JavaScript <code>[[[ ]]]</code>: funzionano, ma qui non si vedono. Puoi modificarle dall'editor YAML.",
      tabsNote: "Tocca una scheda per modificarla. Le frecce cambiano l'ordine.",
      bottom: "In basso", left: "A sinistra", addTab: "Aggiungi una scheda", newTab: "Nuova scheda", addItem: "Aggiungi una voce", newItem: "Nuova voce",
      up: "Sposta su", down: "Sposta giù", del: "Elimina",
      tapPage: "Apri una pagina o un popup", tapMenu: "Apri il menu della scheda", tapSidebar: "Apri la barra laterale di HA", tapEdit: "Modifica la dashboard",
      showAll: "Telefono e computer", showMobile: "Solo telefono", showDesktop: "Solo computer", count: "Numero", dot: "Pallino", none: "Niente",
      badgeTpl: "Il badge di questa voce usa un template JavaScript: modificalo dall'editor YAML.",
      itemTpl: "Questa voce usa template JavaScript (visibilità o immagine): restano attivi, modificali dall'editor YAML.",
      nav: "Navigazione",
      npBar: "In riproduzione", npOpen: "Apri la musica", npPlay: "Riproduci", npPause: "Pausa", npNext: "Brano successivo", npNoTitle: "Musica in riproduzione",
    },
    en: {
      labels: {
        transparency: "Glass transparency (0 frosted, 100 clear)", speed: "Animation duration (1 = normal, higher = slower)",
        selected_color: "Selected tab colour (empty = iOS blue)", mobile_labels: "Names under the icons on phones",
        desktop_position: "Position on computers", desktop_min_width: "Width from which a screen counts as a computer (px)", desktop_labels: "Names under the icons on computers",
        label: "Name", icon: "Icon", tap: "On tap", url: "Page or popup (e.g. /lovelace/home or #john)",
        person: "A person's picture instead of the icon", visible_to: "Only visible to (empty = everyone)", show_on: "Show on",
        badge_entities: "Badge: entities to count", badge_state: "Badge: state that counts (e.g. on, playing; several states separated by commas)",
        badge_mode: "Badge: type", badge_color: "Badge: colour", hold: "On long press", from_view: "Take the configuration from the view",
      },
      colors: ["Red", "Yellow", "Green", "Blue", "Orange", "Purple", "Theme primary colour"],
      linkedView: (v) => `This bar uses the configuration of the <b>${v}</b> view, so it is the same in every view. To change tabs, badges and look, open the bar's editor in that view.`,
      linkedTpl: (t) => `This bar reads the navbar-card template <b>${t}</b>.`,
      importHere: "Import here and make it editable", makeOwn: "Make it independent and editable here",
      linked: "Linked bar", appearance: "Look", desktop: "On computers", tabs: "Tabs", menuItems: "Menu items",
      tplWarn: "Some items still use JavaScript templates <code>[[[ ]]]</code>: they work, but are not shown here. You can edit them in the YAML editor.",
      tabsNote: "Tap a tab to edit it. The arrows change the order.",
      bottom: "At the bottom", left: "On the left", addTab: "Add a tab", newTab: "New tab", addItem: "Add an item", newItem: "New item",
      up: "Move up", down: "Move down", del: "Delete",
      tapPage: "Open a page or a popup", tapMenu: "Open the tab's menu", tapSidebar: "Open the HA sidebar", tapEdit: "Edit the dashboard",
      showAll: "Phones and computers", showMobile: "Phones only", showDesktop: "Computers only", count: "Number", dot: "Dot", none: "Nothing",
      badgeTpl: "This item's badge uses a JavaScript template: edit it in the YAML editor.",
      itemTpl: "This item uses JavaScript templates (visibility or picture): they stay active, edit them in the YAML editor.",
      nav: "Navigation",
      npBar: "Now playing", npOpen: "Open the music", npPlay: "Play", npPause: "Pause", npNext: "Next track", npNoTitle: "Music playing",
    },
  };
  const strings = (hass) => (String(hass?.locale?.language || hass?.language || "en").startsWith("it") ? STR.it : STR.en);
  const COLOR_VALUES = ["var(--red-color)", "var(--yellow-color)", "var(--green-color)", "var(--blue-color)", "var(--orange-color)", "var(--purple-color)", "var(--primary-color)"];
  const TAP = { "open-popup": "menu", "toggle-menu": "sidebar", "open-edit-mode": "edit" };
  const TAP_BACK = { menu: "open-popup", sidebar: "toggle-menu", edit: "open-edit-mode" };

  const EDITOR_CSS = `
:host{display:block}
.box{border:1px solid var(--divider-color);border-radius:12px;margin:0 0 12px;overflow:hidden}
.box > h3{margin:0;padding:12px 14px;font-size:15px;font-weight:500;background:var(--secondary-background-color)}
.box > .in{padding:12px 14px}
.note{font-size:13px;line-height:1.45;color:var(--secondary-text-color);margin:0 0 10px}
.warn{color:var(--warning-color,#e8a317)}
.item{border:1px solid var(--divider-color);border-radius:10px;margin:0 0 8px}
.item.sub{margin-left:8px}
.head{display:flex;align-items:center;gap:10px;padding:8px 6px 8px 12px;cursor:pointer}
.head .t{flex:1;min-width:0;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.head img{width:24px;height:24px;border-radius:50%;object-fit:cover}
.head small{color:var(--secondary-text-color);margin-left:6px}
.btn{border:0;background:none;color:var(--primary-text-color);width:34px;height:34px;border-radius:50%;cursor:pointer;display:grid;place-items:center;padding:0}
.btn:hover{background:var(--secondary-background-color)} .btn[disabled]{opacity:.3;cursor:default}
.body{padding:4px 12px 12px;border-top:1px solid var(--divider-color)}
.add{display:flex;align-items:center;gap:8px;border:1px dashed var(--divider-color);background:none;color:var(--primary-color);border-radius:10px;width:100%;padding:10px 12px;font:inherit;cursor:pointer}
.sublist{margin-top:12px}
.sublist h4{margin:0 0 8px;font-size:13px;font-weight:500;color:var(--secondary-text-color)}
.main{border:0;border-radius:18px;padding:8px 14px;background:var(--primary-color);color:var(--text-primary-color,#fff);font:inherit;cursor:pointer;margin-top:4px}
`;

  class LiquidGlassNavbarEditor extends HTMLElement {
    constructor() { super(); this.attachShadow({ mode: "open" }); this._open = new Set(); this._users = null; }

    set hass(h) {
      this._hass = h;
      this.shadowRoot.querySelectorAll("ha-form").forEach((f) => { f.hass = h; });
      if (!this._users) this._loadUsers();
    }

    // HA hands every change straight back: when it is what the editor already has, keep the editor's own object
    // (the forms hold references into it); a different config (e.g. from the YAML editor) redraws everything
    setConfig(config) {
      if (this._config && JSON.stringify(config) === JSON.stringify(this._config)) return;
      this._config = JSON.parse(JSON.stringify(config));
      this._rerender();
    }

    _rerender() { this._sig = this._structure(); this._render(); }

    async connectedCallback() {
      // ha-form is loaded lazily by HA; make sure it exists before drawing the forms
      if (!customElements.get("ha-form")) {
        try { const h = await window.loadCardHelpers(); const c = await h.createCardElement({ type: "entities", entities: [] }); await c.constructor.getConfigElement(); }
        catch (e) { /* the editor will draw once HA has loaded it */ }
      }
      this._render();
    }

    _structure() {
      const c = this._config || {};
      return JSON.stringify([c.from_view, c.template, (c.routes || []).map((r) => [r.tap_action?.action, r.hold_action?.action, (r.popup || []).length]), [...this._open], this._users]);
    }

    async _loadUsers() {
      this._users = [];
      try {
        const list = await this._hass.callWS({ type: "config/auth/list" });
        this._users = list.filter((u) => !u.system_generated && u.is_active !== false).map((u) => u.name);
      } catch (e) {
        this._users = Object.values(this._hass.states).filter((s) => s.entity_id.startsWith("person.")).map((s) => s.attributes.friendly_name);
      }
      if (this._config) this._rerender();
    }

    // HA gets its own copy: it may freeze what it receives, and the editor keeps editing its object
    _fire() { this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: JSON.parse(JSON.stringify(this._config)) }, bubbles: true, composed: true })); }

    // Some HA fields report a "change" on their own (when they finish loading, or with the value they already have).
    // Those must never be written back: only real changes, and only from forms that are still on screen.
    _form(schema, data, onChange) {
      const f = document.createElement("ha-form");
      f.hass = this._hass; f.schema = schema; f.data = data;
      const T = strings(this._hass);
      f.computeLabel = (s) => T.labels[s.name] ?? s.name;
      let last = JSON.stringify(data);
      f.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        const v = ev.detail.value, j = JSON.stringify(v);
        if (!f.isConnected || j === last) return;
        last = j; f.data = v;
        onChange(v);
      });
      return f;
    }

    _box(title, ...children) {
      const b = document.createElement("div"); b.className = "box";
      b.innerHTML = `<h3>${esc(title)}</h3><div class="in"></div>`;
      children.forEach((c) => c && b.lastElementChild.append(c));
      return b;
    }

    _note(html, cls = "") { const p = document.createElement("p"); p.className = `note ${cls}`; p.innerHTML = html; return p; }

    _render() {
      const sr = this.shadowRoot, c = this._config, T = strings(this._hass);
      if (!c || !this._hass || !customElements.get("ha-form")) { sr.innerHTML = `<style>${EDITOR_CSS}</style>`; return; }
      sr.innerHTML = `<style>${EDITOR_CSS}</style>`;
      const ll = huiRoot()?.lovelace?.config;
      // a linked bar: its configuration lives in another view (or in navbar-card's templates)
      if (c.from_view || c.template) {
        const views = (ll?.views || []).filter((v) => v.footer?.card?.type === `custom:${TAG}` && Array.isArray(v.footer.card.routes));
        const src = sourceConfig(ll, c);
        const kids = [];
        kids.push(this._note(c.from_view ? T.linkedView(esc(c.from_view)) : T.linkedTpl(esc(c.template))));
        if (c.from_view && views.length) kids.push(this._form([{ name: "from_view", selector: { select: { mode: "dropdown", options: views.map((v) => ({ value: v.path, label: v.title || v.path })) } } }],
          { from_view: c.from_view }, (v) => { this._config = { ...this._config, from_view: v.from_view }; this._fire(); }));
        if (src) {
          const b = document.createElement("button"); b.className = "main";
          b.textContent = c.template ? T.importHere : T.makeOwn;
          b.onclick = () => { this._config = importConfig(src); this._fire(); this._rerender(); };
          kids.push(b);
        }
        sr.append(this._box(T.linked, ...kids));
        return;
      }
      const tpl = JSON.stringify(c).includes("[[[");
      // appearance
      sr.append(this._box(T.appearance,
        tpl ? this._note(T.tplWarn, "warn") : null,
        this._form([
          { name: "transparency", selector: { number: { min: 0, max: 100, step: 5, mode: "slider" } } },
          { name: "speed", selector: { number: { min: 0.7, max: 1.8, step: 0.05, mode: "slider" } } },
          { name: "selected_color", selector: { text: {} } },
          { name: "mobile_labels", selector: { boolean: {} } },
        ], { transparency: c.transparency ?? 75, speed: c.speed ?? 1, selected_color: c.selected_color ?? "", mobile_labels: c.mobile?.show_labels ?? true }, (d) => {
          this._edit((cfg) => {
            cfg.transparency = d.transparency; cfg.speed = d.speed; cfg.mobile = { ...cfg.mobile, show_labels: d.mobile_labels };
            if (d.selected_color) cfg.selected_color = d.selected_color; else delete cfg.selected_color;
          });
          this._fire();
        })));
      sr.append(this._box(T.desktop, this._form([
        { name: "desktop_position", selector: { select: { mode: "dropdown", options: [{ value: "bottom", label: T.bottom }, { value: "left", label: T.left }] } } },
        { type: "grid", name: "", schema: [
          { name: "desktop_min_width", selector: { number: { min: 400, max: 2000, step: 1, mode: "box", unit_of_measurement: "px" } } },
          { name: "desktop_labels", selector: { boolean: {} } },
        ] },
      ], { desktop_position: c.desktop?.position ?? "bottom", desktop_min_width: c.desktop?.min_width ?? 768, desktop_labels: c.desktop?.show_labels ?? true }, (d) => {
        this._edit((cfg) => { cfg.desktop = { ...cfg.desktop, position: d.desktop_position, min_width: d.desktop_min_width, show_labels: d.desktop_labels }; });
        this._fire();
      })));
      // tabs
      const list = document.createElement("div"), routes = c.routes || [];
      routes.forEach((r, i) => list.append(this._item(r, `r${i}`, -1, i, routes.length)));
      list.append(this._addButton(T.addTab, () => {
        this._edit((cfg) => this._list(cfg, -1).push({ icon: "mdi:circle-outline", label: T.newTab, url: "" }));
        this._open.add(`r${this._config.routes.length - 1}`); this._changed(true);
      }));
      sr.append(this._box(T.tabs, this._note(T.tabsNote), list));
    }

    // Every change starts from a fresh, unfrozen copy of the config (HA freezes the configs it is handed, and a frozen
    // array silently ignores a swap), and items are addressed by their position in the current config.
    _edit(fn) { this._config = JSON.parse(JSON.stringify(this._config)); fn(this._config); }
    _list(cfg, pi) {
      if (pi < 0) return (cfg.routes = cfg.routes || []);
      const r = cfg.routes[pi]; return (r.popup = r.popup || []);
    }

    // what is open follows the items when they move (an open menu stays open while its items are reordered)
    _remapOpen(pi, map) {
      const out = new Set();
      for (const k of this._open) {
        const m = k.match(/^r(\d+)(?:p(\d+))?$/); if (!m) continue;
        let r = +m[1], p = m[2] === undefined ? null : +m[2];
        if (pi < 0) r = map(r);
        else if (r === pi && p !== null) p = map(p);
        if (r < 0 || (p !== null && p < 0)) continue;
        out.add(p === null ? `r${r}` : `r${r}p${p}`);
      }
      this._open = out;
    }

    _addButton(text, fn) {
      const b = document.createElement("button"); b.className = "add";
      b.innerHTML = `<ha-icon icon="mdi:plus"></ha-icon>${esc(text)}`; b.onclick = fn; return b;
    }

    _changed(structure) { this._fire(); if (structure) this._rerender(); }

    // one tab (pi = -1) or one item of tab pi's menu
    _item(r, key, pi, i, n) {
      const sub = pi >= 0, T = strings(this._hass);
      const box = document.createElement("div"); box.className = `item${sub ? " sub" : ""}`;
      const pic = r.person && this._hass.states[r.person]?.attributes?.entity_picture;
      const extra = r.tap_action?.action === "open-popup" ? "menu" : r.url ? r.url : "";
      const head = document.createElement("div"); head.className = "head";
      head.innerHTML = `${pic ? `<img src="${esc(pic)}" alt="">` : `<ha-icon icon="${esc(typeof r.icon === "string" && !TPL.test(r.icon) ? r.icon : "mdi:circle-outline")}"></ha-icon>`}
        <span class="t">${esc(typeof r.label === "string" ? r.label : "")}<small>${esc(extra)}</small></span>
        <button class="btn" data-a="up" title="${T.up}" ${i === 0 ? "disabled" : ""}><ha-icon icon="mdi:arrow-up"></ha-icon></button>
        <button class="btn" data-a="down" title="${T.down}" ${i === n - 1 ? "disabled" : ""}><ha-icon icon="mdi:arrow-down"></ha-icon></button>
        <button class="btn" data-a="del" title="${T.del}"><ha-icon icon="mdi:delete-outline"></ha-icon></button>
        <ha-icon icon="mdi:chevron-${this._open.has(key) ? "up" : "down"}"></ha-icon>`;
      head.addEventListener("click", (e) => {
        const a = e.target.closest("button")?.dataset.a;
        if (a === "up" || a === "down" || a === "del") {
          let map = null;
          this._edit((cfg) => {
            const l = this._list(cfg, pi);
            const sw = (x, y) => { [l[x], l[y]] = [l[y], l[x]]; map = (k) => (k === x ? y : k === y ? x : k); };
            if (a === "up" && i > 0) sw(i - 1, i);
            else if (a === "down" && i < l.length - 1) sw(i, i + 1);
            else if (a === "del") { l.splice(i, 1); map = (k) => (k === i ? -1 : k > i ? k - 1 : k); }
          });
          if (map) this._remapOpen(pi, map);
          this._changed(true);
          return;
        }
        if (a) return;
        if (this._open.has(key)) this._open.delete(key); else this._open.add(key);
        this._rerender();
      });
      box.append(head);
      if (!this._open.has(key)) return box;
      const body = document.createElement("div"); body.className = "body";
      body.append(this._itemForm(r, pi, i));
      if (!sub && (r.tap_action?.action === "open-popup" || r.hold_action?.action === "open-popup")) {
        const sl = document.createElement("div"); sl.className = "sublist";
        sl.innerHTML = `<h4>${T.menuItems}</h4>`;
        const items = r.popup || [];
        items.forEach((p, j) => sl.append(this._item(p, `${key}p${j}`, i, j, items.length)));
        sl.append(this._addButton(T.addItem, () => {
          this._edit((cfg) => this._list(cfg, i).push({ icon: "mdi:circle-outline", label: T.newItem, url: "" }));
          this._open.add(`${key}p${this._config.routes[i].popup.length - 1}`); this._changed(true);
        }));
        body.append(sl);
      }
      box.append(body);
      return box;
    }

    _itemForm(r, pi, i) {
      const sub = pi >= 0, T = strings(this._hass);
      const tap = TAP[r.tap_action?.action] || "page";
      const users = (this._users || []).map((u) => ({ value: u, label: u }));
      const tapOpts = [{ value: "page", label: T.tapPage }, ...(sub ? [] : [{ value: "menu", label: T.tapMenu }]),
        { value: "sidebar", label: T.tapSidebar }, { value: "edit", label: T.tapEdit }];
      const nb = r.badge && Array.isArray(r.badge.entities), tplBadge = !!(r.badge && !nb);
      const schema = [
        { type: "grid", name: "", schema: [{ name: "label", selector: { text: {} } }, { name: "icon", selector: { icon: {} } }] },
        { name: "tap", selector: { select: { mode: "dropdown", options: tapOpts } } },
        ...(tap === "page" ? [{ name: "url", selector: { navigation: {} } }] : []),
        { name: "person", selector: { entity: { domain: "person" } } },
        { type: "grid", name: "", schema: [
          { name: "visible_to", selector: { select: { multiple: true, mode: "dropdown", options: users } } },
          { name: "show_on", selector: { select: { mode: "dropdown", options: [{ value: "all", label: T.showAll }, { value: "mobile", label: T.showMobile }, { value: "desktop", label: T.showDesktop }] } } },
        ] },
        ...(tplBadge ? [] : [
          { name: "badge_entities", selector: { entity: { multiple: true } } },
          { type: "grid", name: "", schema: [
            { name: "badge_state", selector: { text: {} } },
            { name: "badge_mode", selector: { select: { mode: "dropdown", options: [{ value: "count", label: T.count }, { value: "dot", label: T.dot }] } } },
          ] },
          { name: "badge_color", selector: { select: { mode: "dropdown", custom_value: true, options: COLOR_VALUES.map((value, j) => ({ value, label: T.colors[j] })) } } },
        ]),
        ...(sub ? [] : [{ name: "hold", selector: { select: { mode: "dropdown", options: [{ value: "none", label: T.none }, { value: "menu", label: T.tapMenu }] } } }]),
      ];
      const data = {
        label: typeof r.label === "string" ? r.label : "", icon: typeof r.icon === "string" && !TPL.test(r.icon) ? r.icon : "",
        tap, url: r.url ?? r.tap_action?.navigation_path ?? "", person: r.person ?? "",
        visible_to: r.visible_to ?? [], show_on: r.show_on ?? "all",
        badge_entities: nb ? r.badge.entities : [], badge_state: nb ? (r.badge.state ?? "on") : "on",
        badge_mode: nb ? (r.badge.mode === "dot" || r.badge.count === false ? "dot" : "count") : "count",
        badge_color: nb ? (r.badge.color ?? "var(--red-color)") : "var(--red-color)",
        hold: r.hold_action?.action === "open-popup" ? "menu" : "none",
      };
      const wrap = document.createElement("div");
      if (tplBadge) wrap.append(this._note(T.badgeTpl, "warn"));
      if (typeof r.hidden === "string" || typeof r.image === "string") wrap.append(this._note(T.itemTpl, "warn"));
      wrap.append(this._form(schema, data, (d) => {
        const structural = d.tap !== tap || (d.hold ?? "none") !== data.hold;
        this._edit((cfg) => {
          const l = this._list(cfg, pi), cur = l[i];
          if (!cur) return;
          const o = { ...cur, label: d.label, icon: d.icon || "mdi:circle-outline" };
          delete o.tap_action;
          if (d.tap === "page") o.url = d.url || ""; else { delete o.url; o.tap_action = { action: TAP_BACK[d.tap] }; }
          if (d.person) { o.person = d.person; delete o.image; } else delete o.person;
          if (d.visible_to?.length) o.visible_to = d.visible_to; else delete o.visible_to;
          if (d.show_on && d.show_on !== "all") o.show_on = d.show_on; else delete o.show_on;
          if (!tplBadge) {
            if (d.badge_entities?.length) o.badge = { entities: d.badge_entities, state: d.badge_state || "on", mode: d.badge_mode || "count", color: d.badge_color || "var(--red-color)" };
            else delete o.badge;
          }
          if (!sub) { if (d.hold === "menu") o.hold_action = { action: "open-popup" }; else delete o.hold_action; }
          if (!sub && (o.tap_action?.action === "open-popup" || o.hold_action?.action === "open-popup")) o.popup = o.popup || [];
          l[i] = o;
        });
        this._changed(structural);
      }));
      return wrap;
    }
  }
  customElements.define(`${TAG}-editor`, LiquidGlassNavbarEditor);

  customElements.define(TAG, LiquidGlassNavbar);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: TAG, name: "Liquid Glass Navbar", description: "An iOS 26 style tab bar with a liquid glass lens.", preview: false });
  console.info(`%c LIQUID-GLASS-NAVBAR %c ${VERSION} `, "background:#0a7aff;color:#fff;border-radius:3px 0 0 3px", "background:#333;color:#fff;border-radius:0 3px 3px 0");
})();
