/** Sends through a pretend mail server and reads back what arrived. */
import { afterAll, beforeAll, expect, test } from 'vitest';
import net from 'node:net';
import tls from 'node:tls';
import forge from 'node-forge';
import { sendMail, reminderMail } from '../worker/src/mail.ts';
import { headerText } from '../worker/src/smtp.ts';
// @ts-expect-error plain script without types
import { tryMailbox } from '../scripts/mailbox.mjs';

const got: { mail: string; from: string; to: string; secure: boolean }[] = [];
let leaked = false, silent = false;
const servers: net.Server[] = [];
let plainPort = 0, tlsPort = 0;

function talk(s: net.Socket, secure: boolean, upgrade?: () => void) {
  let held = '', data = false, mail = '', from = '', to = '', authed = false;
  const say = (x: string) => s.write(x + '\r\n');
  const onData = (d: Buffer) => {
    if (silent) return;
    held += d.toString('latin1');
    for (;;) {
      if (data) {
        const end = held.indexOf('\r\n.\r\n');
        if (end < 0) return;
        mail = held.slice(0, end + 2); held = held.slice(end + 5); data = false;
        got.push({ mail, from, to, secure }); say('250 2.0.0 OK queued');
        continue;
      }
      const nl = held.indexOf('\r\n');
      if (nl < 0) return;
      const line = held.slice(0, nl); held = held.slice(nl + 2);
      if (/^EHLO/.test(line)) { say('250-test at your service'); s.write('250-SIZE 35882577\r\n250-8BIT'); setTimeout(() => say(`MIME\r\n${secure ? '250 AUTH PLAIN LOGIN' : '250 STARTTLS'}`), 15); } // split mid-line on purpose
      else if (line === 'STARTTLS') { s.off('data', onData); s.write('220 go ahead\r\n'); upgrade!(); return; }
      else if (/^AUTH PLAIN /.test(line)) {
        if (!secure) leaked = true;
        authed = Buffer.from(line.slice(11), 'base64').toString() === '\0me@x.test\0app pass';
        say(authed ? '235 2.7.0 Accepted' : '535 5.7.8 Username and Password not accepted');
      } else if (/^MAIL FROM:/.test(line)) { from = line.slice(10); say(authed ? '250 ok' : '530 no'); }
      else if (/^RCPT TO:/.test(line)) { to = line.slice(8); say('250 ok'); }
      else if (line === 'DATA') { data = true; say('354 go'); }
      else if (line === 'QUIT') { say('221 bye'); s.end(); }
      else say('500 what');
    }
  };
  s.on('data', onData); s.on('error', () => {});
}

beforeAll(async () => {
  const k = forge.pki.rsa.generateKeyPair(2048), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = '01'; c.validity.notBefore = new Date(Date.now() - 864e5); c.validity.notAfter = new Date(Date.now() + 864e5);
  const who = [{ name: 'commonName', value: '127.0.0.1' }]; c.setSubject(who); c.setIssuer(who); c.sign(k.privateKey, forge.md.sha256.create());
  const pair = { key: forge.pki.privateKeyToPem(k.privateKey), cert: forge.pki.certificateToPem(c) };
  const direct = tls.createServer(pair, (s) => { s.write('220 hello\r\n'); talk(s, true); });
  const plain = net.createServer((s) => { s.write('220 hello\r\n'); talk(s, false, () => { const t = new tls.TLSSocket(s, { isServer: true, ...pair }); talk(t, true); }); });
  for (const s of [direct, plain]) { servers.push(s); await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); }
  tlsPort = (direct.address() as net.AddressInfo).port; plainPort = (plain.address() as net.AddressInfo).port;
  process.env.SMTP_TEST_PORT = String(tlsPort);
});
afterAll(() => servers.forEach((s) => s.close()));

const env = (port: number, password = 'app pass') => ({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_USER: 'me@x.test', SMTP_PASSWORD: password }) as never;
const body = (mail: string, type: string) => Buffer.from(new RegExp(`Content-Type: ${type}[^]*?\\r\\n\\r\\n([^]*?)\\r\\n--`).exec(mail)![1], 'base64').toString();
const subject = (mail: string) => /\r\nSubject: ([^]*?)\r\n(?! )/.exec(mail)![1].replace(/\r\n /g, '').replace(/=\?UTF-8\?B\?(.*?)\?=/g, (_, b) => Buffer.from(b, 'base64').toString());

test.each([['direct encryption (465)', () => 465], ['upgraded encryption (587)', () => plainPort]])('sends over %s', async (_n, port) => {
  got.length = 0;
  const title = 'Réserver le café für Zoë 🎉 と言う長い題名です、とても長いので何行にも分かれます';
  await sendMail(env(port()), 'you@x.test', reminderMail([{ title, when: 'due today', notes: '.\r\n.hidden dot' }], 'https://a.test'));
  expect(got).toHaveLength(1);
  expect(got[0]).toMatchObject({ from: '<me@x.test>', to: '<you@x.test>', secure: true });
  expect(subject(got[0].mail)).toBe(`Reminder: ${title}, due today`);
  expect(body(got[0].mail, 'text/plain')).toContain('.\r\n.hidden dot');
  expect(body(got[0].mail, 'text/html')).toContain('Zoë');
  for (const line of got[0].mail.split('\r\n')) { expect(line.length).toBeLessThanOrEqual(78); expect(line).toMatch(/^[\x20-\x7e]*$/); }
  expect(leaked).toBe(false);
});

test('a task title cannot add headers or recipients', async () => {
  got.length = 0;
  await sendMail(env(465), 'you@x.test', { subject: 'Hi\r\nBcc: victim@x.test\r\n\r\n.\r\nRCPT TO:<victim@x.test>', text: 'x\r\n.\r\nMAIL FROM:<a@b.c>', html: 'x' });
  expect(got).toHaveLength(1);
  expect(got[0].mail).not.toMatch(/^Bcc:/m);
  await expect(sendMail(env(465), 'a@x.test>\r\nRCPT TO:<b@x.test', { subject: 's', text: 't', html: 'h' })).rejects.toThrow('Bad address');
});

test('a wrong password is reported, without repeating it', async () => {
  const e = await sendMail(env(plainPort, 'wrong-secret'), 'you@x.test', { subject: 's', text: 't', html: 'h' }).catch((x) => x as Error);
  expect((e as Error).message).toMatch(/sign-in: 535/);
  expect((e as Error).message).not.toContain('wrong-secret');
});

test('the setup check tells right from wrong from unreachable', async () => {
  const box = (port: number, password: string) => tryMailbox({ host: '127.0.0.1', port, user: 'me@x.test', password }, { rejectUnauthorized: false, ...(port === 465 ? { port: tlsPort } : {}) });
  expect(await box(plainPort, 'app pass')).toBeNull();
  expect((await box(plainPort, 'nope')).refused).toContain('535');
  expect((await tryMailbox({ host: '127.0.0.1', port: 1, user: 'a', password: 'b' })).unreachable).toBeTruthy();
});

test('header text', () => {
  expect(headerText('Plain, subject')).toBe('Plain, subject');
  for (const w of headerText('é'.repeat(200)).split('\r\n ')) expect(w.length).toBeLessThanOrEqual(75);
});

test('a server that goes quiet is given up on', async () => {
  silent = true;
  await expect(sendMail(env(465), 'you@x.test', { subject: 's', text: 't', html: 'h' })).rejects.toThrow('too long');
  silent = false;
});
