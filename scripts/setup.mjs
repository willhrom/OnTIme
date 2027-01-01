// One-time setup: creates your GitHub repository, signing keys and settings, then deploys.
// Safe to run again; press Enter to keep a value that is already saved.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Writable } from 'node:stream';
import readline from 'node:readline/promises';
import { makeKeys } from './keys.mjs';
import { tryMailbox } from './mailbox.mjs';

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opts }).trim();
const attempt = (cmd, args) => { try { return run(cmd, args); } catch { return null; } };
const stop = (msg) => { console.error(`\n${msg}\n`); process.exit(1); };

// Everything typed is echoed through this stream, so muting it keeps keys off the screen.
let muted = false;
const screen = new Writable({ write(chunk, _enc, done) { if (!muted) process.stdout.write(chunk); done(); } });
const rl = readline.createInterface({ input: process.stdin, output: screen, terminal: true });
const ask = async (q, fallback = '') => (await rl.question(`${q}${fallback ? ` [${fallback}]` : ''}: `)).trim() || fallback;
async function askSecret(q, saved) {
  process.stdout.write(`${q} (hidden as you type)${saved ? ' [keep saved value]' : ''}: `);
  muted = true;
  const v = (await rl.question('')).trim();
  muted = false;
  console.log(v ? 'received' : '');
  return v;
}

if (attempt('gh', ['--version']) === null) stop('Install the GitHub command line tool first: https://cli.github.com, then run "gh auth login".');
const status = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8' });
if (status.status !== 0) stop('Sign in to GitHub first: gh auth login');
if (/scopes/i.test(status.stdout + status.stderr) && !/workflow/.test(status.stdout + status.stderr)) stop('GitHub needs permission to add the build workflows. Run this, then start again:\n\n  gh auth refresh -s workflow');
if (attempt('git', ['--version']) === null) stop('Install git first: https://git-scm.com');

// --- repository ---
if (!existsSync('.git')) run('git', ['init', '-b', 'main']);
let repo = attempt('git', ['remote', 'get-url', 'origin']) ? attempt('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']) : null;
if (!repo) {
  const name = (await ask('Name of your GitHub repository (new, or one you already made for this)', 'ontime')).replace(/^.*github\.com\//, '').replace(/^.*\//, '').replace(/\.git$/, '');
  const me = run('gh', ['api', 'user', '-q', '.login']);
  const there = JSON.parse(attempt('gh', ['repo', 'view', `${me}/${name}`, '--json', 'nameWithOwner,visibility,url']) || 'null');
  if (there) {
    if ((await ask(`"${there.nameWithOwner}" already exists. Replace the files in it with this project? Its history is kept (y/n)`, 'n')).toLowerCase() !== 'y') stop('Nothing was changed.');
    if (there.visibility !== 'PUBLIC') console.log('Note: this repository is private. Free GitHub plans need it public for Pages and app updates. You can change that under Settings > General.');
    run('gh', ['auth', 'setup-git']);
    run('git', ['remote', 'add', 'origin', `${there.url}.git`]);
    // Build on what is there, so files you uploaded by hand don't get in the way.
    if (attempt('git', ['fetch', 'origin', 'main']) !== null) run('git', ['reset', '--mixed', 'origin/main']);
    repo = there.nameWithOwner;
  } else {
  console.log('It has to be public so Pages and app updates work on a free GitHub plan. It holds code only, never your tasks or passwords.');
  if ((await ask(`Create the public repository "${name}"? (y/n)`, 'y')).toLowerCase() !== 'y') stop('Nothing was created.');
  run('gh', ['repo', 'create', name, '--public', '--source', '.', '--remote', 'origin']);
  run('gh', ['auth', 'setup-git']);
  repo = run('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']);
  }
}
console.log(`\nUsing ${repo}\n`);
const has = new Set(JSON.parse(attempt('gh', ['secret', 'list', '-R', repo, '--json', 'name']) || '[]').map((s) => s.name));
const secret = (name, value) => { if (value) run('gh', ['secret', 'set', name, '-R', repo], { input: value }); };
const variable = (name, value) => { if (value) run('gh', ['variable', 'set', name, '-R', repo], { input: value }); };

// --- your details ---
const need = async (name, q, hidden = true) => {
  for (;;) {
    const v = hidden ? await askSecret(q, has.has(name)) : await ask(q);
    if (v) { secret(name, v); return v; }
    if (has.has(name)) return '';
    console.log('This one is needed.');
  }
};
await need('ALLOWED_EMAILS', 'Your email address (separate several with commas; only these can have accounts)', false);
console.log('\nCloudflare: dash.cloudflare.com > My Profile > API Tokens > Create Token > "Edit Cloudflare Workers" template.');
await need('CLOUDFLARE_API_TOKEN', 'Cloudflare API token');
console.log('The account ID is on the right side of the Workers & Pages page.');
await need('CLOUDFLARE_ACCOUNT_ID', 'Cloudflare account ID', false);

