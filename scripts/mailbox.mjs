// Signs in to a mailbox and leaves again, to check the password before it is saved.
import net from 'node:net';
import tls from 'node:tls';

/** null when it works, { refused } when the server says no, { unreachable } when it can't be tested from here. */
export function tryMailbox({ host, port, user, password }, options = {}) {
  return new Promise((resolve) => {
    let socket, held = '', step = 0, timer;
    const finish = (r) => { clearTimeout(timer); socket?.destroy(); resolve(r); };
    const secure = { host, servername: host, ...options };
    const steps = [
      () => 'EHLO ontime.app',
      () => (port === 465 ? auth() : 'STARTTLS'),
      () => (port === 465 ? null : upgrade()),
      () => auth(),
      () => null,
    ];
    const auth = () => `AUTH PLAIN ${Buffer.from(`\0${user}\0${password}`).toString('base64')}`;
    const upgrade = () => { socket.removeAllListeners('data'); held = ''; socket = tls.connect({ ...secure, socket }, () => socket.write('EHLO ontime.app\r\n')); listen(); return ''; };
    const listen = () => {
      socket.on('error', (e) => finish({ unreachable: e.message }));
      socket.on('data', (d) => {
        held += d;
        const m = /^(?:\d{3}-.*\r?\n)*(\d{3})(?: .*)?\r?\n/.exec(held);
        if (!m) return;
        held = held.slice(m[0].length);
        if (m[1][0] !== '2') { finish({ refused: m[0].trim().split('\n').at(-1).slice(0, 160) }); return; }
        const line = steps[step++]();
        if (line === null) finish(null); else if (line) socket.write(line + '\r\n');
      });
    };
    timer = setTimeout(() => finish({ unreachable: 'timed out' }), 15000);
    socket = port === 465 ? tls.connect({ ...secure, port }) : net.connect({ host, port });
    listen();
  });
}
