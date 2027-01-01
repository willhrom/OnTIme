import type { Account } from './account.ts';
import type { Keys } from './push.ts';

export interface Env {
  ACCOUNT: DurableObjectNamespace<Account>;
  KEYS: DurableObjectNamespace<Keys>;
  AUTH_LIMIT?: RateLimit;
  API_LIMIT?: RateLimit;
  ASSETS?: Fetcher;
  /** Cloudflare email binding, present only when EMAIL_PROVIDER is "cloudflare". */
  EMAIL?: { send(m: { to: string; from: string; subject: string; html: string; text: string }): Promise<unknown> };
  ALLOWED_ORIGINS?: string;
  /** Comma-separated addresses that may have an account. "*" lets anyone sign up. */
  ALLOWED_EMAILS?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM?: string;
  RESEND_API_KEY?: string;
  BREVO_API_KEY?: string;
  /** For EMAIL_PROVIDER "smtp": an ordinary mailbox, like Gmail with an app password. */
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  APP_URL?: string;
  ANDROID_CERT_SHA256?: string;
}
