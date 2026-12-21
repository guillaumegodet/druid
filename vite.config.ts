import path from 'path';
import { createRequire } from 'module';
import { defaultClientConditions, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { lingui } from '@lingui/vite-plugin';
import tailwindcss from '@tailwindcss/vite';

// Version, commit and date of the build (scripts/build-info.cjs, written by `npm run build`; computed
// on the fly by the development server), compiled into the bundle for lib/buildInfo.ts.
const { readBuildInfo } = createRequire(import.meta.url)('./scripts/build-info.cjs');

export default defineConfig(() => {
    return {
      define: {
        __DRUID_BUILD__: JSON.stringify(readBuildInfo(__dirname)),
      },
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
        // Lingui macros (`Trans`, `useLingui`) compiled by Babel; `.po` catalogs
        // imported directly (lib/i18n.ts) thanks to the Vite plugin.
        react({ babel: { plugins: ['@lingui/babel-plugin-lingui-macro'] } }),
        lingui(),
        // Tailwind 4 (sources and theme declared in index.css).
        tailwindcss(),
        {
          // Development routes of the Vite server (the Grist proxy that stood here went with the Grist storage).
          name: 'druid-dev-routes',
          configureServer(server) {
            server.middlewares.use(async (req, res, next) => {
              if (req.url === '/api/sync-ldap-trigger') {
                try {
                  const { execSync } = await import('child_process');
                  const { copyFileSync, unlinkSync, existsSync } = await import('fs');
                  execSync('node scripts/sync_ldap.cjs');
                  if (existsSync('ldap_status_cache.json')) {
                    copyFileSync('ldap_status_cache.json', 'public/ldap_status_cache.json');
                    unlinkSync('ldap_status_cache.json');
                  }
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'application/json');
                  res.end(JSON.stringify({ success: true }));
                } catch (err) {
                  res.statusCode = 500;
                  res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
                }
                return;
              }
              next();
            });
          }
        }
      ],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        },
        // onnxruntime-web (Whisper of the voice input, lib/voice/whisper.worker.ts) without its 27 MB WebAssembly file
        // in the bundle: the worker loads it from /voice-models/ (scripts/voice/fetch_voice_models.cjs), and Cloudflare
        // Pages refuses files over 25 MiB.
        conditions: ['onnxruntime-web-use-extern-wasm', ...defaultClientConditions],
      }
    };
});
