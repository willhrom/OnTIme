// Creates the two signing keys. They live in .keys/, which is never committed.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import forge from 'node-forge';

export function makeKeys(dir = '.keys') {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, 'keys.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const secret = () => randomBytes(24).toString('base64url');

  // Proves an update really came from you. Installed apps refuse anything else.
  const updatePassword = secret(), keyPath = resolve(dir, 'updates.key');
  const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
  execFileSync(process.execPath, [cli, 'signer', 'generate', '--ci', '-f', '-p', updatePassword, '-w', keyPath], { stdio: 'pipe' });

  // Signs the Android app, and ties it to your backend's address.
  const androidPassword = secret(), pair = forge.pki.rsa.generateKeyPair(3072), cert = forge.pki.createCertificate();
  cert.publicKey = pair.publicKey;
  cert.serialNumber = '01' + randomBytes(8).toString('hex');
  cert.validity.notBefore = new Date();
  cert.validity.notAfter = new Date(Date.now() + 30 * 365 * 864e5);
  cert.setSubject([{ name: 'commonName', value: 'OnTime' }]);
  cert.setIssuer([{ name: 'commonName', value: 'OnTime' }]);
  cert.sign(pair.privateKey, forge.md.sha256.create());
  const p12 = forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(pair.privateKey, [cert], androidPassword, { friendlyName: 'ontime', algorithm: '3des' })).getBytes();
  const der = Buffer.from(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes(), 'binary');

  const keys = {
    TAURI_PUBKEY: readFileSync(keyPath + '.pub', 'utf8').trim(),
    TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyPath, 'utf8').trim(),
    TAURI_SIGNING_PRIVATE_KEY_PASSWORD: updatePassword,
    ANDROID_KEYSTORE_BASE64: Buffer.from(p12, 'binary').toString('base64'),
    ANDROID_KEYSTORE_PASSWORD: androidPassword,
    ANDROID_CERT_SHA256: createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':'),
  };
  writeFileSync(file, JSON.stringify(keys, null, 2), { mode: 0o600 });
  return keys;
}
