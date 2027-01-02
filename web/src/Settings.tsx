import { useEffect, useState } from 'preact/hooks';
import type { SessionInfo } from '../../shared/types.ts';
import { API, api, deriveKey } from './auth.ts';
import { Panel } from './Editor.tsx';
import { paintBar } from './native.ts';
import { FILES_TOTAL } from '../../shared/types.ts';
import { fileSize } from './Files.tsx';
import { Pick, TimePick } from './Fields.tsx';
import { Icon } from './Icon.tsx';
import { autostart, checkUpdate, desktop, ios, notifyOff, notifyOn, notifyState, testNotify } from './native.ts';
import type { NotifyState } from './native.ts';
import { REMIND, remindWords } from './plan.ts';
import { demo, editSettings, forget, say, useStore } from './store.ts';

const Switch = ({ label, hint, on, set, disabled }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) => (
  <label class="row"><span>{label}{hint && <small>{hint}</small>}</span><input type="checkbox" class="switch" checked={on} disabled={disabled} onChange={(e) => set(e.currentTarget.checked)} /></label>
);

type Tab = 'General' | 'Reminders' | 'Security' | 'Account';
const TABS: Tab[] = demo ? ['General', 'Reminders'] : ['General', 'Reminders', 'Security', 'Account'];

export function SettingsPanel({ close }: { close: () => void }) {
  const s = useStore(), c = s.settings, token = s.session?.token ?? '';
  const [notify, setNotify] = useState<NotifyState>('off'), [auto, setAuto] = useState(false), [feed, setFeed] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [ask, setAsk] = useState<'' | 'password' | 'delete'>(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(localStorage.getItem('ontime.theme') || '');
  const [tab, setTab] = useState<Tab>('General');
  const show = (t: Tab) => { setTab(t); setAsk(''); setPw(''); setPw2(''); setError(''); };
  const look = (v: string) => { setTheme(v); if (v) { localStorage.setItem('ontime.theme', v); document.documentElement.dataset.theme = v; } else { localStorage.removeItem('ontime.theme'); delete document.documentElement.dataset.theme; } paintBar(); };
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
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exported: new Date().toISOString(), settings: c, tasks: s.tasks, habits: s.habits, notes: s.notes, maps: s.maps, projects: s.projects, files: s.files }, null, 2)], { type: 'application/json' }));
    a.download = `ontime-${s.today}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const confirmForm = ask && (<form class="confirm" onSubmit={confirm}>
            {ask === 'delete' && <p>This permanently deletes your account and every task on all devices.</p>}
            <input type="email" autocomplete="username" value={s.session?.email} readOnly hidden />
            <label class="stack">Current password<input type="password" required autocomplete="current-password" value={pw} onInput={(e) => setPw(e.currentTarget.value)} /></label>
            {ask === 'password' && <label class="stack">New password, 10 characters or more<input type="password" required autocomplete="new-password" value={pw2} onInput={(e) => setPw2(e.currentTarget.value)} /></label>}
            {error && <p class="error" role="alert">{error}</p>}
            <div class="picks"><button type="button" onClick={() => setAsk('')}>Cancel</button><button class={ask === 'delete' ? 'danger' : 'go'} disabled={busy}>{ask === 'delete' ? 'Delete account' : 'Change password'}</button></div>
          </form>);
  const nameZone = (z: string) => z.replace(/_/g, ' ');

  return (
    <Panel close={close} label="Settings" kind="roomy">
      <div class="settings">
        <header><h2>Settings</h2><button class="icon" aria-label="Close settings" onClick={close}><Icon n="x" /></button></header>
        <div class="set-tabs" role="tablist" aria-label="Settings sections" onKeyDown={(e) => { const by = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 0; if (!by) return; e.preventDefault(); const i = (TABS.indexOf(tab) + by + TABS.length) % TABS.length; show(TABS[i]); (e.currentTarget.children[i] as HTMLElement).focus(); }}>
          {TABS.map((t) => <button key={t} role="tab" id={`tab-${t}`} aria-selected={t === tab} aria-controls="set-body" tabIndex={t === tab ? 0 : -1} onClick={() => show(t)}>{t}</button>)}</div>
        <div class="set-body" key={tab} id="set-body" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'General' && <>
          <section><div class="row"><span>Appearance</span><Pick label="Appearance" value={theme} set={look} options={[{ value: '', label: 'Match device' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></div>
            <div class="row"><span>Week starts on</span><Pick label="Week starts on" value={c.weekStart} set={(v) => save({ weekStart: v as 0 | 1 })} options={[{ value: 1, label: 'Monday' }, { value: 0, label: 'Sunday' }]} /></div>
            <div class="row"><span>Time zone{c.tz !== zone && <small>This device is in {nameZone(zone)}. <button class="link" onClick={() => save({ tz: zone })}>Use it</button></small>}</span><Pick label="Time zone" value={c.tz} set={(tz) => save({ tz })} options={[...new Set([c.tz, zone, ...zones])].map((z) => ({ value: z, label: nameZone(z) }))} /></div>
            {desktop && <Switch label="Open at login" hint="Keeps reminders coming without opening OnTime yourself." on={auto} set={(v) => attempt(async () => { await autostart.set(v); setAuto(v); })} />}</section>
          <section class="lists"><h3>Lists</h3>{c.lists.slice(0, 5).map((l, i) => <label key={i} class={`l${i}`}><input value={l} maxLength={40} aria-label={`List ${i + 1}`} onChange={(e) => save({ lists: c.lists.map((x, j) => (j === i ? e.currentTarget.value.trim() : x)) })} /></label>)}</section>
          <section><div class="row"><span>Version {__VERSION__}{!desktop && <small>{ios ? 'Updates itself when you open it.' : 'Updates itself.'}</small>}</span>{desktop && <button class="quiet" onClick={() => checkUpdate(true)}>Check for updates</button>}</div></section>
        </>}

        {tab === 'Reminders' && <>
          <section><h3>Notifications</h3>
            <Switch label="Push reminders" hint="Turn off to pause them on every device." on={c.pushReminders} set={(v) => save({ pushReminders: v })} />
            <Switch label={desktop ? 'On this computer' : 'On this device'} on={notify === 'on'} set={toggleNotify} disabled={demo || !c.pushReminders || ['blocked', 'unsupported', 'install-first'].includes(notify)}
              hint={{ on: desktop ? 'Works while OnTime is running, including in the menu bar or tray.' : 'Works even when OnTime is closed.', off: 'Each device has its own switch.', blocked: 'Blocked. Allow notifications for OnTime in your device or browser settings.', unsupported: "This browser can't show notifications.", 'install-first': 'First add OnTime to your Home Screen: tap Share, then Add to Home Screen, and open it from there.' }[notify]} />
            {c.pushReminders && !demo && <button class="link" onClick={() => attempt(testNotify, 'Test sent to every device with notifications on.')}>Send a test to all my devices</button>}</section>
          <section><h3>Email</h3>
            <Switch label="Email reminders" hint={demo ? undefined : `Sent to ${s.session?.email}`} on={c.emailReminders} set={(v) => save({ emailReminders: v })} />
            <Switch label="Daily summary" hint="What's planned, due and overdue." on={c.digest} set={(v) => save({ digest: v })} />
            {c.digest && <div class="row"><span>Send the summary at</span><TimePick label="Send the summary at" value={c.digestTime} set={(v) => save({ digestTime: v })} /></div>}
            {c.emailReminders && !demo && <button class="link" onClick={() => attempt(() => api.test(token, 'email'), 'Test email sent.')}>Send a test email</button>}</section>
          <section><h3>Timing</h3>
            <div class="row"><span>New tasks remind me</span><Pick many label="New tasks remind me" value={c.defaultRemind} show={!c.defaultRemind.length ? 'Never' : [...c.defaultRemind].sort((a, b) => a - b).map((m) => remindWords(m, true)).join(', ').replace(/^(.{24}).+/, `${c.defaultRemind.length} times`)} options={REMIND.timed.map((m) => ({ value: m, label: remindWords(m, true) }))}
              set={(m) => save({ defaultRemind: c.defaultRemind.includes(m) ? c.defaultRemind.filter((x) => x !== m) : [...c.defaultRemind, m] })} /></div>
            <div class="row"><span>Tasks without a time<small>When to send their reminders</small></span><TimePick label="Reminder time for tasks without a time" value={c.morning} set={(v) => save({ morning: v })} /></div></section>
        </>}

        {tab === 'Security' && <>
          <section><Switch label="Email a code for new devices" hint="Keeps others out even if they learn your password." on={c.twoStep} set={(v) => save({ twoStep: v })} />
            <div class="row"><span>Password</span>{ask !== 'password' && <button class="quiet" onClick={() => { setAsk('password'); setError(''); }}>Change</button>}</div>{confirmForm}</section>
          <section><h3>Signed-in devices</h3><ul class="devices">{sessions.map((d) => <li key={d.id}><span>{d.label}<small>{d.current ? 'This device' : `Last used ${new Date(d.seen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`}{d.push ? ', gets notifications' : ''}</small></span>
            {!d.current && <button class="quiet" onClick={() => attempt(async () => setSessions((await api.endSession(token, d.id)).sessions), `Signed out ${d.label}.`)}>Sign out</button>}</li>)}</ul></section>
        </>}

        {tab === 'Account' && <>
          <section><div class="row"><span class="who">{s.session?.email}<small>{s.status === 'live' ? (s.waiting ? 'Syncing…' : 'Everything is synced.') : s.waiting ? `Offline, ${s.waiting} ${s.waiting === 1 ? 'change' : 'changes'} waiting to sync.` : 'Reconnecting…'}</small></span><button class="quiet" onClick={signOut}>Sign out</button></div></section>
          <section><Switch label="Calendar link" hint="Shows your open tasks in Google, Apple or Outlook calendar." on={!!feed} set={(v) => attempt(async () => setFeed((await api.setFeed(token, v)).key))} />
            {feed && <><div class="feed"><input readOnly aria-label="Calendar link address" value={`${API}/calendar/${feed}.ics`} onFocus={(e) => e.currentTarget.select()} /><span class="picks"><button onClick={() => attempt(() => navigator.clipboard.writeText(`${API}/calendar/${feed}.ics`), 'Calendar link copied.')}>Copy</button></span></div>
              <p class="hint">In your calendar app, add a calendar by URL and paste this. Anyone with the link can see your open tasks, so keep it private. Turning it off and on makes a new link. Calendar apps can take hours to show changes.</p></>}</section>
          <section><div class="row"><span>Your data<small>Everything you've written, in one file. Uploaded files are saved one by one.</small></span><button class="quiet" onClick={exportAll}>Download</button></div>
            <div class="row"><span>File storage<small>{s.files.length} {s.files.length === 1 ? 'file' : 'files'}</small></span><span>{fileSize(s.files.reduce((n, f) => n + f.size, 0))} of {fileSize(FILES_TOTAL)}</span></div>
            <div class="row"><span>Delete account<small>Removes everything, on every device</small></span>{ask !== 'delete' && <button class="quiet danger" onClick={() => { setAsk('delete'); setError(''); }}>Delete</button>}</div>{confirmForm}</section>
        </>}
        </div>
      </div>
    </Panel>
  );
}
