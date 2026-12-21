import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initKeycloak } from './lib/auth';
import { I18nProvider } from '@lingui/react';
import { i18n } from '@lingui/core';
import { activateLocale, detectLocale } from './lib/i18n';
import { ConfirmHost } from './components/ConfirmHost';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);

// The language catalog is loaded before any render: components can then
// call `useLingui()` / `<Trans>` without a loading state.
const i18nReady = activateLocale(detectLocale());

/**
 * `activateLocale` does a dynamic import() of the language chunk: without a safety net, a tab
 * left open after a redeploy (chunk from a previous build, 404) made i18nReady reject and
 * root.render() never ran anywhere — permanent blank page, with no ErrorBoundary to
 * recover from it (review lot 7a). A single automatic reload fetches the new shell (new chunk
 * hashes); if it still rejects (lasting outage, not a stale chunk), we render anyway
 * rather than staying stuck.
 */
function withI18nFallback(render: () => void): void {
  i18nReady.then(render).catch((e) => {
    console.error('Catalogue de langue indisponible', e);
    const key = 'druid_i18n_reload_once';
    let alreadyReloaded = true;
    try { alreadyReloaded = sessionStorage.getItem(key) === '1'; sessionStorage.setItem(key, '1'); } catch { /* noop */ }
    if (!alreadyReloaded) window.location.reload();
    else render();
  });
}

/** A page outside the application layout and its login (lazy chunk), rendered once the language is ready. */
function renderStandalone(Page: React.LazyExoticComponent<React.FC>): void {
  withI18nFallback(() =>
    root.render(
      <React.StrictMode>
        <I18nProvider i18n={i18n}>
          <React.Suspense fallback={null}>
            <Page />
          </React.Suspense>
        </I18nProvider>
      </React.StrictMode>
    )
  );
}

const path = window.location.pathname;
if (path.startsWith('/embed')) {
  // Public chart embed page: no authentication (public route and data on
  // the server.cjs side), no application layout.
  renderStandalone(React.lazy(() =>
    import('./components/dashboard/EmbedPage').then((m) => ({ default: m.EmbedPage }))
  ));
} else if (path === '/design' || path === '/design/') {
  // Design system page (colors, type, components/ui/): no data, so no Keycloak round trip of its own;
  // on the Node server it stays behind the session guard like every other page.
  renderStandalone(React.lazy(() =>
    import('./components/design/DesignPage').then((m) => ({ default: m.DesignPage }))
  ));
} else {
  initKeycloak(() => {
    withI18nFallback(() =>
      root.render(
        <React.StrictMode>
          <I18nProvider i18n={i18n}>
            <App />
            <ConfirmHost />
          </I18nProvider>
        </React.StrictMode>
      )
    );
  });
}