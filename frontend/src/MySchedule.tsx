import { useState } from "react";
import { api } from "./api";
import LeaderAttention from "./LeaderAttention";
import {
  formatDate, formatMoment, isPast, localToday, monthName, serviceTitle, useAction, useLoad, useMonths,
  type AvailabilityData, type Month,
} from "./lib";
import { CopyButton, Empty, loadSummary, Messages, MonthPicker, PageHeading } from "./ui";

type Row = {
  id: string;
  service_id: string;
  date: string;
  service_name: string;
  session: "AM" | "PM" | null;
  practice_at: string | null;
  position_name: string;
  position_order: number;
  role_tag: string | null;
  ministry_name: string;
  ministry_order: number;
  member_id: string;
  member_name: string;
  status: "assigned" | "confirmed" | "needs_replacement";
};
type Mine = {
  assignments: Row[];
  requests: {
    id: string; status: "pending" | "accepted"; volunteered: boolean; position_name: string;
    service_name: string; session: "AM" | "PM" | null; date: string; practice_at: string | null;
  }[];
  open_slots: {
    assignment_id: string; position_name: string; date: string; service_name: string; session: "AM" | "PM" | null;
  }[];
};

const statusNames = { assigned: "Not confirmed yet", confirmed: "Confirmed", needs_replacement: "Needs replacement" };
const title = (row: { service_name: string; session: string | null }) =>
  serviceTitle({ name: row.service_name, session: row.session });

function byService(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) groups.set(row.service_id, [...(groups.get(row.service_id) ?? []), row]);
  return [...groups.values()].sort((a, b) =>
    a[0].date.localeCompare(b[0].date) || (a[0].session ?? "").localeCompare(b[0].session ?? ""));
}

function MyService({ rows, isLeader, onChanged }: { rows: Row[]; isLeader: boolean; onChanged: () => void }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const { busy, error, run } = useAction();
  const [first] = rows;
  const unconfirmed = rows.filter(({ status }) => status === "assigned");
  const serving = rows.filter(({ status }) => status !== "needs_replacement");
  const coordinates = serving.some(({ role_tag: tag }) => tag === "program_coordinator");
  return (
    <li className="panel">
      <h3>{formatDate(first.date)} · {title(first)}</h3>
      {first.practice_at && <p className="muted">Practice: {formatMoment(first.practice_at)}</p>}
      <ul className="plain-list">
        {rows.map((row) => (
          <li key={row.id} className="role-line">
            <strong>{row.position_name}</strong>
            <span className={`status ${row.status}`}>{statusNames[row.status]}</span>
          </li>
        ))}
      </ul>
      {declining ? (
        <div className="stack">
          <label htmlFor={`reason-${first.service_id}`}>Reason (optional, only leaders see it)</label>
          <input id={`reason-${first.service_id}`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          {serving.length > 1 && <p className="muted">This covers all your roles in this service.</p>}
          <div className="row">
            <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => {
              await api.post(`/assignments/${serving[0].id}/not-available`, { reason });
              onChanged();
            }).then((saved) => { if (saved) setDeclining(false); })}>I'm not available</button>
            <button type="button" className="text-button" onClick={() => setDeclining(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="row">
          {unconfirmed.length > 0 && (
            <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => {
              await Promise.all(unconfirmed.map(({ id }) => api.post(`/assignments/${id}/confirm`)));
              onChanged();
            })}>Confirm</button>
          )}
          {serving.length > 0 && <button type="button" className="secondary-button" onClick={() => setDeclining(true)}>Not available</button>}
          {(coordinates || isLeader) && <CopyButton load={() => loadSummary("services", first.service_id)}>Copy schedule</CopyButton>}
        </div>
      )}
      <Messages error={error} />
    </li>
  );
}

function TeamSchedule({ userId, isLeader }: { userId: string; isLeader: boolean }) {
  const { months, month, select } = useMonths(({ stage }) => stage === "published" || stage === "closed");
  const { data, error } = useLoad<Row[]>(month ? `/schedule?month_id=${month.id}` : null);
  if (!month) return null;
  return (
    <section>
      <div className="members-heading section-heading">
        <h2>Team schedule</h2>
        <MonthPicker months={months} month={month} onSelect={select} />
      </div>
      {isLeader && <CopyButton key={month.id} load={() => loadSummary("months", month.id)}>Copy whole month</CopyButton>}
      <Messages error={error} />
      <ul className="plain-list cards">
        {byService(data ?? []).map((rows) => {
          const coordinates = rows.some((row) => row.member_id === userId &&
            row.role_tag === "program_coordinator" && row.status !== "needs_replacement");
          const ordered = [...rows].sort((a, b) => a.ministry_order - b.ministry_order || a.position_order - b.position_order);
          const ministries = [...new Set(ordered.map(({ ministry_name: name }) => name))];
          return (
            <li className="panel" key={rows[0].service_id}>
              <h3>{formatDate(rows[0].date)} · {title(rows[0])}</h3>
              {rows[0].practice_at && <p className="muted">Practice: {formatMoment(rows[0].practice_at)}</p>}
              {ministries.map((ministry) => (
                <dl className="lineup" key={ministry}>
                  <dt className="lineup-heading">{ministry}</dt>
                  {ordered.filter((row) => row.ministry_name === ministry).map((row) => (
                    <div key={row.id}>
                      <dt>{row.position_name}</dt>
                      <dd>{row.status === "needs_replacement"
                        ? <span className="status needs_replacement">Needs replacement</span>
                        : <span className={row.member_id === userId ? "me" : ""}>{row.member_name}</span>}</dd>
                    </div>
                  ))}
                </dl>
              ))}
              {(isLeader || coordinates) && <CopyButton load={() => loadSummary("services", rows[0].service_id)}>Copy schedule</CopyButton>}
            </li>
          );
        })}
      </ul>
      {data?.length === 0 && <p className="muted">No one is assigned this month.</p>}
    </section>
  );
}

