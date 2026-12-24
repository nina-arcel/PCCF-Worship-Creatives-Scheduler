import { useState } from "react";
import type { ReactNode } from "react";
import { api } from "./api";
import { apiError, monthName, useAction, type Month, type Stage } from "./lib";

export function PageHeading({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="members-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}

export function Messages({ error, success }: { error?: string; success?: string }) {
  return (
    <>
      {success && <p className="success-message" role="status">{success}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="members-empty"><h2>{title}</h2><p>{children}</p></div>;
}

export function MonthPicker({ months, month, onSelect }: {
  months: Month[]; month: Month | null; onSelect: (id: string) => void;
}) {
  if (!month) return null;
  return (
    <label className="month-picker">
      Month
      <select value={month.id} onChange={(event) => onSelect(event.target.value)}>
        {months.map((item) => <option key={item.id} value={item.id}>{monthName(item)}</option>)}
      </select>
    </label>
  );
}

/** Asks for a second tap before doing something that is hard to undo. */
export function ConfirmButton({ children, question, onConfirm, disabled, className = "text-button danger" }: {
  children: ReactNode; question: string; onConfirm: () => void; disabled?: boolean; className?: string;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>{children}</button>;
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span>{question}</span>
      <button type="button" className="secondary-button" disabled={disabled} onClick={() => { setAsking(false); onConfirm(); }}>Yes</button>
      <button type="button" className="text-button" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

/** Copies text, showing it for manual copying where the browser refuses. */
export function CopyButton({ load, children }: { load: () => Promise<string>; children: ReactNode }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [manual, setManual] = useState("");

  async function copy() {
    setStatus("");
    setError("");
    setManual("");
    const pending = load();
    try {
      // Safari only allows copying during the tap, so it is given the promise.
      await navigator.clipboard.write([new ClipboardItem({
        "text/plain": pending.then((text) => new Blob([text], { type: "text/plain" })),
      })]);
      setStatus("Copied");
    } catch {
      try {
        setManual(await pending);
      } catch (loadError) {
        setError(apiError(loadError));
      }
    }
  }

  return (
    <span className="copy">
      <button type="button" className="secondary-button" onClick={() => void copy()}>{children}</button>
      {status && <span className="copy-status" role="status">{status}</span>}
      {error && <span className="error" role="alert">{error}</span>}
      {manual && (
        <label className="copy-manual">
          Select and copy this text
          <textarea readOnly rows={12} value={manual} onFocus={(event) => event.target.select()} />
        </label>
      )}
    </span>
  );
}

const timeZone = () => encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone);
export const loadSummary = async (scope: "months" | "services", id: string) =>
  (await api.get<{ text: string }>(`/schedule/${scope}/${id}/summary?tz=${timeZone()}`)).data.text;

export const stageNames: Record<Stage, string> = {
  collecting: "Collecting availability",
  scheduling: "Scheduling",
  published: "Published",
  closed: "Closed",
};

/** Where a month is in its cycle, and the leader's next step. */
export function StageBar({ month, onChanged, publishNote }: {
  month: Month; onChanged: () => void; publishNote?: string;
}) {
  const { busy, error, run } = useAction();
  const update = (path: string, body: unknown) => void run(async () => {
    await api.patch(`/months/${month.id}${path}`, body);
    onChanged();
  });
  const stage = (next: Stage) => update("/stage", { stage: next });
  return (
    <section className="panel stage-bar">
      <ol className="stages">
        {(Object.keys(stageNames) as Stage[]).map((name) => (
          <li key={name} aria-current={name === month.stage ? "step" : undefined}>{stageNames[name]}</li>
        ))}
      </ol>
      {!month.dates_published && <p className="notice">Members can't see this month yet. Check the dates, then publish them so members can answer.</p>}
      <div className="row">
        {!month.dates_published && (
          <button type="button" className="primary-button" disabled={busy} onClick={() => update("", { dates_published: true })}>Publish dates to members</button>
        )}
        {month.stage === "collecting" && month.dates_published && (
          <button type="button" className="primary-button" disabled={busy} onClick={() => stage("scheduling")}>Start scheduling</button>
        )}
        {month.stage === "scheduling" && (
          <>
            <ConfirmButton className="primary-button" disabled={busy} onConfirm={() => stage("published")}
              question={`${publishNote ? `${publishNote} ` : ""}Publish assignments to all members?`}>Publish schedule</ConfirmButton>
            <button type="button" className="text-button" disabled={busy} onClick={() => stage("collecting")}>Back to collecting</button>
          </>
        )}
        {month.stage === "published" && (
          <>
            <ConfirmButton className="secondary-button" disabled={busy} onConfirm={() => stage("closed")}
              question="Members will no longer see this month. Close it?">Close month</ConfirmButton>
            <ConfirmButton className="text-button" disabled={busy} onConfirm={() => stage("scheduling")}
              question="This hides the assignments from members. Unpublish?">Unpublish</ConfirmButton>
          </>
        )}
        {month.stage === "closed" && (
          <button type="button" className="text-button" disabled={busy} onClick={() => stage("published")}>Reopen month</button>
        )}
      </div>
      <Messages error={error} />
    </section>
  );
}
