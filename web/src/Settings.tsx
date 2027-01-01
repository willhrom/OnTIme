import { useEffect, useState } from 'preact/hooks';
import type { SessionInfo } from '../../shared/types.ts';
import { API, api, deriveKey } from './auth.ts';
import { Panel } from './Editor.tsx';
import { Icon } from './Icon.tsx';
import { autostart, checkUpdate, desktop, ios, notifyOff, notifyOn, notifyState, testNotify } from './native.ts';
import type { NotifyState } from './native.ts';
import { remindWords } from './plan.ts';
import { demo, editSettings, forget, say, useStore } from './store.ts';

const Switch = ({ label, hint, on, set, disabled }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) => (
  <label class="row"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" class="switch" checked={on} disabled={disabled} onChange={(e) => set(e.currentTarget.checked)} /></label>
);

export function SettingsPanel({ close }: { close: () => void }) {
  const s = useStore(), c = s.settings, token = s.session?.token ?? '';
  const [notify, setNotify] = useState<NotifyState>('off'), [auto, setAuto] = useState(false), [feed, setFeed] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [ask, setAsk] = useState<'' | 'password' | 'delete'>(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem('ontime.theme') || '');
  const save = (p: Parameters<typeof editSettings>[0]) => editSettings(p);
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zones: string[] = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [zone];

  useEffect(() => {
    if (demo) return;
    notifyState().then(setNotify).catch(() => setNotify('unsupported'));
    if (desktop) autostart.get().then(setAuto).catch(() => {});
    api.feed(token).then((r) => setFeed(r.key)).catch(() => {});
    api.account(token).then((r) => setSessions(r.sessions)).catch(() => {});
  }, []);
  const attempt = async (f: () => Promise<unknown>, ok?: string) => { try { await f(); if (ok) say(ok); } catch (e) { say(e instanceof Error ? e.message : String(e)); } };
  const toggleNotify = (on: boolean) => attempt(async () => setNotify(await (on ? notifyOn() : notifyOff())));

  const confirm = async (e: Event) => {
    e.preventDefault(); setError(''); setBusy(true);
    try {
      const email = s.session!.email, key = await deriveKey(email, pw);
      if (ask === 'delete') { await api.deleteAccount(token, key); forget(); return; }
      if (pw2.length < 10) { setError('Use at least 10 characters for your new password.'); return; }
      setSessions((await api.password(token, key, await deriveKey(email, pw2))).sessions);
      say('Password changed. Your other devices were signed out.'); setAsk(''); setPw(''); setPw2('');
    } catch (x) { setError(x instanceof Error ? x.message : String(x)); } finally { setBusy(false); }
  };
  const signOut = async () => {
    if (s.waiting && !window.navigator.onLine) { say("You're offline with unsynced changes. Reconnect before signing out."); return; }
    await notifyOff().catch(() => {});
    await api.logout(token).catch(() => {});
    forget();
  };
  const exportAll = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exported: new Date().toISOString(), settings: c, tasks: s.tasks, habits: s.habits, notes: s.notes }, null, 2)], { type: 'application/json' }));
    a.download = `ontime-${s.today}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <Panel close={close} label="Settings">
      <div class="settings">
        <header><h2>Settings</h2><button class="icon" aria-label="Close settings" onClick={close}><Icon n="x" /></button></header>
        <p class="hint">{demo ? 'Sample planner' : s.session?.email}. {s.status === 'live' ? (s.waiting ? 'Syncing…' : 'Everything is synced.') : s.waiting ? `Offline, ${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting to sync.` : 'Reconnecting…'}</p>

        <h3>Reminders</h3>
        <Switch label={desktop ? 'Notifications on this computer' : 'Notifications on this device'} on={notify === 'on'} set={toggleNotify} disabled={demo || ['blocked', 'unsupported', 'install-first'].includes(notify)}
          hint={{ on: desktop ? 'Works while OnTime is running, including in the menu bar or tray.' : 'Works even when OnTime is closed.', off: undefined, blocked: 'Blocked. Allow notifications for OnTime in your device or browser settings.', unsupported: "This browser can't show notifications.", 'install-first': 'First add OnTime to your Home Screen: tap Share, then Add to Home Screen, and open it from there.' }[notify]} />
        {notify === 'on' && <div class="picks"><button onClick={() => attempt(testNotify)}>Send a test notification</button></div>}
        <Switch label="Email reminders" hint={demo ? undefined : `Sent to ${s.session?.email}`} on={c.emailReminders} set={(v) => save({ emailReminders: v })} />
        {c.emailReminders && !demo && <div class="picks"><button onClick={() => attempt(() => api.test(token, 'email'), 'Test email sent.')}>Send a test email</button></div>}
        <Switch label="Notifications for my account" hint="Turn off to pause them on every device." on={c.pushReminders} set={(v) => save({ pushReminders: v })} />
        <Switch label="Daily summary email" hint="What's planned, due and overdue." on={c.digest} set={(v) => save({ digest: v })} />
        {c.digest && <label class="row">Send it at<input type="time" required value={c.digestTime} onChange={(e) => e.currentTarget.value && save({ digestTime: e.currentTarget.value })} /></label>}
        <label class="row"><span>Tasks without a time<small>When "that morning" reminders are sent</small></span><input type="time" required value={c.morning} onChange={(e) => e.currentTarget.value && save({ morning: e.currentTarget.value })} /></label>
        <fieldset><legend>Remind me by default</legend><div class="picks">{[0, 60, 1440].map((m) => <button key={m} aria-pressed={c.defaultRemind.includes(m)} onClick={() => save({ defaultRemind: c.defaultRemind.includes(m) ? c.defaultRemind.filter((x) => x !== m) : [...c.defaultRemind, m] })}>{m === 0 ? 'When it’s due' : remindWords(m, true)}</button>)}</div></fieldset>

        <h3>Calendar</h3>
        <label class="row">Week starts on<select value={c.weekStart} onChange={(e) => save({ weekStart: +e.currentTarget.value as 0 | 1 })}><option value={1}>Monday</option><option value={0}>Sunday</option></select></label>
        <label class="row">Time zone<select value={c.tz} onChange={(e) => save({ tz: e.currentTarget.value })}>{[...new Set([c.tz, zone, ...zones])].map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select></label>
        {c.tz !== zone && <div class="picks"><button onClick={() => save({ tz: zone })}>Use this device's zone, {zone.replace(/_/g, ' ')}</button></div>}
        <label class="row">Appearance<select value={theme} onChange={(e) => { const v = e.currentTarget.value; setTheme(v); if (v) { localStorage.setItem('ontime.theme', v); document.documentElement.dataset.theme = v; } else { localStorage.removeItem('ontime.theme'); delete document.documentElement.dataset.theme; } }}><option value="">Match device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
        <fieldset class="lists"><legend>Lists</legend>{c.lists.slice(0, 5).map((l, i) => <label key={i} class={`l${i}`}><input value={l} maxLength={40} aria-label={`List ${i + 1}`} onChange={(e) => save({ lists: c.lists.map((x, j) => (j === i ? e.currentTarget.value.trim() : x)) })} /></label>)}</fieldset>

        {!demo && <>
          <Switch label="Calendar link" hint="Shows your open tasks in Google, Apple or Outlook calendar." on={!!feed} set={(v) => attempt(async () => setFeed((await api.setFeed(token, v)).key))} />
          {feed && <><div class="feed"><input readOnly aria-label="Calendar link address" value={`${API}/calendar/${feed}.ics`} onFocus={(e) => e.currentTarget.select()} /><span class="picks"><button onClick={() => attempt(() => navigator.clipboard.writeText(`${API}/calendar/${feed}.ics`), 'Calendar link copied.')}>Copy</button></span></div>
            <p class="hint">In your calendar app, add a calendar by URL and paste this. Anyone with the link can see your open tasks, so keep it private. Turning it off and on makes a new link. Calendar apps check for changes on their own schedule, which can take hours.</p></>}
          <h3>Signed-in devices</h3>
          <ul class="devices">{sessions.map((d) => <li key={d.id}><span>{d.label}<small>{d.current ? 'This device' : `Last used ${new Date(d.seen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}{d.push ? ', gets notifications' : ''}</small></span>
            {!d.current && <button class="quiet" onClick={() => attempt(async () => setSessions((await api.endSession(token, d.id)).sessions), `Signed out ${d.label}.`)}>Sign out</button>}</li>)}</ul>
          <Switch label="Email a code for new devices" hint="Keeps others out even if they learn your password." on={c.twoStep} set={(v) => save({ twoStep: v })} />

          <h3>Account</h3>
          <div class="picks"><button onClick={() => { setAsk('password'); setError(''); }}>Change password</button><button onClick={exportAll}>Download my data</button><button onClick={signOut}>Sign out</button><button class="danger" onClick={() => { setAsk('delete'); setError(''); }}>Delete account</button></div>
          {ask && <form class="confirm" onSubmit={confirm}>
            {ask === 'delete' && <p>This permanently deletes your account and every task on all devices.</p>}
            <input type="email" autocomplete="username" value={s.session?.email} readOnly hidden />
            <label class="stack">Current password<input type="password" required autocomplete="current-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} /></label>
            {ask === 'password' && <label class="stack">New password, 10 characters or more<input type="password" required autocomplete="new-password" value={pw2} onInput={(e) => setPw2(e.currentTarget.value)} /></label>}
            {error && <p class="error" role="alert">{error}</p>}
            <div class="picks"><button type="button" onClick={() => setAsk('')}>Cancel</button><button class={ask === 'delete' ? 'danger' : 'go'} disabled={busy}>{ask === 'delete' ? 'Delete account' : 'Change password'}</button></div>
          </form>}
        </>}

        <h3>This app</h3>
        {desktop && <Switch label="Open at login" hint="Keeps reminders coming without opening OnTime yourself." on={auto} set={(v) => attempt(async () => { await autostart.set(v); setAuto(v); })} />}
        <p class="row"><span>Version {__VERSION__}{!desktop && <small>{ios ? 'Updates itself when you open it.' : 'Updates itself.'}</small>}</span>{desktop && <button class="quiet" onClick={() => checkUpdate(true)}>Check for updates</button>}</p>
      </div>
    </Panel>
  );
}