/** Reminds a member who has sent nothing for an open month. */
function AvailabilityReminder({ month, onOpen }: { month: Month; onOpen: () => void }) {
  const { data } = useLoad<AvailabilityData>(`/availability/me?month_id=${month.id}`);
  if (!data || data.services.length === 0 || data.answers.length > 0) return null;
  const deadline = month.availability_deadline;
  return (
    <section className="panel attention">
      <h2>{isPast(deadline) ? "Your availability is late" : "Send your availability"} for {monthName(month)}</h2>
      <p>{deadline && `${isPast(deadline) ? "The deadline was" : "Please answer by"} ${formatMoment(deadline)}. `}Leaders can't assign you until you answer.</p>
      <button type="button" className="primary-button" onClick={onOpen}>Open My Availability</button>
    </section>
  );
}

export default function MySchedule({ userId, isLeader, onNavigate }: {
  userId: string; isLeader: boolean; onNavigate: (page: string) => void;
}) {
  const { months } = useMonths(({ dates_published: published, stage }) =>
    published && (stage === "collecting" || stage === "scheduling"));
  const { data, error, reload } = useLoad<Mine>("/schedule/mine");
  const [version, setVersion] = useState(0);
  const action = useAction();
  const refresh = () => {
    reload();
    setVersion((current) => current + 1);
  };
  const today = localToday();
  const upcoming = byService((data?.assignments ?? []).filter(({ date }) => date >= today));
  const requests = (data?.requests ?? []).filter(({ date }) => date >= today);

  return (
    <section className="screen">
      <PageHeading eyebrow="MEMBER SPACE" title="My Schedule" />
      <Messages error={error || action.error} success={action.success} />
      {!data && !error && <p role="status">Loading your schedule…</p>}
      {isLeader && <LeaderAttention key={`attention-${version}`} onOpen={() => onNavigate("Schedule Builder")} />}
      {months.map((month) => <AvailabilityReminder key={month.id} month={month} onOpen={() => onNavigate("My Availability")} />)}

      {requests.length > 0 && (
        <section>
          <h2>Requests for you</h2>
          <ul className="plain-list cards">
            {requests.map((request) => (
              <li className="panel attention" key={request.id}>
                <h3>{request.position_name} · {formatDate(request.date)}</h3>
                <p className="muted">{title(request)}{request.practice_at && ` · Practice: ${formatMoment(request.practice_at)}`}</p>
                {request.status === "accepted" ? (
                  <p>{request.volunteered ? "You volunteered." : "You accepted."} Waiting for a leader to confirm.</p>
                ) : (
                  <div className="row">
                    {[true, false].map((accept) => (
                      <button key={String(accept)} type="button" className={accept ? "primary-button" : "secondary-button"} disabled={action.busy}
                        onClick={() => void action.run(async () => {
                          await api.post(`/requests/${request.id}/respond`, { accept });
                          refresh();
                        }, accept ? "Thank you! Your answer was sent." : "Your answer was sent.")}>{accept ? "Accept" : "Decline"}</button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data && (
        <section>
          <h2>Upcoming</h2>
          {upcoming.length === 0
            ? <Empty title="Nothing scheduled yet">Your assignments will appear here once a leader publishes the schedule.</Empty>
            : <ul className="plain-list cards">{upcoming.map((rows) => <MyService key={rows[0].service_id} rows={rows} isLeader={isLeader} onChanged={refresh} />)}</ul>}
        </section>
      )}

      {data && data.open_slots.length > 0 && (
        <section>
          <h2>Open slots you can fill</h2>
          <ul className="plain-list cards">
            {data.open_slots.map((slot) => (
              <li className="panel" key={slot.assignment_id}>
                <h3>{slot.position_name} · {formatDate(slot.date)}</h3>
                <p className="muted">{title(slot)}</p>
                <button type="button" className="secondary-button" disabled={action.busy} onClick={() => void action.run(async () => {
                  await api.post("/requests/volunteer", { assignment_id: slot.assignment_id });
                  refresh();
                }, "Thank you! A leader will confirm.")}>Volunteer</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <TeamSchedule key={`team-${version}`} userId={userId} isLeader={isLeader} />
    </section>
  );
}
