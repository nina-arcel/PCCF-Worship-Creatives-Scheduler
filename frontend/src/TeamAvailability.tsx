import { useState } from "react";
import { api } from "./api";
import AvailabilityForm from "./AvailabilityForm";
import LeaderAttention from "./LeaderAttention";
import {
  formatDate, formatMoment, isPast, monthName, serviceTitle, useAction, useLoad, useMonths, type Month, type TeamAvailabilityData,
} from "./lib";
import { CopyButton, Empty, Messages, MonthPicker, PageHeading } from "./ui";

const marks = { available: "✓", not_available: "✕" };
const names = { available: "Available", not_available: "Not available" };

function TeamMonth({ month }: { month: Month }) {
  const { data, stale, error, reload } = useLoad<TeamAvailabilityData>(`/availability/team?month_id=${month.id}`);
  const [editingId, setEditingId] = useState("");
  const reminding = useAction();
  const [reminded, setReminded] = useState(0);
  if (error) return <Messages error={error} />;
  if (!data) return <p role="status">Loading answers…</p>;

  const { services, answers } = data;
  const nameOf = (id: string) => data.members.find((member) => member.id === id)?.full_name || "Unknown";
  const byCell = new Map(answers.map((answer) => [`${answer.member_id}/${answer.service_id}`, answer]));
  const responded = new Set(answers.map(({ member_id: id }) => id));
  const members = data.members.filter(({ id, email }) => email || responded.has(id));
  const missing = members.filter(({ id }) => !responded.has(id));
  const deadline = month.availability_deadline;
  const overdue = isPast(deadline);
  // Late means the member's first answer for the month came after the deadline.
  const late = new Set(members.filter(({ id }) => {
    const sent = answers.flatMap((answer) => answer.member_id === id && answer.created_at ? [Date.parse(answer.created_at)] : []);
    return deadline !== null && sent.length > 0 && Math.min(...sent) > Date.parse(deadline);
  }).map(({ id }) => id));
  const editing = members.find(({ id }) => id === editingId);
  const notes = answers.filter(({ note, entered_by: by, member_id: id }) => note || by !== id);
  const closed = month.stage === "closed";

  const reminder = [
    `Hi team! Please submit your availability for ${monthName(month)} in the PCCF Scheduler${deadline ? (overdue ? `. The deadline was ${formatMoment(deadline)}` : ` by ${formatMoment(deadline)}`) : ""}.`,
    `Still waiting for: ${missing.map(({ full_name: name, email }) => name || email).join(", ")}`,
    window.location.origin,
  ].join("\n");

  if (editing && stale) return <p role="status">Loading answers…</p>;
  if (editing) {
    return (
      <>
        <div className="row">
          <button type="button" className="text-button" onClick={() => setEditingId("")}>← Back to the team</button>
        </div>
        <h2>Availability for {editing.full_name}</h2>
        <p className="muted">Your name is recorded on any answer you change.</p>
        <AvailabilityForm key={editing.id} month={month} saveUrl={`/availability/members/${editing.id}`} onSaved={reload} data={{
          services,
          answers: answers.filter(({ member_id: id }) => id === editing.id),
          practice: data.practice.filter(({ member_id: id }) => id === editing.id),
          event_practice: data.event_practice.filter(({ member_id: id }) => id === editing.id),
        }} />
      </>
    );
  }

  return (
    <>
      <section className="panel">
        <h2>{responded.size} of {members.length} responded</h2>
        {deadline && <p className="muted">Deadline: {formatMoment(deadline)}{overdue && " (passed)"}</p>}
        {missing.length > 0 && (
          <>
            <p>{overdue ? "Overdue, can't be assigned yet" : "No response yet"}: {missing.map(({ full_name: name, email }) => name || email).join(", ")}</p>
            {!closed && (
              <div className="row">
                {month.dates_published && (
                  <button type="button" className="primary-button" disabled={reminding.busy} onClick={() => void reminding.run(async () => {
                    const { data: result } = await api.post<{ sent: number }>("/notifications/remind", { month_id: month.id });
                    setReminded(result.sent);
                  }, "sent")}>{reminding.busy ? "Sending…" : "Email a reminder"}</button>
                )}
                <CopyButton load={async () => reminder}>Copy reminder message</CopyButton>
              </div>
            )}
            <Messages error={reminding.error} success={reminding.success && `Reminder emailed to ${reminded} member${reminded === 1 ? "" : "s"}. Members who haven't accepted their invitation are skipped.`} />
          </>
        )}
      </section>
      <p className="muted">✓ available · ✕ not available · – no response.{!closed && " Select a name to enter answers for them."}</p>
      <div className="members-table-wrap">
        <table className="members-table grid-table">
          <thead>
            <tr>
              <th scope="col">Member</th>
              {services.map((service) => (
                <th scope="col" key={service.id} title={serviceTitle(service)}>
                  {formatDate(service.date)}{service.session && ` ${service.session}`}
                  {service.kind === "event" && <span className="event-name">{service.name}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id}>
                <th scope="row">
                  {closed || !member.email ? member.full_name : (
                    <button type="button" className="text-button" onClick={() => setEditingId(member.id)}>{member.full_name || member.email}</button>
                  )}
                  {late.has(member.id) && <span className="status late">Late</span>}
                </th>
                {services.map((service) => {
                  const answer = byCell.get(`${member.id}/${service.id}`);
                  return (
                    <td key={service.id} className={answer?.status ?? ""} title={answer?.note ?? undefined}>
                      <span aria-label={answer ? names[answer.status] : "No response"}>{answer ? marks[answer.status] : "–"}</span>
                      {answer?.note && <span aria-label="has a note">*</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Available</th>
              {services.map(({ id }) => <td key={id}>{answers.filter((answer) => answer.service_id === id && answer.status === "available").length}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
      {notes.length > 0 && (
        <section className="panel">
          <h2>Notes</h2>
          <ul className="plain-list">
            {notes.map((answer) => {
              const service = services.find(({ id }) => id === answer.service_id);
              return (
                <li key={`${answer.member_id}/${answer.service_id}`}>
                  <strong>{nameOf(answer.member_id)}</strong>, {service && formatDate(service.date)}: {names[answer.status]}
                  {answer.note && ` – ${answer.note}`}
                  {answer.entered_by !== answer.member_id && <span className="muted"> (entered by {nameOf(answer.entered_by)})</span>}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

export default function TeamAvailability({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { months, month, loading, error, select } = useMonths(undefined, "collecting");
  return (
    <section className="screen wide">
      <PageHeading eyebrow="LEADER SPACE" title="Team Availability">
        <MonthPicker months={months} month={month} onSelect={select} />
      </PageHeading>
      <Messages error={error} />
      <LeaderAttention onOpen={() => onNavigate("Schedule Builder")} />
      {loading && <p role="status">Loading…</p>}
      {!loading && !error && !month && <Empty title="No months yet">Open a month in Month Calendar to start collecting availability.</Empty>}
      {month && <TeamMonth key={month.id} month={month} />}
    </section>
  );
}
