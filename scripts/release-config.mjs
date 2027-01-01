// Writes the settings that make a desktop build yours: version, backend address and update channel.
import { readFileSync, writeFileSync } from 'node:fs';
const { APP_VERSION, REPO, VITE_API_URL, TAURI_PUBKEY, APPLE_CERTIFICATE } = process.env;
if (!/^\d+\.\d+\.\d+$/.test(APP_VERSION || '')) throw new Error(`Version must look like 1.2.3, got "${APP_VERSION}"`);
if (!TAURI_PUBKEY) throw new Error('Variable TAURI_PUBKEY is missing. Run "npm run setup" to create the update key.');
const api = new URL(VITE_API_URL).origin;
const base = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
const config = {
  version: APP_VERSION,
  app: { security: { csp: base.app.security.csp.replace(/http:\/\/localhost:8787 ws:\/\/localhost:8787/, `${api} ${api.replace(/^http/, 'ws')}`) } },
  bundle: { createUpdaterArtifacts: true, ...(APPLE_CERTIFICATE ? { macOS: { signingIdentity: null } } : {}) },
  plugins: { updater: { pubkey: TAURI_PUBKEY, endpoints: [`https://github.com/${REPO}/releases/latest/download/latest.json`], windows: { installMode: 'passive' } } },
};
writeFileSync('src-tauri/release.conf.json', JSON.stringify(config, null, 2));
