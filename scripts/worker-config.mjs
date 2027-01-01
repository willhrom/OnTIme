// Turns worker/wrangler.jsonc plus your GitHub settings into the config used for deploying.
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const [owner, repo] = env.REPO.split('/');
const base = JSON.parse(readFileSync('worker/wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
const pagesHost = `${owner.toLowerCase()}.github.io`;
const site = env.SITE_URL || (repo.toLowerCase() === pagesHost ? `https://${pagesHost}/` : `https://${pagesHost}/${repo}/`);
const provider = env.EMAIL_PROVIDER || 'resend';

const problems = [];
if (!env.ALLOWED_EMAILS) problems.push('Secret ALLOWED_EMAILS is missing. Set it to your email address, or nobody can sign in.');
if (!['smtp', 'brevo', 'resend', 'cloudflare'].includes(provider)) problems.push(`Variable EMAIL_PROVIDER must be smtp, brevo, resend or cloudflare, not "${provider}".`);
if (provider === 'smtp') for (const [k, kind] of [['SMTP_HOST', 'Variable'], ['SMTP_USER', 'Secret'], ['SMTP_PASSWORD', 'Secret']]) if (!env[k]) problems.push(`${kind} ${k} is missing. Run "npm run setup" and choose how to send email.`);
if (provider === 'smtp' && env.SMTP_PORT && !['465', '587'].includes(env.SMTP_PORT)) problems.push('Variable SMTP_PORT must be 465 or 587.');
if (provider === 'brevo' && (!env.BREVO_API_KEY || !env.EMAIL_FROM)) problems.push('Brevo needs the secret BREVO_API_KEY and the variable EMAIL_FROM, a sender you verified there.');
if (provider === 'resend' && !env.RESEND_API_KEY) problems.push('Secret RESEND_API_KEY is missing.');
if (provider === 'cloudflare' && !env.EMAIL_FROM) problems.push('Variable EMAIL_FROM is missing. Cloudflare needs a sender on your domain, like planner@example.com.');
if (problems.length) { for (const p of problems) console.error(`::error::${p}`); process.exit(1); }

const config = {
  ...base,
  assets: { directory: '../dist-worker', binding: 'ASSETS', run_worker_first: ['/api/*', '/.well-known/*'] },
  vars: {
    ALLOWED_ORIGINS: new URL(site).origin, APP_URL: `${site}app/`, EMAIL_PROVIDER: provider,
    EMAIL_FROM: env.EMAIL_FROM || '', SMTP_HOST: env.SMTP_HOST || '', SMTP_PORT: env.SMTP_PORT || '', ANDROID_CERT_SHA256: env.ANDROID_CERT_SHA256 || '',
  },
  ...(provider === 'cloudflare' ? { send_email: [{ name: 'EMAIL' }] } : {}),
};
writeFileSync('worker/wrangler.deploy.json', JSON.stringify(config, null, 2));
writeFileSync('.secrets.json', JSON.stringify(Object.fromEntries(['ALLOWED_EMAILS', 'RESEND_API_KEY', 'BREVO_API_KEY', 'SMTP_USER', 'SMTP_PASSWORD'].filter((k) => env[k]).map((k) => [k, env[k]]))), { mode: 0o600 });
