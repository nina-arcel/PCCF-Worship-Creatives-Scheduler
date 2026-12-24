import { FormEvent, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { supabase } from "./supabase";

function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="sign-in">
      <section className="sign-in-card">
        <div className="brand-mark" aria-hidden="true">P</div>
        <p className="eyebrow">PCCF WORSHIP & CREATIVES</p>
        {children}
      </section>
    </main>
  );
}

function useAuthSession() {
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      setHasSession(Boolean(session));
      setReady(true);
    }).catch(() => {
      if (active) setReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) {
        setHasSession(Boolean(session));
        setReady(true);
      }
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return { ready, hasSession };
}

export function SetPasswordPage({ recovery = false }: { recovery?: boolean }) {
  const { ready, hasSession } = useAuthSession();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setSaving(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    window.location.replace("/");
  }

  if (!ready) {
    return <main className="loading" role="status">Checking your secure link…</main>;
  }

  return (
    <AuthCard>
      <h1>{recovery ? "Reset your password" : "Set your password"}</h1>
      <p className="muted">{recovery ? "Choose a new password for your account." : "Choose a password to finish joining your team."}</p>
      {hasSession ? (
        <form onSubmit={submit}>
          <label htmlFor="new-password">New password</label>
          <input id="new-password" type="password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <label htmlFor="confirm-password">Confirm password</label>
          <input id="confirm-password" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save password"}</button>
        </form>
      ) : (
        <div>
          <p className="notice">This link is invalid or has expired. Request a fresh email link to continue.</p>
          <a className="auth-link" href="/forgot-password">Request a password link</a>
          <a className="auth-link" href="/">Return to sign in</a>
        </div>
      )}
    </AuthCard>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSending(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSending(false);
    if (resetError) {
      setError(resetError.message);
      return;
    }
    setSent(true);
  }

  return (
    <AuthCard>
      <h1>Forgot password?</h1>
      <p className="muted">We’ll email you a secure link to choose a new password.</p>
      {sent ? (
        <p className="success-message" role="status">If an account exists for {email}, a password reset link is on its way.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="recovery-email">Email</label>
          <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <a className="auth-link" href="/">Return to sign in</a>
    </AuthCard>
  );
}
