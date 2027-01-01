import { connect } from 'cloudflare:sockets';

export interface Mailbox { host: string; port: number; user: string; password: string }
export interface Message { from: string; name: string; to: string; subject: string; text: string; html: string }

const enc = new TextEncoder();
const b64 = (s: string) => { let out = ''; for (const x of enc.encode(s)) out += String.fromCharCode(x); return btoa(out); };
const wrap = (s: string) => b64(s).replace(/.{76}/g, '$&\r\n');

/** Headers only carry plain ASCII, so other text goes in encoded words, split between characters. */
export function headerText(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?')) return s;
  const words: string[] = [];
  let part = '', size = 0;
  for (const ch of s) {
    const n = enc.encode(ch).length;
    if (size + n > 42) { words.push(part); part = ''; size = 0; }
    part += ch; size += n;
  }
  return [...words, part].map((w) => `=?UTF-8?B?${b64(w)}?=`).join('\r\n ');
}

export function buildMessage(m: Message, now = new Date()): string {
  const mark = `ontime-${crypto.randomUUID()}`;
  const part = (type: string, body: string) => `--${mark}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(body)}\r\n`;
  return [
    `From: ${headerText(m.name)} <${m.from}>`, `To: <${m.to}>`, `Subject: ${headerText(m.subject)}`,
    `Date: ${now.toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${m.from.split('@')[1]}>`,
    'MIME-Version: 1.0', 'Auto-Submitted: auto-generated', `Content-Type: multipart/alternative;\r\n boundary="${mark}"`, '', '',
  ].join('\r\n') + part('text/plain', m.text) + part('text/html', m.html) + `--${mark}--\r\n`;
}

/** Sends one message through an ordinary mailbox. The connection is always encrypted before signing in. */
export async function sendSmtp(box: Mailbox, m: Message): Promise<void> {
  for (const a of [m.from, m.to]) if (/[\s<>]/.test(a)) throw new Error('Bad address');
  const direct = box.port === 465;
  let socket = connect({ hostname: box.host, port: box.port }, { secureTransport: direct ? 'on' : 'starttls', allowHalfOpen: false });
  let reader = socket.readable.getReader(), writer = socket.writable.getWriter(), text = new TextDecoder(), held = '';

  const reply = async (want: number, step: string): Promise<string> => {
    for (;;) {
      // A reply can span lines: "250-..." continues, "250 ..." ends it.
      const end = /^(?:\d{3}-.*\r?\n)*\d{3}(?: .*)?\r?\n/.exec(held);
      if (end) {
        held = held.slice(end[0].length);
        const last = end[0].trimEnd().split('\n').at(-1)!;
        if (Math.floor(+last.slice(0, 3) / 100) !== want) throw new Error(`Mail server refused at ${step}: ${last.slice(0, 200)}`);
        return end[0];
      }
      const { done, value } = await reader.read();
      if (done) throw new Error(`Mail server hung up at ${step}`);
      held += text.decode(value, { stream: true });
      if (held.length > 64_000) throw new Error('Mail server reply is too long');
    }
  };
  const say = async (line: string, want: number, step: string) => { await writer.write(enc.encode(line + '\r\n')); return reply(want, step); };

  const talk = async () => {
    await reply(2, 'greeting');
    await say('EHLO ontime.app', 2, 'hello');
    if (!direct) {
      await say('STARTTLS', 2, 'encryption');
      reader.releaseLock(); writer.releaseLock();
      socket = socket.startTls();
      reader = socket.readable.getReader(); writer = socket.writable.getWriter(); text = new TextDecoder(); held = '';
      await say('EHLO ontime.app', 2, 'hello');
    }
    await say(`AUTH PLAIN ${b64(`\0${box.user}\0${box.password}`)}`, 2, 'sign-in');
    await say(`MAIL FROM:<${m.from}>`, 2, 'sender');
    await say(`RCPT TO:<${m.to}>`, 2, 'recipient');
    await say('DATA', 3, 'message');
    await say(buildMessage(m) + '.', 2, 'message');
    await writer.write(enc.encode('QUIT\r\n')).catch(() => {});
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([talk(), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Mail server took too long')), 20_000); })]);
  } finally {
    if (timer) clearTimeout(timer);
    await socket.close().catch(() => {});
  }
}
