/** Everything that differs between the desktop apps, phones and plain browsers. */
import { isTauri } from '@tauri-apps/api/core';
import { api } from './auth.ts';
import { onNotice, say, state } from './store.ts';
import type { Notice } from '../../shared/types.ts';

export const desktop = isTauri();
const ua = navigator.userAgent;
const params = new URLSearchParams(location.search);
const store = (s: Storage, k: string, v?: string) => { try { if (v !== undefined) s.setItem('ontime.' + k, v); return s.getItem('ontime.' + k) || ''; } catch { return ''; } };
/** The Android app opens the site with its own version number. */
export const androidShell = +(params.get('android') || '') || +store(sessionStorage, 'android');
if (androidShell) store(sessionStorage, 'android', String(androidShell));
export const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const installed = desktop || !!androidShell || matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

export function deviceLabel() {
  const os = ios ? (/iPad|Macintosh/.test(ua) ? 'iPad' : 'iPhone') : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device';
  if (desktop || androidShell) return `${os} app`;
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'browser';
  return installed ? `${os} home-screen app` : `${b} on ${os}`;
}

// ---- notifications on this device ----
export type NotifyState = 'on' | 'off' | 'blocked' | 'unsupported' | 'install-first';
const KEY = 'ontime.notify';
const wanted = () => localStorage.getItem(KEY) === '1';
const toB64 = (b: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(b!))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function notifyState(): Promise<NotifyState> {
  if (desktop) {
    const n = await import('@tauri-apps/plugin-notification');
    return wanted() && (await n.isPermissionGranted()) ? 'on' : 'off';
  }
  if (ios && !installed) return 'install-first';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  return wanted() && (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}
async function subscribe(token: string) {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api.pushKey();
  const raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let sub = await reg.pushManager.getSubscription();
  if (sub && toB64(sub.options.applicationServerKey) !== key) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await api.pushOn(token, { endpoint: sub.endpoint, p256dh: toB64(sub.getKey('p256dh')), auth: toB64(sub.getKey('auth')) });
}
export async function notifyOn(): Promise<NotifyState> {
  const token = state().session?.token;
  if (desktop) {
    const n = await import('@tauri-apps/plugin-notification');
    if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== 'granted') return 'blocked';
    localStorage.setItem(KEY, '1');
    return 'on';
  }
  if ((await Notification.requestPermission()) !== 'granted') return notifyState();
  if (!token) return 'off';
  await subscribe(token);
  localStorage.setItem(KEY, '1');
  return 'on';
}
export async function notifyOff(): Promise<NotifyState> {
  localStorage.removeItem(KEY);
  if (!desktop && 'serviceWorker' in navigator) {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription();
    if (sub) { const t = state().session?.token; if (t) await api.pushOff(t, sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  }
  return 'off';
}
/** After signing in, and at every start: browsers replace push addresses now and then, and a sign-out elsewhere removes them. */
export async function keepPush() {
  const t = state().session?.token;
  if (t && !desktop && wanted() && 'serviceWorker' in navigator && 'Notification' in window && Notification.permission === 'granted') await subscribe(t);
}
/** Whether to offer notifications here: once per device, until it is answered. */
export const askNotify = async () => { const n = await notifyState(); return !store(localStorage, 'notify.asked') && (n === 'off' || n === 'install-first') ? n : ''; };
export const notifyAsked = () => { store(localStorage, 'notify.asked', '1'); };
async function showNative(title: string, body: string) {
  const n = await import('@tauri-apps/plugin-notification');
  n.sendNotification({ title, body });
}
export async function testNotify() {
  await api.test(state().session!.token, 'push');
}

// ---- start at login (desktop) ----
export const autostart = {
  get: async () => (await import('@tauri-apps/plugin-autostart')).isEnabled(),
  set: async (on: boolean) => { const a = await import('@tauri-apps/plugin-autostart'); await (on ? a.enable() : a.disable()); },
};

// ---- updates ----
let updating = false;
/** Downloads a signed update in the background and offers a restart. */
export async function checkUpdate(byHand = false) {
  if (!desktop || updating) return;
  updating = true;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = await check();
    if (!u) { if (byHand) say('You have the latest version.'); updating = false; return; }
    if (byHand) say(`Downloading version ${u.version}…`);
    await u.download();
    say(`Version ${u.version} is ready.`, 'Restart to update', async () => {
      try { await u.install(); await (await import('@tauri-apps/plugin-process')).relaunch(); }
      catch (e) { console.error(e); updating = false; say("The update couldn't be installed. Download it from the OnTime website instead."); }
    }, true);
  } catch (e) {
    console.error('update check failed', e);
    if (byHand) say("Couldn't check for updates. Try again later.");
    updating = false;
  }
}

export function startNative(openTask: (id: string) => void) {
  paintBar();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', paintBar);
  onNotice(async (n: Notice) => {
    if (desktop) { if (wanted()) await showNative(n.title, n.body); return; }
    if (document.visibilityState === 'visible') { if (n.taskId) say(`${n.title}: ${n.body[0].toLowerCase()}${n.body.slice(1)}`, 'Open', () => openTask(n.taskId)); else say(`${n.title}. ${n.body}`); }
  });
  if (desktop) {
    checkUpdate();
    setInterval(checkUpdate, 6 * 3600_000);
    return;
  }
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const hadOne = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const look = () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); };
    setInterval(look, 3600_000);
    document.addEventListener('visibilitychange', look);
  }).catch((e) => console.warn('offline support unavailable', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadOne) say('OnTime was updated.', 'Reload', () => location.reload(), true); });
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.openTask) openTask(e.data.openTask); });
}

/** Matches the phone's status bar to the app, also when the theme is set by hand. */
export function paintBar() {
  const color = getComputedStyle(document.querySelector('main') ?? document.body).backgroundColor;
  document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]').forEach((m) => { m.content = color; });
}
