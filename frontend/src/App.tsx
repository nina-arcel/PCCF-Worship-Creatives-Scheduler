import axios from "axios";
import { FormEvent, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ForgotPasswordPage, SetPasswordPage } from "./AccountPages";
import { api, clearSaved } from "./api";
import { MoonIcon, SignOutIcon, SunIcon } from "./icons";
import Members from "./Members";
import MonthCalendar from "./MonthCalendar";
import MyAvailability from "./MyAvailability";
import MySchedule from "./MySchedule";
import NotificationBell from "./NotificationBell";
import ScheduleBuilder from "./ScheduleBuilder";
import Settings from "./Settings";
import TeamAvailability from "./TeamAvailability";
import { isSupabaseConfigured, supabase } from "./supabase";
import { useTheme } from "./theme";

type Profile = {
  full_name: string;
  access_role: "member" | "leader";
};

const memberPages = ["My Schedule", "My Availability", "Month Calendar"];
const leaderPages = [
  "Members",
  "My Schedule",
  "My Availability",
  "Team Availability",
  "Schedule Builder",
  "Month Calendar",
  "Settings",
];

const initials = (name: string) => {
  const words = name.split(/[\s@.]+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((word) => [...(word ?? "")][0] ?? "").join("").toUpperCase();
};

export default function App() {
  const { theme, toggle: toggleTheme } = useTheme();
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
      setError("");
    });
    return () => subscription.unsubscribe();
  }, []);

  // Supabase reports the same session again when a tab regains focus, so only a
  // different person resets the app. Otherwise unsaved answers would be lost.
  const userId = session?.user.id;
  useEffect(() => {
    clearSaved();
    setProfile(null);
    setPage("My Schedule");
    if (!userId) return;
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
          setError("Your sign-in worked, but your account profile is not set up. Ask a leader to check your account.");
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
  }, [userId, profileLoadAttempt]);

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

  const isLeader = profile.access_role === "leader";
  const pages = isLeader ? leaderPages : memberPages;
  const displayName = profile.full_name || session.user.email || "";
  const nextTheme = theme === "dark" ? "light" : "dark";

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="PCCF Scheduler home">PCCF <span>Scheduler</span></a>
        <div className="account">
          <button type="button" className="icon-button" onClick={toggleTheme}
            aria-label={`Switch to ${nextTheme} mode`} title={`Switch to ${nextTheme} mode`}>
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
          </button>
          <NotificationBell onNavigate={setPage} />
          <div className="person">
            <span className="avatar" aria-hidden="true">{initials(displayName)}</span>
            <span className="person-text">
              <strong>{displayName}</strong>
              <span>{isLeader ? "Leader" : "Member"}</span>
            </span>
          </div>
          <button type="button" className="icon-button plain" onClick={signOut} aria-label="Sign out" title="Sign out">
            <SignOutIcon />
          </button>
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
        </nav>
        <main className={page === "Members" || page === "Team Availability" ? "content content-wide" : "content"}>
          {page === "My Schedule" && <MySchedule userId={session.user.id} isLeader={isLeader} onNavigate={setPage} />}
          {page === "My Availability" && <MyAvailability />}
          {page === "Month Calendar" && <MonthCalendar isLeader={isLeader} />}
          {isLeader && page === "Members" && (
            <Members currentUserId={session.user.id} onOwnDetails={(details) => {
              setProfile(details);
              if (details.access_role !== "leader") setPage("My Schedule");
            }} />
          )}
          {isLeader && page === "Team Availability" && <TeamAvailability onNavigate={setPage} />}
          {isLeader && page === "Schedule Builder" && <ScheduleBuilder />}
          {isLeader && page === "Settings" && <Settings />}
        </main>
      </div>
    </div>
  );
}
