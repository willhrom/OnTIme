import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const pkg = JSON.parse(readFileSync(here('../package.json'), 'utf8'));
const version = process.env.APP_VERSION || pkg.version;
const desktop = !!process.env.DESKTOP;
const repo = process.env.REPO || '';

/** VITE_API_URL is the Worker's address, or "same-origin" for the copy the Worker serves itself. */
const api = (process.env.VITE_API_URL || 'http://localhost:8787').replace(/\/+$/, '');
if (process.env.CI && !process.env.VITE_API_URL) throw new Error('Set VITE_API_URL to the address of the deployed backend.');
const apiSources = api === 'same-origin' ? '' : `${api} ${api.replace(/^http/, 'ws')}`;

function finish(): Plugin {
  return {
    name: 'ontime-finish',
    enforce: 'post', // after Vite drops the empty chunks, so the offline list only names real files
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      if (desktop) return []; // the desktop shell sets its own policy
      const connect = ctx.path.includes('app/') ? `'self' ${apiSources}` : 'https://api.github.com';
      return [{
        tag: 'meta', injectTo: 'head-prepend',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data: blob:; connect-src ${connect}; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'` },
      }];
    },
    generateBundle(_o, bundle) {
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !f.includes('landing') && !f.includes('latin-ext')).map((f) => '../' + f);
      const list = ['./', 'manifest.webmanifest', 'icon-192.png', ...files];
      const source = readFileSync(here('src/sw.js'), 'utf8')
        .replace('__FILES__', JSON.stringify(list))
        .replace('__CACHE__', createHash('sha256').update(list.join() + version).digest('hex').slice(0, 12));
      this.emitFile({ type: 'asset', fileName: 'app/sw.js', source });
      this.emitFile({ type: 'asset', fileName: 'config.json', source: JSON.stringify({ api, version }) });
      this.emitFile({ type: 'asset', fileName: '_headers', source: '/*\n  X-Frame-Options: DENY\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  Strict-Transport-Security: max-age=31536000\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n' });
    },
  };
}

export default defineConfig({
  root: here('.'),
  base: './',
  define: { __VERSION__: JSON.stringify(version), __API__: JSON.stringify(api), __REPO__: JSON.stringify(repo) },
  plugins: [finish()], // JSX settings come from tsconfig.json,
  build: {
    outDir: process.env.OUT_DIR ? here('../' + process.env.OUT_DIR) : here('../dist'), emptyOutDir: true, target: 'es2022', modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: { input: { landing: here('index.html'), app: here('app/index.html') } },
  },
});
