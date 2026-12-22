// LoongClan Portal Scripts

document.addEventListener('DOMContentLoaded', () => {
  // Mobile Menu Toggle
  const toggleBtn = document.getElementById('menu-toggle');
  const navMenu = document.getElementById('header-nav');

  if (toggleBtn && navMenu) {
    const closeNav = () => {
      toggleBtn.setAttribute('aria-expanded', 'false');
      navMenu.classList.remove('nav-open');
    };

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const expanded = toggleBtn.getAttribute('aria-expanded') === 'true';
      toggleBtn.setAttribute('aria-expanded', String(!expanded));
      navMenu.classList.toggle('nav-open');
    });

    navMenu.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('a')) {
        closeNav();
      }
    });

    document.addEventListener('click', (e) => {
      if (navMenu.classList.contains('nav-open') && !navMenu.contains(e.target) && !toggleBtn.contains(e.target)) {
        closeNav();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && navMenu.classList.contains('nav-open')) {
        closeNav();
      }
    });
  }

  // Scroll Reveal Animations
  const observerOptions = {
    root: null,
    rootMargin: '0px',
    threshold: 0.15
  };

  const observer = new IntersectionObserver((entries, obs) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        obs.unobserve(entry.target);
      }
    });
  }, observerOptions);

  document.querySelectorAll('.scroll-reveal').forEach(el => {
    observer.observe(el);
  });

  // Dynamic sync from /registry.json (status pills, URLs, and future apps)
  syncRegistry().finally(wirePortalGuidesAndTracking);
});

async function syncRegistry() {
  const grid = document.querySelector('.products-grid');
  if (!grid) return;

  const isZh = (document.documentElement.lang || '').toLowerCase().startsWith('zh');
  const statusLabels = {
    live: isZh ? '● 已上线' : '● Live',
    beta: isZh ? '● 内测中' : '● Beta',
    coming_soon: isZh ? '○ 敬请期待' : '○ Coming Soon',
    maintenance: isZh ? '○ 维护中' : '○ Maintenance'
  };

  try {
    const res = await fetch('/registry.json', { headers: { Accept: 'application/json' } });
    if (!res.ok) return;
    const registry = await res.json();
    if (!registry || !Array.isArray(registry.apps)) return;

    const appMap = new Map();
    for (const app of registry.apps) {
      if (app && app.appId) appMap.set(app.appId, app);
    }

    const renderedIds = new Set();
    grid.querySelectorAll('.product-card[data-app-id]').forEach((card) => {
      const appId = card.getAttribute('data-app-id');
      if (!appId) return;
      renderedIds.add(appId);

      const app = appMap.get(appId);
      if (!app) return;

      const badge = card.querySelector('.product-badge');
      const statusText = statusLabels[app.status] || statusLabels.live;
      if (badge && !badge.querySelector('.registry-status')) {
        const pill = document.createElement('span');
        pill.className = 'registry-status';
        pill.style.marginLeft = '6px';
        pill.style.opacity = '0.85';
        pill.textContent = statusText;
        badge.appendChild(pill);
      }

      const btn = card.querySelector('.btn-play');
      if (btn && app.url && card.getAttribute('data-preserve-url') !== 'true') {
        btn.setAttribute('href', app.url);
      }
      if (btn && (app.status === 'coming_soon' || app.status === 'maintenance')) {
        btn.setAttribute('aria-disabled', 'true');
        btn.style.opacity = '0.6';
        btn.style.pointerEvents = 'none';
      }
    });

    // Auto-append any future app added to registry.json that isn't statically in HTML yet
    for (const app of registry.apps) {
      if (!app?.appId || renderedIds.has(app.appId)) continue;
      const card = document.createElement('div');
      card.className = 'product-card';
      card.setAttribute('data-app-id', app.appId);
      const title = isZh ? (app.name?.zh || app.name?.en || app.appId) : (app.name?.en || app.name?.zh || app.appId);
      const tagline = isZh ? (app.tagline?.zh || app.tagline?.en || '') : (app.tagline?.en || app.tagline?.zh || '');
      const statusText = statusLabels[app.status] || statusLabels.live;
      card.innerHTML = `
        <div>
          <div class="product-header">
            <img src="${app.icon || '/img/logo_loongclan.png'}" alt="${title}" class="product-logo" width="52" height="52" loading="lazy">
            <div class="product-badge">${statusText}</div>
          </div>
          <h3 class="product-name">${title}</h3>
          <p class="product-desc">${tagline}</p>
        </div>
        <a href="${app.url}" target="_blank" rel="noopener" class="btn-play">${isZh ? '立即体验' : 'Explore'} ↗</a>
      `;
      grid.appendChild(card);
    }
  } catch {
    // Graceful degradation: static HTML cards remain fully functional offline
  }
}

function wirePortalGuidesAndTracking() {
  const isZh = document.documentElement.lang?.toLowerCase().startsWith('zh');
  const cards = document.querySelectorAll('.product-card[data-app-id]');
  cards.forEach((card) => {
    const appId = card.getAttribute('data-app-id');
    if (!appId) return;
    const btn = card.querySelector('a.btn-play');
    if (btn && !btn.dataset.trackBound) {
      btn.dataset.trackBound = '1';
      btn.addEventListener('click', () => {
        try {
          const payload = JSON.stringify({ from_app: 'portal', to_app: appId, placement: 'portal_card' });
          if (navigator.sendBeacon) {
            navigator.sendBeacon('https://api.loongclan.xyz/api/v1/track', new Blob([payload], { type: 'text/plain;charset=UTF-8' }));
          }
        } catch {}
      });
    }
    if (!card.querySelector('.card-guide-link')) {
      const guide = document.createElement('a');
      guide.className = 'card-guide-link';
      guide.href = (isZh ? '/zh/apps/' : '/apps/') + appId + '/';
      guide.textContent = isZh ? '玩法与常见问题 →' : 'Guide & FAQ →';
      guide.style.cssText = 'display:block;text-align:center;margin-top:10px;font-size:0.82rem;color:#b8a57a;text-decoration:none;opacity:0.88;';
      card.appendChild(guide);
    }
  });
}
