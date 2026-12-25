import { useState } from "react";
import { api } from "./api";
import { formatDate, formatMoment, serviceTitle, useAction, useLoad, useMonths, type Month, type Service } from "./lib";
import { ConfirmButton, CopyButton, Empty, loadSummary, Messages, MonthPicker, PageHeading, StageBar } from "./ui";

type Check = { action: "allow" | "warn" | "block"; messages: string[]; needs_reason: boolean };
type Position = { id: string; name: string; ministry_id: string; ministry_name: string };
type Assignment = {
  id: string; service_id: string; position_id: string; member_id: string; override_reason: string | null;
  status: "assigned" | "confirmed" | "needs_replacement" | "replaced"; replaced_by: string | null;
};
type SlotRequest = {
  id: string; service_id: string; position_id: string; member_id: string; assignment_id: string | null;
  status: "pending" | "accepted" | "declined"; volunteered: boolean; override_reason: string | null; check: Check;
};
type Builder = {
  month: Month;
  services: (Service & { issues: string[] })[];
  positions: Position[];
  members: { id: string; full_name: string }[];
  assignments: Assignment[];
  requests: SlotRequest[];
};
type Candidate = Check & {
  member_id: string; full_name: string; times_serving: number; other_roles: string[];
  group: "available" | "available_serving" | "no_response" | "not_available";
};

const groupNames: Record<Candidate["group"], string> = {
  available: "Available",
  available_serving: "Available, already serving",
  no_response: "No availability sent yet (ask first)",
  not_available: "Marked not available (ask first)",
};
const statusNames = {
  assigned: "Assigned", confirmed: "Confirmed", needs_replacement: "Needs replacement", replaced: "Replaced",
};

