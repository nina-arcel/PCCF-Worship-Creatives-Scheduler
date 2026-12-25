import { FormEvent, useState } from "react";
import { api } from "./api";
import { useAction, useLoad } from "./lib";
import { ConfirmButton, Messages, PageHeading } from "./ui";

type Rule = { key: string; action: "allow" | "warn" | "block" };
type Ministry = { id: string; name: string };
type Position = { id: string; name: string; ministry_id: string; role_tag: string | null };

const ruleNames: Record<string, string> = {
  instrument_mixer: "Instrument plus Mixer",
  singer_message_coordinator: "Singer plus Message (Canva) or Program Coordinator",
  other_two_roles: "Any other two roles in one service",
  two_instruments: "Two instruments in one service",
  two_singing_parts: "Two singing parts in one service",
};

function PositionLine({ position, onChanged }: { position: Position; onChanged: () => void }) {
  const [name, setName] = useState(position.name);
  const { busy, error, run } = useAction();
  const change = (action: () => Promise<unknown>) => void run(async () => {
    await action();
    onChanged();
  });
  return (
    <li>
      <form className="inline-form" onSubmit={(event) => { event.preventDefault(); change(() => api.put(`/positions/${position.id}`, { name })); }}>
        <input aria-label={`Name of ${position.name}`} value={name} required maxLength={120} onChange={(event) => setName(event.target.value)} />
        {name !== position.name && <button type="submit" disabled={busy}>Save</button>}
        {position.role_tag ? <span className="required-position">Required</span> : (
          <ConfirmButton disabled={busy} question={`Delete ${position.name}?`} onConfirm={() => change(() => api.delete(`/positions/${position.id}`))}>Delete</ConfirmButton>
        )}
      </form>
      <Messages error={error} />
    </li>
  );
}

function AddPosition({ ministry, onChanged }: { ministry: Ministry; onChanged: () => void }) {
  const [name, setName] = useState("");
  const { busy, error, run } = useAction();
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.post("/positions", { name, ministry_id: ministry.id });
      setName("");
      onChanged();
    });
  }
  return (
    <>
      <form className="inline-form" onSubmit={submit}>
        <input aria-label={`New ${ministry.name} position`} placeholder="New position" value={name} required maxLength={120} onChange={(event) => setName(event.target.value)} />
        <button type="submit" disabled={busy}>Add</button>
      </form>
      <Messages error={error} />
    </>
  );
}

export default function Settings() {
  const rules = useLoad<Rule[]>("/rules");
  const ministries = useLoad<Ministry[]>("/positions/ministries");
  const positions = useLoad<Position[]>("/positions");
  const action = useAction();
  const email = useAction();
  const setup = useLoad<{ problems: string[]; pending: string[] }>("/notifications/status");
  return (
    <section className="screen">
      <PageHeading eyebrow="LEADER SPACE" title="Settings" />
      <Messages error={rules.error || ministries.error || positions.error || action.error} success={action.success} />
      <section className="panel">
        <h2>Assignment rules</h2>
        <p className="muted">What happens when a leader gives someone a role. Warnings about two roles need a reason.</p>
        <ul className="plain-list">
          {rules.data?.filter(({ key }) => key in ruleNames).map((rule) => (
            <li className="answer answer-main" key={rule.key}>
              <label htmlFor={`rule-${rule.key}`}>{ruleNames[rule.key]}</label>
              <select id={`rule-${rule.key}`} value={rule.action} disabled={action.busy} onChange={(event) => void action.run(async () => {
                await api.put(`/rules/${rule.key}`, { action: event.target.value });
                rules.reload();
              }, "Rule saved.")}>
                <option value="allow">Allow</option>
                <option value="warn">Warn</option>
                <option value="block">Block</option>
              </select>
            </li>
          ))}
        </ul>
      </section>
      <section className="panel">
        <h2>Email notifications</h2>
        {!setup.data && !setup.error && <p role="status">Checking the email setup…</p>}
        <Messages error={setup.error} />
        {setup.data && (setup.data.problems.length > 0 ? (
          <div className="notice">
            <strong>Fix these, then redeploy in Vercel:</strong>
            <ul>{setup.data.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </div>
        ) : <p>All email settings are filled in. Send yourself a test to check that they work.</p>)}
        {setup.data && setup.data.pending.length > 0 && (
          <p className="muted">Not emailed about new dates, schedules or reminders until they accept their invitation: {setup.data.pending.join(", ")}</p>
        )}
        <button type="button" className="secondary-button" disabled={email.busy}
          onClick={() => void email.run(() => api.post("/notifications/test"), "Test email sent. Check your inbox and spam folder.")}>
          {email.busy ? "Sending…" : "Send a test email"}
        </button>
        <Messages error={email.error} success={email.success} />
      </section>
      {ministries.data?.map((ministry) => (
        <section className="panel" key={ministry.id}>
          <h2>{ministry.name} positions</h2>
          {positions.data?.some((position) => position.ministry_id === ministry.id && position.role_tag) && (
            <p className="muted">Required positions are used by the assignment rules or schedule copying. You can rename them, but not delete them.</p>
          )}
          <ul className="plain-list">
            {positions.data?.filter((position) => position.ministry_id === ministry.id).map((position) => (
              <PositionLine key={`${position.id}-${position.name}`} position={position} onChanged={positions.reload} />
            ))}
          </ul>
          <AddPosition ministry={ministry} onChanged={positions.reload} />
        </section>
      ))}
    </section>
  );
}
