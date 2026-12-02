import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Content-Security-Policy for the built app (docs/ARCHITECTURE.md §7, .claude/rules/web.md).
 * Everything is same-origin: no CDN, no fonts from elsewhere, no analytics, no inline script or style.
 * Injected at build time only, because the dev server needs inline scripts for hot reload.
 * `frame-ancestors` cannot be set from a meta tag; the static host should send it as a header.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'tonnage:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
        ),
    },
  };
}

/**
 * Static-host headers (Cloudflare Pages / Netlify `_headers` format), emitted next to index.html so the policy
 * has one source (CSP above). The header adds what a meta tag cannot: `frame-ancestors`. The service worker and
 * HTML revalidate on every load so a deploy is seen at once (the update banner then offers it); hashed assets
 * are immutable.
 */
export const HEADERS = `/*
  Content-Security-Policy: ${CSP}; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/sw.js
  Cache-Control: no-cache

/index.html
  Cache-Control: no-cache

/manifest.webmanifest
  Cache-Control: no-cache
`;

function staticHostHeaders(): Plugin {
  return {
    name: 'tonnage:headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS });
    },
  };
}

/** apps/web/package.json version, printed in report headers and footers (ARCHITECTURE §8). */
export const APP_VERSION = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
).version;

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [
    react(),
    contentSecurityPolicy(),
    staticHostHeaders(),
    VitePWA({
      // Updates never force a reload mid-edit: the app shows a banner and the user chooses (PRD §21).
      registerType: 'prompt',
      // Registration happens from our own bundle (src/app/UpdateBanner.tsx), so no inline script is injected.
      injectRegister: false,
      includeAssets: ['favicon.svg', 'theme-init.js', 'apple-touch-icon.png'],
      manifest: {
        name: 'Tonnage',
        short_name: 'Tonnage',
        description:
          'Fabrication weight, BOM, MTO and cost estimates for static equipment. Private and offline, in your browser.',
        lang: 'en',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f2f3ef',
        theme_color: '#fbfbf8',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Precache the whole app so it works with no network after the first load (PRD §21).
        // ttf: the subset report fonts, so PDFs can be generated offline (ADR-0004).
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,ttf,webmanifest,json}'],
        // lab.html is the component lab for e2e and screenshots; it is not part of the offline app.
        globIgnores: ['lab.html', 'assets/lab-*'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    // jsPDF's optional dependencies serve html() / addSvgAsImage only; reports never call them (ADR-0004).
    alias: Object.fromEntries(
      ['html2canvas', 'dompurify', 'canvg'].map((m) => [
        m,
        fileURLToPath(new URL('./src/reports/optional-stub.ts', import.meta.url)),
      ]),
    ),
  },
  build: {
    target: 'es2022',
    // The report generator chunk (jsPDF + workbooks, ≈ 180 kB gz) is loaded on demand only (ADR-0004).
    chunkSizeWarningLimit: 650,
    sourcemap: true,
    rollupOptions: {
      // lab.html: shared components in isolation for e2e and screenshots (ADR-0030).
      input: { main: 'index.html', lab: 'lab.html' },
      output: {
        // Vendored datasets and built-in parts are lazy chunks named `chunk-ds-*`: loaded after the shell
        // paints, precached for offline use, off the critical path (scripts/size-budget.mjs checks both, ADR-0109).
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes('/datasets/')
            ? 'assets/chunk-ds-[name]-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
});
