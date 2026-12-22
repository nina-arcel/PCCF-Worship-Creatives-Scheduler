import { FormEvent, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { api } from "./api";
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
];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [page, setPage] = useState("My Schedule");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      setSession(currentSession);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      setProfile(null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session) return;
    api
      .get<Profile>("/me")
      .then(({ data }) => setProfile(data))
      .catch(() => setError("We couldn't load your account. Please try again."));
  }, [session]);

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
          </form>
        </section>
      </main>
    );
  }

  if (!profile) {
    return <main className="loading" role="status">{error || "Loading your account…"}</main>;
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
        <main className="content">
          <p className="eyebrow">{profile.access_role === "leader" ? "LEADER SPACE" : "MEMBER SPACE"}</p>
          <h1>{page}</h1>
          <section className="empty-state">
            <div className="empty-icon" aria-hidden="true">✦</div>
            <h2>{page} is coming soon</h2>
            <p>This space is ready for your team. Scheduling tools will appear here as they become available.</p>
          </section>
        </main>
      </div>
    </div>
  );
}
