/**
 * LoongClan Cross-App Dock (https://loongclan.xyz/js/dock.js)
 * Zero-dependency, Shadow DOM isolated cross-app launcher driven by /registry.json.
 * Usage:
 *   <script src="https://loongclan.xyz/js/dock.js" data-app-id="7drops" defer></script>
 *   <script src="https://loongclan.xyz/js/dock.js" data-app-id="hp" data-floating="false" defer></script>
 *
 * Host API (window.LoongDock):
 *   - loadApps(): Promise<App[]>
 *   - renderInline(container, options?)
 *   - open(options?): Promise<void>   // options: { placement?: 'top' | 'bottom' }
 *   - close(): void
 *   - toggle(options?): Promise<void>
 *   - isOpen(): boolean
 *   - setVisible(visible: boolean): void
 */
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.LoongDock) return;

  const REGISTRY_URL = 'https://loongclan.xyz/registry.json';
  const CACHE_KEY = 'loong_registry_cache_v1';
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  const currentScript =
    document.currentScript ||
    document.querySelector('script[src*="loongclan.xyz/js/dock.js"]') ||
    document.querySelector('script[data-app-id]');
  const CURRENT_APP_ID = (currentScript && currentScript.getAttribute('data-app-id')) || '';
  const POSITION = (currentScript && currentScript.getAttribute('data-position')) || 'bottom-right';
  const HIDE_FLOATING = (currentScript && currentScript.getAttribute('data-floating')) === 'false';

  function isZh() {
    const lang = (document.documentElement.lang || navigator.language || 'en').toLowerCase();
    return lang.startsWith('zh');
  }

  const TRACK_URL = 'https://api.loongclan.xyz/api/v1/track';

  function sendTrack(fromApp, toApp, placement) {
    try {
      const payload = JSON.stringify({
        from_app: String(fromApp || 'portal').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'portal',
        to_app: String(toApp || 'portal').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32) || 'portal',
        placement: placement || 'loong_dock',
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon(TRACK_URL, new Blob([payload], { type: 'text/plain;charset=UTF-8' }));
      } else {
        fetch(TRACK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }

  function withUtm(rawUrl, sourceId, medium) {
    try {
      const u = new URL(rawUrl);
      if (sourceId) u.searchParams.set('utm_source', sourceId);
      u.searchParams.set('utm_medium', medium || 'loong_dock');
      return u.toString();
    } catch {
      return rawUrl;
    }
  }

  function readCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.apps)) return null;
      if (Date.now() - Number(parsed.ts || 0) > CACHE_TTL_MS) return null;
      return parsed.apps;
    } catch {
      return null;
    }
  }

  function writeCache(apps) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), apps }));
    } catch {
      // ignore quota / private mode
    }
  }

  let fetchPromise = null;
  async function loadApps() {
    const cached = readCache();
    if (cached) return cached;
    if (!fetchPromise) {
      fetchPromise = fetch(REGISTRY_URL, { headers: { Accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const apps = Array.isArray(data && data.apps) ? data.apps : [];
          if (apps.length) writeCache(apps);
          return apps;
        })
        .catch(() => []);
    }
    return fetchPromise;
  }

  function filterSiblings(apps, excludeId) {
    return apps
      .filter((a) => a && a.appId && a.appId !== excludeId && a.status === 'live')
      .sort((a, b) => (Number(a.order) || 99) - (Number(b.order) || 99));
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let dockController = null;
  let desiredVisible = true;
  let lastOpenTs = 0;

  function mountDock(apps) {
    if (dockController) return dockController;
    const siblings = filterSiblings(apps, CURRENT_APP_ID);
    if (!siblings.length) return null;
    if (document.getElementById('loong-dock-host')) return dockController;

    const zh = isZh();
    const host = document.createElement('div');
    host.id = 'loong-dock-host';
    host.style.cssText = 'all:initial;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const alignLeft = POSITION === 'bottom-left';

    const itemsHtml = siblings
      .map((app) => {
        const name = escapeHtml(zh ? (app.name && app.name.zh) || (app.name && app.name.en) : (app.name && app.name.en) || (app.name && app.name.zh));
        const tagline = escapeHtml(zh ? (app.tagline && app.tagline.zh) || (app.tagline && app.tagline.en) : (app.tagline && app.tagline.en) || (app.tagline && app.tagline.zh));
        const href = escapeHtml(withUtm(app.url, CURRENT_APP_ID, 'loong_dock'));
        const icon = escapeHtml(app.icon || 'https://loongclan.xyz/img/logo_loongclan.png');
        return `
          <a class="item" href="${href}" data-to-app="${escapeHtml(app.appId || app.id || '')}" target="_blank" rel="noopener">
            <img class="icon" src="${icon}" alt="${name}" width="36" height="36" loading="lazy" />
            <div class="meta">
              <div class="name">${name}</div>
              <div class="tag">${tagline}</div>
            </div>
            <span class="arrow">↗</span>
          </a>`;
      })
      .join('');

    const homeHref = escapeHtml(withUtm('https://loongclan.xyz/' + (zh ? 'zh/' : ''), CURRENT_APP_ID, 'loong_dock'));

    shadow.innerHTML = `
      <style>
        @media print { .wrap { display: none !important; } }
        .wrap {
          position: fixed;
          ${alignLeft ? 'left: 14px;' : 'right: 14px;'}
          bottom: calc(14px + env(safe-area-inset-bottom, 0px));
          z-index: 9999;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
          color: #F4EFE3;
        }
        .wrap.hidden { display: none !important; }
        .wrap.no-fab { pointer-events: none; }
        .wrap.no-fab .panel.open { pointer-events: auto; }
        .wrap.no-fab .fab { display: none; }
        .wrap.no-fab .panel {
          bottom: calc(56px + env(safe-area-inset-bottom, 0px));
        }
        .wrap.placement-top {
          top: 64px;
          bottom: auto;
        }
        .wrap.placement-top .panel {
          top: 0;
          bottom: auto;
        }
        .fab {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          height: 34px;
          padding: 0 12px;
          border-radius: 999px;
          border: 1px solid rgba(201, 168, 106, 0.55);
          background: rgba(20, 23, 34, 0.88);
          backdrop-filter: blur(8px);
          color: #F2D79E;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.02em;
          cursor: pointer;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
          transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;
        }
        .fab:hover { transform: translateY(-1px); border-color: #F2D79E; background: rgba(20, 23, 34, 0.96); }
        .dot { width: 7px; height: 7px; border-radius: 50%; background: #C9A86A; box-shadow: 0 0 6px #C9A86A; }
        .panel {
          position: absolute;
          ${alignLeft ? 'left: 0;' : 'right: 0;'}
          bottom: 44px;
          width: min(310px, calc(100vw - 28px));
          background: rgba(18, 21, 31, 0.97);
          border: 1px solid rgba(201, 168, 106, 0.4);
          border-radius: 14px;
          box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
          padding: 12px;
          display: none;
          backdrop-filter: blur(12px);
        }
        .panel.open { display: block; }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 2px 4px 8px;
          border-bottom: 1px solid rgba(201, 168, 106, 0.2);
          margin-bottom: 8px;
        }
        .title { font-size: 12px; font-weight: 700; color: #F2D79E; letter-spacing: 0.04em; }
        .close {
          background: none; border: none; color: #A69D8D; font-size: 16px;
          cursor: pointer; padding: 0 4px; line-height: 1;
        }
        .close:hover { color: #F4EFE3; }
        .list { display: flex; flex-direction: column; gap: 6px; }
        .item {
          display: flex; align-items: center; gap: 10px;
          padding: 8px; border-radius: 10px; text-decoration: none;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid transparent;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .item:hover { background: rgba(201, 168, 106, 0.12); border-color: rgba(201, 168, 106, 0.35); }
        .icon { width: 36px; height: 36px; border-radius: 8px; object-fit: cover; flex-shrink: 0; }
        .meta { min-width: 0; flex: 1; }
        .name { font-size: 13px; font-weight: 600; color: #F8F4EA; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .tag { font-size: 11px; color: #B4AC9E; margin-top: 2px; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .arrow { color: #C9A86A; font-size: 13px; flex-shrink: 0; }
        .foot {
          margin-top: 8px; padding-top: 8px;
          border-top: 1px solid rgba(201, 168, 106, 0.18);
          text-align: center;
        }
        .foot a { font-size: 11px; color: #C9A86A; text-decoration: none; }
        .foot a:hover { text-decoration: underline; }
      </style>
      <div class="wrap${HIDE_FLOATING ? ' no-fab' : ''}">
        <div class="panel" role="dialog" aria-label="${zh ? '龙族文化应用矩阵' : 'LoongClan Apps'}">
          <div class="head">
            <span class="title">${zh ? '龙族文化应用矩阵' : 'LoongClan Apps'}</span>
            <button class="close" type="button" aria-label="Close">×</button>
          </div>
          <div class="list">${itemsHtml}</div>
          <div class="foot">
            <a href="${homeHref}" data-to-app="portal" target="_blank" rel="noopener">${zh ? '访问龙族官网 loongclan.xyz ↗' : 'Visit loongclan.xyz Portal ↗'}</a>
          </div>
        </div>
        <button class="fab" type="button" aria-expanded="false">
          <span class="dot"></span>
          <span>${zh ? '龙族矩阵' : 'LoongClan'}</span>
        </button>
      </div>
    `;

    const wrap = shadow.querySelector('.wrap');
    const fab = shadow.querySelector('.fab');
    const panel = shadow.querySelector('.panel');
    const closeBtn = shadow.querySelector('.close');

    function setOpen(open, opts) {
      if (open) {
        lastOpenTs = Date.now();
        const placement = opts && opts.placement;
        wrap.classList.toggle('placement-top', placement === 'top');
        wrap.classList.remove('hidden');
      }
      panel.classList.toggle('open', open);
      fab.setAttribute('aria-expanded', String(open));
    }

    function setVisible(visible) {
      desiredVisible = Boolean(visible);
      if (!desiredVisible) {
        setOpen(false);
      }
      wrap.classList.toggle('hidden', !desiredVisible);
    }

    if (!desiredVisible) {
      wrap.classList.add('hidden');
    }

    fab.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(!panel.classList.contains('open'));
    });
    closeBtn.addEventListener('click', () => setOpen(false));
    panel.addEventListener('click', (e) => {
      const link = e.target && e.target.closest ? e.target.closest('a[data-to-app]') : null;
      if (link) sendTrack(CURRENT_APP_ID || 'portal', link.getAttribute('data-to-app'), 'loong_dock');
    });
    document.addEventListener('click', (e) => {
      if (Date.now() - lastOpenTs < 60) return;
      if (!host.contains(e.target)) setOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setOpen(false);
    });

    dockController = {
      open: (opts) => setOpen(true, opts),
      close: () => setOpen(false),
      toggle: (opts) => setOpen(!panel.classList.contains('open'), opts),
      isOpen: () => panel.classList.contains('open'),
      setVisible,
    };
    return dockController;
  }

  async function ensureMounted() {
    if (dockController) return dockController;
    const apps = await loadApps();
    return mountDock(apps);
  }

  async function open(opts) {
    const ctrl = await ensureMounted();
    if (ctrl) ctrl.open(opts);
  }

  function close() {
    if (dockController) dockController.close();
  }

  async function toggle(opts) {
    const ctrl = await ensureMounted();
    if (ctrl) ctrl.toggle(opts);
  }

  function isOpen() {
    return Boolean(dockController && dockController.isOpen());
  }

  function setVisible(visible) {
    desiredVisible = Boolean(visible);
    if (dockController) dockController.setVisible(desiredVisible);
  }

  async function renderInline(container, options) {
    if (!container) return;
    const opts = options || {};
    const apps = await loadApps();
    const excludeId = opts.excludeAppId || CURRENT_APP_ID;
    const limit = Number(opts.limit) || 2;
    const siblings = filterSiblings(apps, excludeId).slice(0, limit);
    if (!siblings.length) return;

    const zh = opts.lang ? String(opts.lang).startsWith('zh') : isZh();
    const prev = container.querySelector('[data-loong-inline]');
    if (prev) prev.remove();
    const outer = document.createElement('div');
    outer.setAttribute('data-loong-inline', '1');
    outer.style.cssText = 'margin-top:14px;padding-top:12px;border-top:1px solid rgba(201,168,106,0.28);text-align:left;';
    const heading = document.createElement('div');
    heading.textContent = zh ? '继续探索龙族文化应用' : 'More from LoongClan';
    heading.style.cssText = 'font-size:11px;font-weight:600;letter-spacing:0.06em;opacity:0.72;margin-bottom:8px;';
    outer.appendChild(heading);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;';

    for (const app of siblings) {
      const a = document.createElement('a');
      a.href = withUtm(app.url, excludeId, 'loong_inline');
      a.addEventListener('click', () => sendTrack(excludeId || 'portal', app.appId || app.id || 'portal', 'loong_inline'));
      a.target = '_blank';
      a.rel = 'noopener';
      a.style.cssText =
        'display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;text-decoration:none;border:1px solid rgba(201,168,106,0.4);background:rgba(20,23,34,0.06);color:inherit;';
      const name = escapeHtml(zh ? (app.name && app.name.zh) || (app.name && app.name.en) : (app.name && app.name.en) || (app.name && app.name.zh));
      const tagline = escapeHtml(zh ? (app.tagline && app.tagline.zh) || (app.tagline && app.tagline.en) : (app.tagline && app.tagline.en) || (app.tagline && app.tagline.zh));
      const icon = escapeHtml(app.icon || 'https://loongclan.xyz/img/logo_loongclan.png');
      a.innerHTML = `<img src="${icon}" alt="${name}" width="32" height="32" style="border-radius:6px;flex-shrink:0;" loading="lazy" /><div style="min-width:0;flex:1;"><div style="font-size:13px;font-weight:600;">${name} ↗</div><div style="font-size:11px;opacity:0.78;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${tagline}</div></div>`;
      wrap.appendChild(a);
    }
    outer.appendChild(wrap);
    container.appendChild(outer);
  }

  window.LoongDock = { loadApps, renderInline, open, close, toggle, isOpen, setVisible };

  const boot = () => loadApps().then(mountDock);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
