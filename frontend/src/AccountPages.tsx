import { isAuthRetryableFetchError, type Session } from "@supabase/supabase-js";
import axios from "axios";
import { FormEvent, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { api } from "./api";
import { apiError } from "./lib";
import PositionPicker, { type PositionOption } from "./PositionPicker";
import PasswordInput from "./PasswordInput";
import { linkToken, supabase } from "./supabase";

function AuthCard({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="sign-in">
      <section className={wide ? "sign-in-card wide" : "sign-in-card"}>
        <div className="brand-mark" aria-hidden="true">P</div>
        <p className="eyebrow">PCCF WORSHIP & CREATIVES</p>
        {children}
      </section>
    </main>
  );
}

// Remembers in this tab whose link was opened, so reloading the page still works.
const LINK_KEY = "pccf-link";

/**
 * The sign-in from an emailed link. Already being signed in is not enough to set
 * a password: that would skip asking for the current one, and an expired link
 * meant for someone else would change this person's password.
 */
function useLinkSession() {
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  // The browser's saved copy can disappear or
  // be replaced from another tab while this page is open.
  const linkSession = useRef<Session | null>(null);

  useEffect(() => {
    let active = true;
    const remember = (session: Session | null) => {
      if (session && !linkSession.current && linkToken === session.access_token) {
        sessionStorage.setItem(LINK_KEY, session.user.id);
      }
      const owner = linkSession.current?.user.id ?? sessionStorage.getItem(LINK_KEY);
      if (session && session.user.id === owner) linkSession.current = session;
      setHasSession(Boolean(session && linkSession.current));
      setReady(true);
    };
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (active) remember(session);
    }).catch(() => {
      if (active) setReady(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) remember(session);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  /** Makes sure changes are saved for the person the link was sent to. */
  async function restore(): Promise<"ready" | "expired" | "offline"> {
    const link = linkSession.current;
    if (!link) return "expired";
    const { data: { session }, error } = await supabase.auth.getSession();
    if (session?.user.id === link.user.id) return "ready";
    if (error && isAuthRetryableFetchError(error)) return "offline";
    const { error: restoreError } = await supabase.auth.setSession(link);
    if (!restoreError) return "ready";
    return isAuthRetryableFetchError(restoreError) ? "offline" : "expired";
  }

  return { ready, hasSession, restore };
}

type Setup = { pending: boolean; full_name: string; position_ids: string[] };

/**
 * Sets a password. Someone who was invited and has not finished setting up also
 * enters their name and positions, even if they came through a password reset
 * because their invitation had expired.
 */
export function SetPasswordPage({ recovery = false }: { recovery?: boolean }) {
  const { ready, hasSession, restore } = useLinkSession();
  const [expired, setExpired] = useState(false);
  const [setup, setSetup] = useState<{ pending: boolean; positions: PositionOption[] } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [fullName, setFullName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!hasSession) return;
    let active = true;
    setLoadError("");
    Promise.all([api.get<Setup>("/me/setup"), api.get<PositionOption[]>("/positions")])
      .then(([{ data }, { data: positions }]) => {
        if (!active) return;
        // Start from what the leader entered, so it can be checked and corrected.
        setFullName(data.full_name);
        setSelected(data.position_ids);
        setSetup({ pending: data.pending, positions });
      })
      .catch((setupError: unknown) => {
        if (!active) return;
        // Resetting a password must work even when this can't be loaded.
        if (recovery) setSetup({ pending: false, positions: [] });
        else setLoadError(apiError(setupError));
      });
    return () => { active = false; };
  }, [hasSession, recovery, attempt]);

  const pending = setup?.pending ?? false;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setSaving(true);
    const signIn = await restore();
    if (signIn !== "ready") {
      setSaving(false);
      if (signIn === "expired") setExpired(true);
      else setError("We couldn't reach the server. Check your connection and try again.");
      return;
    }
    if (setup?.pending) {
      try {
        await api.put("/me/setup", { full_name: fullName.trim(), position_ids: selected });
        // Saved once only. If the password is refused, just that part is left.
        setSetup({ ...setup, pending: false });
      } catch (setupError) {
        if (axios.isAxiosError(setupError) && setupError.response?.status === 401) setExpired(true);
        else setError(apiError(setupError));
        setSaving(false);
        return;
      }
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (updateError) {
      if (updateError.status === 401 || updateError.status === 403 || updateError.name === "AuthSessionMissingError") setExpired(true);
      else setError(updateError.message);
      return;
    }
    sessionStorage.removeItem(LINK_KEY);
    window.location.replace("/");
  }

  if (!ready || (hasSession && !setup && !loadError)) {
    return <main className="loading" role="status">Checking your secure link…</main>;
  }

  if (loadError) {
    return (
      <AuthCard>
        <h1>Set up your account</h1>
        <p className="error" role="alert">{loadError}</p>
        <button type="button" className="retry-button" onClick={() => setAttempt((current) => current + 1)}>Try again</button>
      </AuthCard>
    );
  }

  return (
    <AuthCard wide={pending && !expired}>
      <h1>{pending ? "Set up your account" : recovery ? "Reset your password" : "Set your password"}</h1>
      <p className="muted">{expired
        ? "Your password was not saved."
        : pending
        ? "Enter your full name, choose your positions and set a password to finish joining your team."
        : "Choose a new password for your account."}</p>
      {hasSession && !expired ? (
        <form onSubmit={submit}>
          {pending && (
            <>
              <label htmlFor="full-name">Full name</label>
              <input id="full-name" autoComplete="name" maxLength={120} value={fullName} onChange={(event) => setFullName(event.target.value)} required />
              <fieldset className="position-fieldset setup-positions">
                <legend>Your positions</legend>
                <p className="muted">Check every position you can serve in. Not sure? Leave it blank, and a leader can add it later.</p>
                <PositionPicker positions={setup?.positions ?? []} selected={selected} onChange={setSelected} />
              </fieldset>
            </>
          )}
          <PasswordInput label="New password" id="new-password" autoComplete="new-password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
          <PasswordInput label="Confirm password" id="confirm-password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} required />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={saving}>{saving ? "Saving…" : pending ? "Save and continue" : "Save password"}</button>
        </form>
      ) : (
        <div>
          <p className="notice">This link is invalid or has expired. Request a fresh email link to continue.</p>
          <a className="auth-link" href="/forgot-password">Request a password link</a>
          <a className="auth-link" href="/">Return to the app</a>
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
  const [signedIn, setSignedIn] = useState(false);

  // Opened from the profile, the person is signed in and their email is known.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) return;
      setSignedIn(true);
      setEmail((typed) => typed || (session.user.email ?? ""));
    });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSending(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setSending(false);
    if (resetError) {
      setError(resetError.code === "over_email_send_rate_limit"
        ? "Too many emails were sent recently, so this one was not sent. Try again in an hour."
        : resetError.message);
      return;
    }
    setSent(true);
  }

  return (
    <AuthCard>
      <h1>Forgot password?</h1>
      <p className="muted">We’ll email you a secure link to choose a new password.</p>
      {sent ? (
        <p className="success-message" role="status">If an account exists for {email}, a password reset link is on its way. Open the newest email, and check your spam folder if you don’t see it.</p>
      ) : (
        <form onSubmit={submit}>
          <label htmlFor="recovery-email">Email</label>
          <input id="recovery-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" disabled={sending}>{sending ? "Sending…" : "Send reset link"}</button>
        </form>
      )}
      <a className="auth-link" href="/">{signedIn ? "Back to the app" : "Return to sign in"}</a>
    </AuthCard>
  );
}