const BOXES = {
  1: { name: 'Gmail', host: 'smtp.gmail.com', port: 465, help: 'Turn on 2-Step Verification, then create an app password at https://myaccount.google.com/apppasswords' },
  2: { name: 'iCloud Mail', host: 'smtp.mail.me.com', port: 587, help: 'Create an app-specific password at https://account.apple.com under Sign-In and Security' },
  3: { name: 'Yahoo Mail', host: 'smtp.mail.yahoo.com', port: 465, help: 'Create an app password in your Yahoo account security settings' },
  4: { name: 'your mailbox' },
};
console.log(`
How should emails be sent?
  1  Gmail         from your own account, with an app password
  2  iCloud Mail   from your own account, with an app-specific password
  3  Yahoo Mail    from your own account, with an app password
  4  Another mailbox that gives you SMTP details (not Outlook.com or Hotmail, which no longer allow this)
  5  Brevo         free service, needs a sender address you verify there
  6  Resend        free service
  7  Cloudflare    needs a domain on Cloudflare${has.has('CLOUDFLARE_API_TOKEN') ? '\n  Enter  keep the current choice' : ''}`);
let pick = '';
while (!/^[1-7]$/.test(pick)) { pick = await ask('Choose 1 to 7'); if (!pick && has.has('CLOUDFLARE_API_TOKEN')) break; }
const address = async (q) => { for (;;) { const v = await ask(q); if (/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(v)) return v; console.log('Enter a full email address.'); } };
if (BOXES[pick]) {
  const box = { ...BOXES[pick] };
  if (!box.host) {
    while (!/^[a-z0-9.-]+\.[a-z]+$/i.test(box.host || '')) box.host = await ask('SMTP server, like smtp.example.com');
    while (![465, 587].includes(box.port)) box.port = +(await ask('Port, 465 or 587', '465'));
  } else console.log(`\n${box.help}\nUse that password here, never your normal one.`);
  for (;;) {
    const user = await address(`Your ${box.name} address`);
    let password = await askSecret('App password');
    if (pick !== '4') password = password.replace(/\s/g, ''); // shown in groups, but the spaces aren't part of it
    process.stdout.write('Checking… ');
    const problem = await tryMailbox({ ...box, user, password });
    if (problem?.refused) { console.log(`${box.name} didn't accept that. Check the address and app password, then try again.\n  (${problem.refused})`); continue; }
    console.log(problem ? `couldn't reach ${box.host} from this network, so it wasn't tested. Saving it anyway.` : 'it works.');
    secret('SMTP_USER', user); secret('SMTP_PASSWORD', password);
    variable('SMTP_HOST', box.host); variable('SMTP_PORT', String(box.port)); variable('EMAIL_FROM', user); variable('EMAIL_PROVIDER', 'smtp');
    break;
  }
} else if (pick === '5') {
  console.log('\nAt brevo.com, add and verify a sender, then create an API key under SMTP & API.');
  variable('EMAIL_FROM', await address('The sender address you verified'));
  await need('BREVO_API_KEY', 'Brevo API key');
  variable('EMAIL_PROVIDER', 'brevo');
} else if (pick === '6') {
  console.log('\nSign up at resend.com with the address you want reminders at. Without your own domain, it only delivers there.');
  await need('RESEND_API_KEY', 'Resend API key');
  variable('EMAIL_FROM', 'OnTime <onboarding@resend.dev>');
  variable('EMAIL_PROVIDER', 'resend');
} else if (pick === '7') {
  variable('EMAIL_FROM', await address('Send from which address on your domain (like planner@example.com)'));
  variable('EMAIL_PROVIDER', 'cloudflare');
}
rl.close();

// --- keys ---
if (has.has('TAURI_SIGNING_PRIVATE_KEY') && !existsSync('.keys/keys.json')) {
  // New keys would cut off every app already installed, so never replace the saved ones.
  console.log('\nKeeping the signing keys already saved on GitHub.');
} else {
  console.log('\nCreating signing keys…');
  const keys = makeKeys();
  for (const k of ['TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD']) secret(k, keys[k]);
  variable('TAURI_PUBKEY', keys.TAURI_PUBKEY);
  variable('ANDROID_CERT_SHA256', keys.ANDROID_CERT_SHA256);
}

// --- push and deploy ---
run('git', ['add', '-A']);
if (spawnSync('git', ['diff', '--cached', '--quiet']).status !== 0) {
  // A fresh git install has no name set, and commits fail without one.
  const who = attempt('git', ['config', 'user.email']) ? [] : JSON.parse(run('gh', ['api', 'user', '-q', '[.login, .id]'])).reduce((login, id) => ['-c', `user.name=${login}`, '-c', `user.email=${id}+${login}@users.noreply.github.com`]);
  run('git', [...who, 'commit', '-m', 'Set up OnTime']);
}
run('git', ['push', '-u', 'origin', 'HEAD:main']);
if (attempt('gh', ['api', '-X', 'POST', `repos/${repo}/pages`, '-f', 'build_type=workflow']) === null) attempt('gh', ['api', '-X', 'PUT', `repos/${repo}/pages`, '-f', 'build_type=workflow']);
attempt('gh', ['workflow', 'run', 'deploy.yml', '-R', repo, '--ref', 'main']);

const [owner, name] = repo.split('/');
console.log(`
Done. GitHub is now deploying your planner. Watch it here:
  https://github.com/${repo}/actions

When "Deploy site and backend" turns green:
  1. Open https://${owner.toLowerCase()}.github.io/${name}/ and create your account.
  2. For the Mac, Windows and Android apps: Actions > Release apps > Run workflow, version 1.0.0.

IMPORTANT: back up the .keys folder somewhere safe, like a password manager. Without it you
can't send updates to apps you've already installed. Never share it or commit it.
`);
