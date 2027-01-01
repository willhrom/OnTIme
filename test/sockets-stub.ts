/** Stands in for Cloudflare's connect() using Node, trusting the test server's own certificate. */
import net from 'node:net';
import tls from 'node:tls';
import { Readable, Writable } from 'node:stream';

const shape = (s: net.Socket, host: string) => ({
  readable: Readable.toWeb(s) as ReadableStream<Uint8Array>, writable: Writable.toWeb(s) as WritableStream<Uint8Array>,
  close: async () => { s.destroy(); },
  startTls: () => shape(tls.connect({ socket: s, servername: host, rejectUnauthorized: false }), host),
});
export const connect = ({ hostname, port }: { hostname: string; port: number }, o: { secureTransport: string }) =>
  shape(o.secureTransport === 'on' || port === 465 ? tls.connect({ host: hostname, port: port === 465 ? +process.env.SMTP_TEST_PORT! : port, rejectUnauthorized: false }) : net.connect(port, hostname), hostname);
