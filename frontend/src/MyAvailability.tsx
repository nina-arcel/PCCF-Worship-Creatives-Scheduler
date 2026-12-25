import { useState } from "react";
import { api } from "./api";
import AvailabilityForm from "./AvailabilityForm";
import {
  eventGroups, formatDate, formatMoment, isPast, serviceTitle, useAction, useLoad, useMonths,
  type AvailabilityData, type Month, type Service,
} from "./lib";
import { Empty, Messages, MonthPicker, PageHeading } from "./ui";

/** Shown when the deadline passed and the member has submitted nothing. */
function DeadlinePrompt({ month, data, onConfirmed, onDecline }: {
  month: Month; data: AvailabilityData; onConfirmed: () => void; onDecline: () => void;
}) {
  const { busy, error, run } = useAction();
  return (
    <section className="panel attention">
      <h2>The deadline has passed</h2>
      <p>You haven't sent your availability for this month, and leaders can't assign you until you do. Are you available for every date?</p>
      <div className="row">
        <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => {
          await api.put("/availability/me", {
            month_id: month.id,
            answers: data.services.map(({ id }) => ({ service_id: id, status: "available" })),
            event_practice: eventGroups(data.services).map(({ id }) => ({ event_group: id, status: "available" })),
          });
          onConfirmed();
        })}>Yes, I'm available for all dates</button>
        <button type="button" className="secondary-button" onClick={onDecline}>No, I'll answer myself</button>
      </div>
      <Messages error={error} />
    </section>
  );
}

function Answer({ status }: { status: "available" | "not_available" | undefined }) {
  if (!status) return <span className="status">No response</span>;
  return status === "available"
    ? <span className="status available">Available</span>
    : <span className="status not_available">Not available</span>;
}

/** What the member has saved, with the way to change it at the top. */
function SavedAvailability({ data, onEdit }: { data: AvailabilityData; onEdit: () => void }) {
  const answers = new Map(data.answers.map((answer) => [answer.service_id, answer]));
  const practice = new Map(data.event_practice.map(({ event_group: group, status }) => [group, status]));
  const unanswered = data.services.filter(({ id }) => !answers.has(id)).length;
  const day = (service: Service) => {
    const answer = answers.get(service.id);
    return (
      <li key={service.id} className="answer">
        <div className="answer-main">
          <div>
            <strong>{formatDate(service.date)}</strong>
            <span className="muted">{serviceTitle(service)}</span>
            {service.kind === "service" && service.practice_at && <span className="practice-time">Practice: {formatMoment(service.practice_at)}</span>}
          </div>
          <Answer status={answer?.status} />
        </div>
        {answer?.note && <p className="muted answer-note">Note: {answer.note}</p>}
      </li>
    );
  };
  return (
    <>
      <div className="row spread">
        <button type="button" className="primary-button" onClick={onEdit}>Edit availability</button>
        <span className="muted">{unanswered ? `${unanswered} date${unanswered === 1 ? "" : "s"} with no response` : "All dates answered"}</span>
      </div>
      <section className="panel">
        <h2>Services</h2>
        <ul className="plain-list">{data.services.filter(({ kind }) => kind === "service").map(day)}</ul>
      </section>
      {eventGroups(data.services).map((event) => (
        <section className="panel" key={event.id}>
          <h2>{event.name}</h2>
          <ul className="plain-list">
            {event.days.map(day)}
            <li className="answer">
              <div className="answer-main">
                <div>
                  <strong>Practice</strong>
                  {event.practice_at
                    ? <span className="practice-time">{formatMoment(event.practice_at)}</span>
                    : <span className="muted">Date and time to be set</span>}
                </div>
                <Answer status={practice.get(event.id)} />
              </div>
            </li>
          </ul>
        </section>
      ))}
    </>
  );
}

type View = { editing: boolean; saved: boolean };

function MonthAnswers({ month, view, onView }: { month: Month; view: View; onView: (view: View) => void }) {
  const { data, error } = useLoad<AvailabilityData>(`/availability/me?month_id=${month.id}`, { fresh: true });
  const [declined, setDeclined] = useState(false);
  if (error) return <Messages error={error} />;
  if (!data) return <p role="status">Loading dates…</p>;
  const deadline = month.availability_deadline;
  const overdue = isPast(deadline);
  const answered = data.answers.length > 0;
  const saved = () => onView({ editing: false, saved: true });
  return (
    <>
      {view.saved && <Messages success="Availability saved." />}
      {deadline && <p className="muted">{overdue ? "The deadline was" : "Please answer by"} {formatMoment(deadline)}. You can still update your answers at any time.</p>}
      {month.stage === "published" && <p className="notice">The schedule is published. Marking a date Not available when you are assigned will ask leaders to find a replacement.</p>}
      {overdue && !answered && !declined && (
        <DeadlinePrompt month={month} data={data} onDecline={() => setDeclined(true)} onConfirmed={saved} />
      )}
      {answered && !view.editing
        ? <SavedAvailability data={data} onEdit={() => onView({ editing: true, saved: false })} />
        : <AvailabilityForm month={month} data={data} saveUrl="/availability/me" onSaved={saved}
            onCancel={answered ? () => onView({ editing: false, saved: false }) : undefined} />}
    </>
  );
}

function MonthAvailability({ month }: { month: Month }) {
  const [view, setView] = useState<View>({ editing: false, saved: false });
  const [version, setVersion] = useState(0);
  // Each change of view loads the answers again, so editing always starts from
  // what is saved now, even if a leader or another device changed it since.
  return <MonthAnswers key={version} month={month} view={view} onView={(next) => {
    setView(next);
    setVersion((current) => current + 1);
    window.scrollTo({ top: 0 });
  }} />;
}

export default function MyAvailability() {
  const { months, month, loading, error, select } = useMonths(
    ({ dates_published: published, stage }) => published && stage !== "closed", "collecting",
  );
  return (
    <section className="screen">
      <PageHeading eyebrow="MEMBER SPACE" title="My Availability">
        <MonthPicker months={months} month={month} onSelect={select} />
      </PageHeading>
      <Messages error={error} />
      {loading && <p role="status">Loading…</p>}
      {!loading && !error && !month && <Empty title="No dates yet">Dates will appear here once a leader publishes them.</Empty>}
      {month && <MonthAvailability key={month.id} month={month} />}
    </section>
  );
}
