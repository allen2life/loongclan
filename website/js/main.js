// LoongClan Portal Scripts

document.addEventListener('DOMContentLoaded', () => {
  // Mobile Menu Toggle
  const toggleBtn = document.getElementById('menu-toggle');
  const navMenu = document.getElementById('header-nav');

  if (toggleBtn && navMenu) {
    toggleBtn.addEventListener('click', () => {
      const expanded = toggleBtn.getAttribute('aria-expanded') === 'true';
      toggleBtn.setAttribute('aria-expanded', String(!expanded));
      navMenu.classList.toggle('nav-open');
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
  syncRegistry();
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
