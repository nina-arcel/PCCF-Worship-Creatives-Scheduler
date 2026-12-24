import { FormEvent, useState } from "react";
import { api } from "./api";
import {
  addDays, eventGroups, formatDate, formatMoment, practiceWeeks, serviceTitle, useAction, weekday,
  type AvailabilityData, type Month, type PracticeOption, type Service,
} from "./lib";
import { Messages } from "./ui";

type Status = "available" | "not_available" | "no_response";
const practiceOptions: { value: PracticeOption; label: string }[] = [
  { value: "saturday", label: "Saturday" },
  { value: "sunday", label: "Sunday" },
  { value: "either", label: "Either" },
  { value: "neither", label: "Neither" },
];

/** Buttons where tapping the chosen answer again clears it. */
function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string }[]; value: T | undefined; onChange: (value: T | undefined) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" data-value={option.value} aria-pressed={value === option.value}
          onClick={() => onChange(value === option.value ? undefined : option.value)}>{option.label}</button>
      ))}
    </div>
  );
}

const answerOptions: { value: "available" | "not_available"; label: string }[] = [
  { value: "available", label: "Available" },
  { value: "not_available", label: "Not available" },
];

/** A month's availability answers, for the member or for a leader on their behalf. */
export default function AvailabilityForm({ month, data, saveUrl, onSaved }: {
  month: Month; data: AvailabilityData; saveUrl: string; onSaved: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, { status: Status; note: string }>>(() =>
    Object.fromEntries(data.answers.map(({ service_id: id, status, note }) => [id, { status, note: note ?? "" }])));
  const [practice, setPractice] = useState<Record<string, PracticeOption | undefined>>(() =>
    Object.fromEntries(data.practice.map(({ week_start: week, option }) => [week, option])));
  const [eventPractice, setEventPractice] = useState<Record<string, "available" | "not_available" | undefined>>(() =>
    Object.fromEntries(data.event_practice.map(({ event_group: group, status }) => [group, status])));
  const { busy, error, success, run } = useAction();

  const regular = data.services.filter(({ kind }) => kind === "service");
  const events = eventGroups(data.services);
  const weeks = practiceWeeks(data.services);
  const unanswered = data.services.filter(({ id }) => (answers[id]?.status ?? "no_response") === "no_response").length;

  function markAvailable(services: Service[]) {
    setAnswers((current) => ({
      ...current,
      ...Object.fromEntries(services.map(({ id }) => [id, { status: "available" as const, note: current[id]?.note ?? "" }])),
    }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await api.put(saveUrl, {
        month_id: month.id,
        answers: data.services.map(({ id }) => ({ service_id: id, ...(answers[id] ?? { status: "no_response" }) })),
        practice: weeks.map((week) => ({ week_start: week, option: practice[week] ?? null })),
        event_practice: events.map(({ id }) => ({ event_group: id, status: eventPractice[id] ?? "no_response" })),
      });
      onSaved();
    }, "Availability saved.");
  }

  const day = (service: Service) => {
    const answer = answers[service.id];
    const status = answer?.status === "no_response" ? undefined : answer?.status;
    return (
      <li key={service.id} className="answer">
        <div className="answer-main">
          <div>
            <strong>{formatDate(service.date)}</strong>
            <span className="muted">{serviceTitle(service)}</span>
            {service.kind === "service" && service.practice_at && <span className="muted">Practice: {formatMoment(service.practice_at)}</span>}
          </div>
          <Choice label={`${formatDate(service.date)} ${serviceTitle(service)}`} options={answerOptions} value={status}
            onChange={(value) => setAnswers((current) => ({
              ...current, [service.id]: { status: value ?? "no_response", note: current[service.id]?.note ?? "" },
            }))} />
        </div>
        {status && (
          <input aria-label={`Note for ${formatDate(service.date)}`} placeholder="Note (optional, only leaders see it)" maxLength={500}
            value={answer.note} onChange={(event) => setAnswers((current) => ({
              ...current, [service.id]: { ...current[service.id], note: event.target.value },
            }))} />
        )}
      </li>
    );
  };

  return (
    <form className="availability-form" onSubmit={submit}>
      <div className="row">
        <button type="button" className="secondary-button" onClick={() => markAvailable(data.services)}>Available all dates</button>
        <button type="button" className="secondary-button" onClick={() => markAvailable(regular.filter(({ date }) => weekday(date) === 0))}>Available all Sundays</button>
        <button type="button" className="secondary-button" onClick={() => markAvailable(regular.filter(({ date }) => weekday(date) === 3))}>Available all Wednesdays</button>
      </div>

      <section className="panel">
        <h2>Services</h2>
        <ul className="plain-list">{regular.map(day)}</ul>
      </section>

      {events.map((event) => (
        <section className="panel" key={event.id}>
          <h2>{event.name}</h2>
          <ul className="plain-list">
            {event.days.map(day)}
            <li className="answer">
              <div className="answer-main">
                <div>
                  <strong>Practice</strong>
                  <span className="muted">{event.practice_at ? formatMoment(event.practice_at) : "Date and time to be set"}</span>
                </div>
                <Choice label={`${event.name} practice`} options={answerOptions} value={eventPractice[event.id]}
                  onChange={(value) => setEventPractice((current) => ({ ...current, [event.id]: value }))} />
              </div>
            </li>
          </ul>
        </section>
      ))}

      {weeks.length > 0 && (
        <section className="panel">
          <h2>Practice days</h2>
          <p className="muted">Which day could you attend practice each weekend?</p>
          <ul className="plain-list">
            {weeks.map((week) => (
              <li className="answer" key={week}>
                <div className="answer-main">
                  <strong>{formatDate(week)} / {formatDate(addDays(week, 1))}</strong>
                  <Choice label={`Practice on the weekend of ${formatDate(week)}`} options={practiceOptions} value={practice[week]}
                    onChange={(value) => setPractice((current) => ({ ...current, [week]: value }))} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="save-bar">
        <Messages error={error} success={success} />
        <div className="row">
          <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save availability"}</button>
          <span className="muted">{unanswered ? `${unanswered} date${unanswered === 1 ? "" : "s"} with no response` : "All dates answered"}</span>
        </div>
      </div>
    </form>
  );
}
