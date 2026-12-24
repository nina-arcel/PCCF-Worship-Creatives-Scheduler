import axios from "axios";
import { FormEvent, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ForgotPasswordPage, SetPasswordPage } from "./AccountPages";
import { api } from "./api";
import Members from "./Members";
import { isSupabaseConfigured, supabase } from "./supabase";

type Profile = {
  full_name: string;
  access_role: "member" | "leader";
  is_coordinator: boolean;
};

const memberPages = ["My Schedule", "My Availability"];
const leaderPages = [
  ...memberPages,
  "Team Availability",
  "Schedule Builder",
  "Month Calendar",
  "Members",
];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [page, setPage] = useState("My Schedule");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      setSession(currentSession);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      setProfile(null);
      setError("");
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setError("");
    api
      .get<Profile>("/me")
      .then(({ data }) => {
        if (active) setProfile(data);
      })
      .catch((loadError: unknown) => {
        if (!active) return;
        if (axios.isAxiosError(loadError) && loadError.response?.status === 403) {
          setError("Your sign-in worked, but your account profile is not set up. Ask a coordinator to check your account.");
          return;
        }
        if (axios.isAxiosError(loadError) && loadError.response?.status === 401) {
          setError("Your session could not be verified. Sign out and sign in again.");
          return;
        }
        setError("We couldn't load your account. Check your connection and try again.");
      });
    return () => {
      active = false;
    };
  }, [session, profileLoadAttempt]);

  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/set-password") return <SetPasswordPage />;
  if (path === "/reset-password") return <SetPasswordPage recovery />;
  if (path === "/forgot-password") return <ForgotPasswordPage />;

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) setError(signInError.message);
  }

  async function signOut() {
    await supabase.auth.signOut();
  }

  if (!session) {
    return (
      <main className="sign-in">
        <section className="sign-in-card">
          <div className="brand-mark" aria-hidden="true">P</div>
          <p className="eyebrow">PCCF WORSHIP & CREATIVES</p>
          <h1>Welcome back</h1>
          <p className="muted">Sign in to see your team schedule.</p>
          {!isSupabaseConfigured && (
            <p className="notice">Add your Supabase URL and anon key to `frontend/.env.local` to enable sign-in.</p>
          )}
          <form onSubmit={signIn}>
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <label htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" disabled={!isSupabaseConfigured}>Sign in</button>
            <a className="auth-link" href="/forgot-password">Forgot password?</a>
          </form>
        </section>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="loading">
        {error ? (
          <div className="account-load-error" role="alert">
            <p>{error}</p>
            <button className="retry-button" onClick={() => setProfileLoadAttempt((attempt) => attempt + 1)}>
              Try again
            </button>
            <button className="text-button" onClick={signOut}>Sign out</button>
          </div>
        ) : <span role="status">Loading your account…</span>}
      </main>
    );
  }

  const pages = profile.access_role === "leader" ? leaderPages : memberPages;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="PCCF Scheduler home">PCCF <span>Scheduler</span></a>
        <div className="account">
          <span>{profile.full_name || session.user.email}</span>
          <button className="text-button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <div className="layout">
        <nav className="navigation" aria-label="Main navigation">
          <p className="eyebrow">YOUR TEAM</p>
          {pages.map((name) => (
            <button key={name} className={page === name ? "nav-link active" : "nav-link"} onClick={() => setPage(name)}>
              {name}
            </button>
          ))}
          {profile.is_coordinator && <p className="coordinator-tag">Month coordinator</p>}
        </nav>
        <main className={page === "Members" ? "content content-wide" : "content"}>
          {page === "Members" && profile.access_role === "leader" ? (
            <Members currentUserId={session.user.id} />
          ) : (
            <>
              <p className="eyebrow">{profile.access_role === "leader" ? "LEADER SPACE" : "MEMBER SPACE"}</p>
              <h1>{page}</h1>
              <section className="empty-state">
                <div className="empty-icon" aria-hidden="true">✦</div>
                <h2>{page} is coming soon</h2>
                <p>This space is ready for your team. Scheduling tools will appear here as they become available.</p>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
