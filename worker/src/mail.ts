import type { Env } from './env.ts';
import { sendSmtp } from './smtp.ts';

export interface Mail { subject: string; text: string; html: string }

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Throws when the provider refuses, so callers can retry or tell the person. */
export async function sendMail(env: Env, to: string, mail: Mail): Promise<void> {
  const from = env.EMAIL_FROM || 'OnTime <onboarding@resend.dev>';
  const subject = mail.subject.replace(/[\r\n]+/g, ' ').slice(0, 180);
  const provider = env.EMAIL_PROVIDER || 'resend';
  if (provider === 'log') { console.log(`MAIL ${JSON.stringify({ to, subject, text: mail.text })}`); return; }
  if (provider === 'cloudflare') {
    if (!env.EMAIL) throw new Error('EMAIL binding is missing');
    await env.EMAIL.send({ to, from: from.replace(/^.*<(.+)>$/, '$1'), subject, html: mail.html, text: mail.text });
    return;
  }
  if (provider === 'smtp') {
    if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD) throw new Error('SMTP settings are incomplete');
    await sendSmtp({ host: env.SMTP_HOST, port: +(env.SMTP_PORT || 465), user: env.SMTP_USER, password: env.SMTP_PASSWORD },
      { from: env.EMAIL_FROM || env.SMTP_USER, name: 'OnTime', to, subject, text: mail.text, html: mail.html });
    return;
  }
  if (provider === 'brevo') {
    if (!env.BREVO_API_KEY || !env.EMAIL_FROM) throw new Error('Brevo settings are incomplete');
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sender: { name: 'OnTime', email: env.EMAIL_FROM }, to: [{ email: to }], subject, htmlContent: mail.html, textContent: mail.text }),
    });
    if (!res.ok) throw new Error(`Brevo said ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return;
  }
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html: mail.html, text: mail.text }),
  });
  if (!res.ok) throw new Error(`Resend said ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

const shell = (inner: string, appUrl: string) => `<!doctype html><html><body style="margin:0;background:#f3f4f7;padding:28px 12px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#15181e">
<table role="presentation" align="center" width="100%" style="max-width:520px;background:#fff;border:1px solid #d6dade"><tr><td style="padding:28px 30px">${inner}</td></tr></table>
${appUrl ? `<p style="text-align:center;font-size:13px;color:#5f6775;margin:16px 0"><a href="${esc(appUrl)}" style="color:#2b5ce6">Open OnTime</a> to change tasks or turn these emails off.</p>` : ''}</body></html>`;

export function codeMail(code: string, why: 'password' | 'signin', appUrl: string): Mail {
  const line = why === 'signin' ? 'Use this code to finish signing in.' : 'Use this code to set your password.';
  const note = "It works for 10 minutes. If you didn't ask for it, ignore this email and don't share the code.";
  return {
    subject: `${code} is your OnTime code`,
    text: `${line}\n\n${code}\n\n${note}`,
    html: shell(`<p style="margin:0 0 14px;font-size:16px">${line}</p><p style="margin:0 0 14px;font-size:34px;font-weight:700;letter-spacing:6px">${code}</p><p style="margin:0;font-size:14px;color:#5f6775">${note}</p>`, appUrl),
  };
}

export interface MailLine { title: string; when: string; notes?: string; late?: boolean }

const lines = (items: MailLine[]) => items.map((i) => `<div style="padding:12px 0;border-top:1px solid #e8eaed">
<div style="font-size:17px;font-weight:600">${esc(i.title)}</div>
<div style="font-size:14px;color:${i.late ? '#c42f38' : '#5f6775'}">${esc(i.when)}</div>
${i.notes ? `<div style="font-size:14px;margin-top:6px;white-space:pre-line">${esc(i.notes.slice(0, 600))}</div>` : ''}</div>`).join('');
const plain = (items: MailLine[]) => items.map((i) => `- ${i.title} (${i.when})${i.notes ? `\n  ${i.notes.slice(0, 600)}` : ''}`).join('\n');

export function reminderMail(items: MailLine[], appUrl: string): Mail {
  const subject = items.length === 1 ? `Reminder: ${items[0].title}, ${items[0].when}` : `${items.length} reminders: ${items[0].title} and more`;
  return { subject, text: `${plain(items)}\n\n${appUrl}`, html: shell(lines(items), appUrl) };
}

export function digestMail(heading: string, sections: { name: string; items: MailLine[] }[], appUrl: string): Mail {
  const used = sections.filter((s) => s.items.length);
  const count = used.reduce((n, s) => n + s.items.length, 0);
  return {
    subject: `${heading}: ${count} ${count === 1 ? 'task' : 'tasks'}`,
    text: used.map((s) => `${s.name}\n${plain(s.items)}`).join('\n\n') + `\n\n${appUrl}`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 18px">${esc(heading)}</h1>` + used.map((s) => `<h2 style="font-size:15px;margin:18px 0 8px">${esc(s.name)}</h2>${lines(s.items)}`).join(''), appUrl),
  };
}
