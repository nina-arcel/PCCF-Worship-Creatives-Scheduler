import { useState } from "react";
import { api } from "./api";
import AvailabilityForm from "./AvailabilityForm";
import {
  eventGroups, formatMoment, practiceWeeks, useAction, useLoad, useMonths, type AvailabilityData, type Month,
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
      <p>You haven't answered for this month, so your availability will be treated as open for every date. Is that right?</p>
      <div className="row">
        <button type="button" className="primary-button" disabled={busy} onClick={() => void run(async () => {
          await api.put("/availability/me", {
            month_id: month.id,
            answers: data.services.map(({ id }) => ({ service_id: id, status: "available" })),
            practice: practiceWeeks(data.services).map((week) => ({ week_start: week, option: "either" })),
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

function MonthAvailability({ month }: { month: Month }) {
  const { data, error, reload } = useLoad<AvailabilityData>(`/availability/me?month_id=${month.id}`);
  const [declined, setDeclined] = useState(false);
  const [version, setVersion] = useState(0);
  if (error) return <Messages error={error} />;
  if (!data) return <p role="status">Loading dates…</p>;
  const deadline = month.availability_deadline;
  const overdue = deadline !== null && new Date(deadline) < new Date();
  return (
    <>
      {deadline && <p className="muted">{overdue ? "The deadline was" : "Please answer by"} {formatMoment(deadline)}. You can still update your answers at any time.</p>}
      {month.stage === "published" && <p className="notice">The schedule is published. Marking a date Not available when you are assigned will ask leaders to find a replacement.</p>}
      {overdue && data.answers.length === 0 && !declined && (
        <DeadlinePrompt month={month} data={data} onDecline={() => setDeclined(true)}
          onConfirmed={() => { reload(); setVersion((current) => current + 1); }} />
      )}
      <AvailabilityForm key={`${version}-${data.answers.length === 0}`} month={month} data={data} saveUrl="/availability/me" onSaved={() => undefined} />
    </>
  );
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
