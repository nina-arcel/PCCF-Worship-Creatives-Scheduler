import { useState, type InputHTMLAttributes } from "react";
import { EyeIcon, EyeOffIcon } from "./icons";

/** A password field with a button to show or hide what is typed. */
export default function PasswordInput({ label, ...input }: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [shown, setShown] = useState(false);
  const action = `${shown ? "Hide" : "Show"} ${label.toLowerCase()}`;
  return (
    <>
      <label htmlFor={input.id}>{label}</label>
      <div className="password-input">
        <input {...input} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        <button type="button" aria-label={action} title={action} onClick={() => setShown((current) => !current)}>
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </button>
      </div>
    </>
  );
}
