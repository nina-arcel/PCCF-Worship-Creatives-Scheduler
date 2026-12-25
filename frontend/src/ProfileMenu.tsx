import { FormEvent, useRef, useState } from "react";
import { api } from "./api";
import { Avatar, avatars } from "./avatars";
import { useAction } from "./lib";
import { supabase } from "./supabase";
import { Messages } from "./ui";

type Details = { full_name: string; avatar_icon: string | null };

function DetailsForm({ details, email, onSaved }: { details: Details; email: string; onSaved: (details: Details) => void }) {
  const [name, setName] = useState(details.full_name);
  const [icon, setIcon] = useState(details.avatar_icon);
  const { busy, error, success, run } = useAction();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const saved = { full_name: name.trim(), avatar_icon: icon };
      await api.put("/me", saved);
      onSaved(saved);
    }, "Your profile was saved.");
  }

  return (
    <form onSubmit={submit}>
      <div className="person">
        <Avatar name={name || email} icon={icon} />
        <span className="muted">{email}</span>
      </div>
      <label htmlFor="profile-name">Full name</label>
      <input id="profile-name" autoComplete="name" maxLength={120} required value={name} onChange={(event) => setName(event.target.value)} />
      <fieldset className="avatar-choices">
        <legend>Profile icon</legend>
        <button type="button" aria-pressed={icon === null} onClick={() => setIcon(null)}>
          <Avatar name={name || email} icon={null} />Initials
        </button>
        {Object.entries(avatars).map(([key, { label }]) => (
          <button type="button" key={key} aria-pressed={icon === key} onClick={() => setIcon(key)}>
            <Avatar name="" icon={key} />{label}
          </button>
        ))}
      </fieldset>
      <Messages error={error} success={success} />
      <button type="submit" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  );
}

function PasswordForm({ email }: { email: string }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function change() {
    if (password !== confirmation) return "The new passwords do not match.";
    // Someone else holding an unlocked phone must not be able to take the account.
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: current });
    if (signInError) {
      return signInError.code === "invalid_credentials" ? "Your current password is not correct." : signInError.message;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    return updateError?.message ?? "";
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSaved(false);
    setError("");
    const problem = await change();
    setBusy(false);
    setError(problem);
    if (problem) return;
    setCurrent("");
    setPassword("");
    setConfirmation("");
    setSaved(true);
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <h3>Change password</h3>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <label htmlFor="current-password">Current password</label>
      <input id="current-password" type="password" autoComplete="current-password" required value={current} onChange={(event) => setCurrent(event.target.value)} />
      <label htmlFor="new-password">New password</label>
      <input id="new-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} />
      <label htmlFor="repeat-password">Confirm new password</label>
      <input id="repeat-password" type="password" autoComplete="new-password" minLength={8} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
      <Messages error={error} success={saved ? "Your password was changed." : ""} />
      <button type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      <a className="auth-link" href="/forgot-password">Forgot your current password?</a>
    </form>
  );
}

/** The signed-in person's name and icon in the header; opens their profile. */
export default function ProfileMenu({ details, email, role, onSaved }: {
  details: Details; email: string; role: string; onSaved: (details: Details) => void;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement | null>(null);
  const name = details.full_name || email;
  return (
    <>
      <button type="button" className="person person-button" aria-haspopup="dialog" title="Your profile"
        aria-label={`Your profile: ${name}, ${role}`} onClick={() => setOpen(true)}>
        <Avatar name={name} icon={details.avatar_icon} />
        <span className="person-text">
          <strong>{name}</strong>
          <span>{role}</span>
        </span>
      </button>
      {open && (
        <dialog className="profile" aria-labelledby="profile-title" onClose={() => setOpen(false)}
          ref={(element) => {
            dialog.current = element;
            if (element && !element.open) element.showModal();
          }}>
          <div className="row spread">
            <h2 id="profile-title">Your profile</h2>
            <button type="button" className="text-button" onClick={() => dialog.current?.close()}>Close</button>
          </div>
          <DetailsForm details={details} email={email} onSaved={onSaved} />
          <PasswordForm email={email} />
        </dialog>
      )}
    </>
  );
}
