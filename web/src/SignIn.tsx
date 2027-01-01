import { useState } from 'preact/hooks';
import { api, deriveKey } from './auth.ts';
import { deviceLabel } from './native.ts';
import { signedIn } from './store.ts';

type Step = 'in' | 'in-code' | 'new' | 'new-code';

export function SignIn() {
  const [step, setStep] = useState<Step>('in');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const to = (s: Step) => { setStep(s); setError(''); setCode(''); };

  const submit = async (e: Event) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      if (step === 'new') { await api.start(email); to('new-code'); return; }
      if (step === 'new-code') {
        if (password.length < 10) { setError('Use at least 10 characters for your password.'); return; }
        const r = await api.complete(email, code, await deriveKey(email, password), deviceLabel());
        signedIn(r.token, email); return;
      }
      const r = await api.login(email, await deriveKey(email, password), deviceLabel(), step === 'in-code' ? code : undefined);
      if (r.needCode) { to('in-code'); return; }
      signedIn(r.token!, email);
    } catch (x) { setError(x instanceof Error ? x.message : String(x)); }
    finally { setBusy(false); }
  };

  const size = step === 'new-code' ? 8 : 6;
  const codeField = <label class="stack">{size}-digit code
    <input class="code" value={code} onInput={(e) => setCode(e.currentTarget.value.replace(/\D/g, '').slice(0, size))} inputMode="numeric" autocomplete="one-time-code" required pattern={`\\d{${size}}`} autofocus /></label>;
  return (
    <div class="door">
      <form onSubmit={submit}>
        <p class="brand"><img src="./icon.svg" alt="" width="36" height="36" />OnTime</p>
        <h1>{{ in: 'Sign in', 'in-code': 'Check your email', new: 'Create an account or reset your password', 'new-code': 'Set your password' }[step]}</h1>
        {step === 'in-code' && <p>We sent a code to {email}. It proves this new device is yours.</p>}
        {step === 'new' && <p>We'll email you a code, then you choose a password.</p>}
        {step === 'new-code' && <p>If {email} is allowed on this planner, a code is on its way. It works for 10 minutes.</p>}
        {(step === 'in' || step === 'new') && <label class="stack">Email<input type="email" required autocomplete="username" value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></label>}
        {step === 'new-code' && <input type="email" autocomplete="username" value={email} readOnly hidden />}
        {(step === 'in-code' || step === 'new-code') && codeField}
        {(step === 'in' || step === 'new-code') && <label class="stack">{step === 'in' ? 'Password' : 'New password, 10 characters or more'}
          <input type="password" required autocomplete={step === 'in' ? 'current-password' : 'new-password'} value={password} onInput={(e) => setPassword(e.currentTarget.value)} /></label>}
        {error && <p class="error" role="alert">{error}</p>}
        <button class="solid wide" disabled={busy}>{busy ? 'One moment…' : { in: 'Sign in', 'in-code': 'Finish signing in', new: 'Email me a code', 'new-code': 'Save password and sign in' }[step]}</button>
        <div class="under">
          {step === 'in' ? <button type="button" class="quiet" onClick={() => to('new')}>Create an account or reset password</button>
            : <button type="button" class="quiet" onClick={() => { setPassword(''); to('in'); }}>Back to sign in</button>}
          {step === 'in' && <a href="?demo">Look around first</a>}
        </div>
      </form>
    </div>
  );
}
