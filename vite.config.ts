import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const rawBase = process.env.VITE_BASE ?? '/kiroku-app/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

function connectSrc(): string {
  const hosts = ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co'];
  const raw = process.env.VITE_SUPABASE_URL;
  if (raw) {
    try {
      const url = new URL(raw);
      hosts.push(url.origin);
      hosts.push(`${url.protocol === 'https:' ? 'wss' : 'ws'}://${url.host}`);
    } catch {
      /* an invalid build-time URL is ignored; the app can still use the settings screen */
    }
  }
  return [...new Set(hosts)].join(' ');
}

const csp = [
  "default-src 'self' blob: data:",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "manifest-src 'self'",
  `connect-src ${connectSrc()}`,
  "worker-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export default defineConfig({
  base,
  preview: {
    allowedHosts: ['.trycloudflare.com'],
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: [
        'favicon-dark1.svg',
        'icons/icon-192-dark1.png',
        'icons/icon-512-dark1.png',
        'icons/apple-touch-icon-dark1.png',
      ],
      manifest: {
        name: 'ひぴノート',
        short_name: 'ひぴ',
        description: '日々のことをさっと残すノート',
        lang: 'ja',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#1A1815',
        theme_color: '#1A1815',
        icons: [
          { src: 'icons/icon-192-dark1.png?v=dark1', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512-dark1.png?v=dark1', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512-dark1.png?v=dark1', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,ico,woff2}'],
        navigateFallback: 'index.html',
        clientsClaim: true,
        skipWaiting: true,
      },
      devOptions: { enabled: false },
    }),
    {
      name: 'hibi-csp',
      apply: 'build',
      transformIndexHtml(html) {
        return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`);
      },
    },
  ],
});