/** Choosing a member for a position, either assigning directly or asking first. */
function CandidatePanel({ service, position, replacing, onDone, onClose }: {
  service: Service; position: Position; replacing: Assignment | null; onDone: () => void; onClose: () => void;
}) {
  const { data, error } = useLoad<Candidate[]>(`/assignments/candidates?service_id=${service.id}&position_id=${position.id}`, { fresh: true });
  const [asked, setAsked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const action = useAction();
  const candidates = data ?? [];
  const reasonMissing = (candidate: Candidate) => candidate.needs_reason && !reason.trim();
  const submit = (request: () => Promise<unknown>) => void action.run(async () => {
    await request();
    onDone();
  });
  const slot = { service_id: service.id, position_id: position.id, override_reason: reason };

  return (
    <div className="candidates">
      <div className="row spread">
        <strong>{replacing ? "Find a replacement" : "Choose a member"} for {position.name}</strong>
        <button type="button" className="text-button" onClick={onClose}>Close</button>
      </div>
      <Messages error={error || action.error} />
      {!data && !error && <p role="status">Loading members…</p>}
      {data?.length === 0 && <p className="muted">No member holds this position yet. Add it in Members.</p>}
      {candidates.some(({ group }) => group === "no_response") && (
        <p className="muted">Members can be assigned once their availability is saved. You can ask them here, or enter their answer in Team Availability.</p>
      )}
      {candidates.some((candidate) => candidate.needs_reason) && (
        <label>
          Reason for giving someone two roles
          <input value={reason} maxLength={500} placeholder="Required for members with a warning" onChange={(event) => setReason(event.target.value)} />
        </label>
      )}
      {(Object.keys(groupNames) as Candidate["group"][]).map((group) => {
        const inGroup = candidates.filter((candidate) => candidate.group === group);
        if (inGroup.length === 0) return null;
        return (
          <div key={group} className={`candidate-group ${group}`}>
            <h4>{groupNames[group]}</h4>
            <ul className="plain-list">
              {inGroup.map((candidate) => {
                const blocked = candidate.action === "block";
                return (
                  <li className="candidate" key={candidate.member_id}>
                    <label>
                      <input type="checkbox" disabled={blocked} checked={asked.includes(candidate.member_id)}
                        onChange={(event) => setAsked((current) => event.target.checked
                          ? [...current, candidate.member_id]
                          : current.filter((id) => id !== candidate.member_id))} />
                      <span>
                        {candidate.full_name}
                        <span className="muted"> · serving {candidate.times_serving}× this month{candidate.other_roles.length > 0 && ` · ${candidate.other_roles.join(", ")} here`}</span>
                        {candidate.messages.map((message) => <span key={message} className={blocked ? "error" : "warning"}>{message}</span>)}
                      </span>
                    </label>
                    {(group === "available" || group === "available_serving") && (
                      <button type="button" className="secondary-button" disabled={blocked || action.busy || reasonMissing(candidate)}
                        onClick={() => submit(() => api.post("/assignments", {
                          ...slot, member_id: candidate.member_id, replaces_assignment_id: replacing?.id,
                        }))}>Assign</button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
      {candidates.length > 0 && (
        <button type="button" className="secondary-button"
          disabled={asked.length === 0 || action.busy || candidates.some((candidate) => asked.includes(candidate.member_id) && reasonMissing(candidate))}
          onClick={() => submit(() => api.post("/requests", { ...slot, member_ids: asked, assignment_id: replacing?.id }))}>
          Ask selected{asked.length > 0 && ` (${asked.length})`}
        </button>
      )}
    </div>
  );
}

function RequestLine({ request, name, editable, onDone }: {
  request: SlotRequest; name: string; editable: boolean; onDone: () => void;
}) {
  const [reason, setReason] = useState(request.override_reason ?? "");
  const { busy, error, run } = useAction();
  const post = (path: string, body = {}) => void run(async () => {
    await api.post(`/requests/${request.id}/${path}`, body);
    onDone();
  });
  if (request.status === "declined") return <li className="muted">{name} declined</li>;
  const accepted = request.status === "accepted";
  return (
    <li className="request">
      <span>{name} {accepted ? (request.volunteered ? "volunteered" : "accepted") : "was asked, no answer yet"}</span>
      {accepted && request.check.messages.map((message) => <span key={message} className="warning">{message}</span>)}
      {accepted && request.check.needs_reason && editable && (
        <input aria-label="Reason for giving two roles" placeholder="Reason for giving two roles" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      )}
      {editable && (
        <span className="row">
          {accepted && (
            <button type="button" className="secondary-button" onClick={() => post("confirm", { override_reason: reason })}
              disabled={busy || request.check.action === "block" || (request.check.needs_reason && !reason.trim())}>Confirm</button>
          )}
          <button type="button" className="text-button" disabled={busy} onClick={() => post("cancel")}>Cancel request</button>
        </span>
      )}
      <Messages error={error} />
    </li>
  );
}

function ServiceEditor({ data, service, onChanged }: {
  data: Builder; service: Builder["services"][number]; onChanged: () => void;
}) {
  const [open, setOpen] = useState<{ position: string; replacing: Assignment | null } | null>(null);
  const { busy, error, run } = useAction();
  const editable = data.month.stage !== "closed";
  const assignable = editable && data.month.stage !== "collecting";
  const published = data.month.stage === "published";
  const nameOf = (id: string) => data.members.find((member) => member.id === id)?.full_name ?? "Unknown";
  const change = (action: () => Promise<unknown>) => void run(async () => {
    await action();
    onChanged();
  });
  const done = () => {
    setOpen(null);
    onChanged();
  };
  const ministries = [...new Map(data.positions.map((position) => [position.ministry_id, position.ministry_name]))];

  return (
    <div className="service-editor">
      <div className="row spread">
        <div>
          <h2>{formatDate(service.date)} · {serviceTitle(service)}</h2>
          <p className="muted">{service.practice_at ? `Practice: ${formatMoment(service.practice_at)}` : "Practice not set"}</p>
        </div>
        {(published || !editable) && <CopyButton load={() => loadSummary("services", service.id)}>Copy schedule</CopyButton>}
      </div>
      <Messages error={error} />
      {service.issues.length > 0 && (
        <ul className="issues">{service.issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
      )}
      {ministries.map(([ministryId, ministry]) => (
        <section className="panel" key={ministryId}>
          <h3>{ministry}</h3>
          <ul className="plain-list">
            {data.positions.filter((position) => position.ministry_id === ministryId).map((position) => {
              const here = data.assignments.filter((item) => item.service_id === service.id && item.position_id === position.id);
              const current = here.filter(({ status }) => status !== "replaced");
              const replaced = here.filter(({ status }) => status === "replaced");
              const requests = data.requests.filter((item) => item.service_id === service.id && item.position_id === position.id);
              return (
                <li className="slot" key={position.id}>
                  <div className="row spread">
                    <strong>{position.name}</strong>
                    {assignable && (
                      <button type="button" className="text-button" onClick={() => setOpen({ position: position.id, replacing: null })}>
                        {current.length ? "Add another" : "Assign"}
                      </button>
                    )}
                  </div>
                  {current.length === 0 && <span className="muted">Unfilled</span>}
                  {current.map((assignment) => (
                    <div className="row assigned" key={assignment.id}>
                      <span>{nameOf(assignment.member_id)}</span>
                      <span className={`status ${assignment.status}`}>{statusNames[assignment.status]}</span>
                      {assignable && assignment.status === "needs_replacement" && (
                        <button type="button" className="secondary-button" onClick={() => setOpen({ position: position.id, replacing: assignment })}>Find replacement</button>
                      )}
                      {published && assignment.status !== "needs_replacement" && (
                        <button type="button" className="text-button" disabled={busy}
                          onClick={() => change(() => api.post(`/assignments/${assignment.id}/not-available`, {}))}>Can't serve</button>
                      )}
                      {editable && (
                        <ConfirmButton disabled={busy} question={`Remove ${nameOf(assignment.member_id)}?`}
                          onConfirm={() => change(() => api.delete(`/assignments/${assignment.id}`))}>Remove</ConfirmButton>
                      )}
                    </div>
                  ))}
                  {replaced.map((assignment) => (
                    <span className="muted" key={assignment.id}>
                      {nameOf(assignment.member_id)} was replaced{assignment.replaced_by && ` by ${nameOf(assignment.replaced_by)}`}
                    </span>
                  ))}
                  {requests.length > 0 && (
                    <ul className="plain-list">
                      {requests.map((request) => <RequestLine key={request.id} request={request} name={nameOf(request.member_id)} editable={assignable} onDone={onChanged} />)}
                    </ul>
                  )}
                  {open?.position === position.id && (
                    <CandidatePanel key={open.replacing?.id ?? "new"} service={service} position={position} replacing={open.replacing} onDone={done} onClose={() => setOpen(null)} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BuilderMonth({ month, onMonthChanged }: { month: Month; onMonthChanged: () => void }) {
  const { data, error, reload } = useLoad<Builder>(`/assignments/builder?month_id=${month.id}`);
  const [serviceId, setServiceId] = useState("");
  if (error) return <Messages error={error} />;
  if (!data) return <p role="status">Loading the schedule…</p>;
  const service = data.services.find(({ id }) => id === serviceId) ?? data.services[0];
  const filled = (id: string) => new Set(data.assignments
    .filter((item) => item.service_id === id && (item.status === "assigned" || item.status === "confirmed"))
    .map((item) => item.position_id)).size;
  const unfilled = data.services.reduce((total, { id }) => total + data.positions.length - filled(id), 0);
  const issues = data.services.reduce((total, item) => total + item.issues.length, 0);
  return (
    <>
      <StageBar month={data.month} onChanged={() => { reload(); onMonthChanged(); }}
        publishNote={`${unfilled} unfilled position${unfilled === 1 ? "" : "s"} and ${issues} conflict${issues === 1 ? "" : "s"} across the month.`} />
      {data.month.stage === "collecting" && <p className="notice">Members are still sending their availability. Select Start scheduling when you are ready to assign roles. Members can still answer after that.</p>}
      {data.services.length === 0 && <Empty title="No dates in this month">Add services or events in Month Calendar.</Empty>}
      <div className="service-tabs" role="group" aria-label="Choose a date">
        {data.services.map((item) => (
          <button type="button" key={item.id} aria-pressed={item.id === service?.id} onClick={() => setServiceId(item.id)}>
            <strong>{formatDate(item.date)}{item.session && ` ${item.session}`}</strong>
            <span>{item.name}</span>
            <span>{filled(item.id)}/{data.positions.length} filled{item.issues.length > 0 && ` · ${item.issues.length} ⚠`}</span>
          </button>
        ))}
      </div>
      {service && <ServiceEditor key={service.id} data={data} service={service} onChanged={reload} />}
    </>
  );
}

export default function ScheduleBuilder() {
  const { months, month, loading, error, select, reload } = useMonths(undefined, "scheduling");
  return (
    <section className="screen">
      <PageHeading eyebrow="LEADER SPACE" title="Schedule Builder">
        <MonthPicker months={months} month={month} onSelect={select} />
      </PageHeading>
      <Messages error={error} />
      {loading && <p role="status">Loading…</p>}
      {!loading && !error && !month && <Empty title="No months yet">Open a month in Month Calendar first.</Empty>}
      {month && <BuilderMonth key={month.id} month={month} onMonthChanged={reload} />}
    </section>
  );
}
