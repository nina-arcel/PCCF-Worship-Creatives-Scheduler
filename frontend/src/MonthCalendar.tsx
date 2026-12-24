import { FormEvent, useState } from "react";
import type { ReactNode } from "react";
import { api } from "./api";
import {
  addDays, defaultServiceName, eventGroups, formatDate, formatMoment, fromLocalInput, monthName, practiceWeeks, serviceTitle, toLocalInput,
  useAction, useLoad, useMonths, weekday, weekStart, type Month, type Service, type TeamAvailabilityData,
} from "./lib";
import { ConfirmButton, Empty, Messages, MonthPicker, PageHeading, StageBar } from "./ui";

const isoDay = (month: Month, day: number) =>
  `${month.year}-${String(month.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const daysIn = (month: Month) => new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();

function OpenMonthForm({ months, onOpened }: { months: Month[]; onOpened: (id: string) => void }) {
  // Suggest the first month after this one that is not open yet.
  const now = new Date();
  let suggested = now.getFullYear() * 12 + now.getMonth() + 1;
  while (months.some(({ year, month }) => year * 12 + month - 1 === suggested)) suggested += 1;
  const [index, setIndex] = useState(suggested);
  const [deadline, setDeadline] = useState("");
  const { busy, error, run } = useAction();
  const options = Array.from({ length: 13 }, (_, offset) => now.getFullYear() * 12 + now.getMonth() + offset);
  const toMonth = (value: number) => ({ year: Math.floor(value / 12), month: (value % 12) + 1 });

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const { data } = await api.post<Month>("/months", { ...toMonth(index), availability_deadline: fromLocalInput(deadline) });
      onOpened(data.id);
    });
  }
  return (
    <form className="member-form" onSubmit={submit}>
      <h2>Open a month</h2>
      <p className="muted">Every Sunday and Wednesday is added for you. Members see nothing until you publish the dates.</p>
      <label>Month
        <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
          {options.map((value) => <option key={value} value={value}>{monthName(toMonth(value))}</option>)}
        </select>
      </label>
      <label>Availability deadline
        <input type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} />
      </label>
      <Messages error={error} />
      <button type="submit" disabled={busy}>Open month</button>
    </form>
  );
}

function CalendarGrid({ month, services }: { month: Month; services: Service[] }) {
  const days = Array.from({ length: daysIn(month) }, (_, index) => isoDay(month, index + 1));
  const practices = new Map<string, string>();
  for (const { practice_at: moment } of services) {
    if (moment) practices.set(moment, toLocalInput(moment).slice(0, 10));
  }
  return (
    <div className="calendar">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((name) => <div className="calendar-head" key={name}>{name}</div>)}
      {days.map((date, index) => (
        <div className="calendar-day" key={date} style={index === 0 ? { gridColumnStart: weekday(date) + 1 } : undefined}>
          <span>{index + 1}</span>
          {services.filter((service) => service.date === date).map((service) => (
            <div key={service.id} className={`tag ${service.kind}`} title={serviceTitle(service)}>{serviceTitle(service)}</div>
          ))}
          {[...practices].filter(([, day]) => day === date).map(([moment]) => (
            <div key={moment} className="tag practice" title={`Practice ${formatMoment(moment)}`}>Practice {new Date(moment).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Sets a practice time in the leader's own time zone. */
function PracticeInput({ label, value, fallbackDate, onSave }: {
  label: string; value: string | null; fallbackDate?: string; onSave: (value: string | null) => Promise<unknown>;
}) {
  const [input, setInput] = useState(toLocalInput(value));
  const { busy, error, run } = useAction();
  return (
    <div className="practice-input">
      <input type="datetime-local" aria-label={label} value={input}
        onFocus={() => { if (!input && fallbackDate) setInput(`${fallbackDate}T18:00`); }}
        onChange={(event) => setInput(event.target.value)} />
      <button type="button" className="secondary-button" disabled={busy || input === toLocalInput(value)}
        onClick={() => void run(() => onSave(fromLocalInput(input)))}>Save</button>
      <Messages error={error} />
    </div>
  );
}

function PracticeDays({ month, services, onChanged }: { month: Month; services: Service[]; onChanged: () => void }) {
  const { data } = useLoad<TeamAvailabilityData>(`/availability/team?month_id=${month.id}`);
  const count = (week: string, days: string[]) =>
    data?.practice.filter((item) => item.week_start === week && days.includes(item.option)).length ?? 0;
  return (
    <section className="panel">
      <h2>Practice days</h2>
      <p className="muted">Saving sets the practice for that weekend's Sunday and the Wednesday after it. Members see it right away once dates are published.</p>
      <ul className="plain-list">
        {practiceWeeks(services).map((week) => {
          const saturday = count(week, ["saturday", "either"]);
          const sunday = count(week, ["sunday", "either"]);
          const affected = services.filter((service) => service.kind === "service" && weekStart(service.date) === week);
          return (
            <li className="answer" key={week}>
              <div className="answer-main">
                <div>
                  <strong>{formatDate(week)} / {formatDate(addDays(week, 1))}</strong>
                  <span className="muted">Can attend: {saturday} Saturday, {sunday} Sunday</span>
                  <span className="muted">For {affected.map((service) => formatDate(service.date) + (service.session ? ` ${service.session}` : "")).join(", ")}</span>
                </div>
                <PracticeInput key={affected[0].practice_at} label={`Practice for the weekend of ${formatDate(week)}`} value={affected[0].practice_at}
                  fallbackDate={sunday > saturday ? addDays(week, 1) : week}
                  onSave={async (practice) => {
                    await api.patch(`/months/${month.id}/practice`, { week_start: week, practice_at: practice });
                    onChanged();
                  }} />
              </div>
            </li>
          );
        })}
      </ul>
      {eventGroups(services).map((event) => {
        const attending = data?.event_practice.filter((item) => item.event_group === event.id && item.status === "available").length ?? 0;
        return (
          <div className="answer answer-main" key={event.id}>
            <div>
              <strong>{event.name}</strong>
              <span className="muted">Can attend practice: {attending}</span>
            </div>
            <PracticeInput key={event.practice_at} label={`Practice for ${event.name}`} value={event.practice_at} fallbackDate={addDays(event.days[0].date, -1)}
              onSave={async (practice) => {
                await api.put(`/events/${event.id}`, { practice_at: practice });
                onChanged();
              }} />
          </div>
        );
      })}
    </section>
  );
}

function AddDate({ month, onChanged }: { month: Month; onChanged: () => void }) {
  const [kind, setKind] = useState<"" | "service" | "event">("");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [session, setSession] = useState("");
  const [practice, setPractice] = useState("");
  const { busy, error, run } = useAction();

  function choose(next: "service" | "event") {
    setKind(next);
    setName(next === "service" ? defaultServiceName("") : "");
    setDate("");
    setEndsOn("");
    setSession("");
    setPractice("");
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const shared = { month_id: month.id, name, date, practice_at: fromLocalInput(practice) };
    void run(async () => {
      if (kind === "event") await api.post("/events", { ...shared, ends_on: endsOn || date });
      else await api.post("/services", { ...shared, session });
      setKind("");
      onChanged();
    });
  }
  if (!kind) {
    return (
      <div className="row">
        <button type="button" className="secondary-button" onClick={() => choose("event")}>Add special event</button>
        <button type="button" className="secondary-button" onClick={() => choose("service")}>Add service</button>
      </div>
    );
  }
  const limits = { min: isoDay(month, 1), max: isoDay(month, daysIn(month)) };
  return (
    <form className="member-form" onSubmit={submit}>
      <h2>{kind === "event" ? "Add special event" : "Add service"}</h2>
      <label>Name<input value={name} required maxLength={120} onChange={(event) => setName(event.target.value)} /></label>
      <label>{kind === "event" ? "First day" : "Date (Sunday or Wednesday)"}<input type="date" required {...limits} value={date} onChange={(event) => {
        const next = event.target.value;
        // Follow the day's usual name until the leader types their own.
        if (kind === "service" && name === defaultServiceName(date)) setName(defaultServiceName(next));
        setDate(next);
      }} /></label>
      {kind === "event" ? (
        <label>Last day<input type="date" min={date || limits.min} value={endsOn} onChange={(event) => setEndsOn(event.target.value)} /></label>
      ) : (
        <SessionSelect value={session} onChange={setSession} />
      )}
      <label>Practice (optional)<input type="datetime-local" value={practice} onChange={(event) => setPractice(event.target.value)} /></label>
      <Messages error={error} />
      <div className="row">
        <button type="submit" disabled={busy}>Add</button>
        <button type="button" className="text-button" onClick={() => setKind("")}>Cancel</button>
      </div>
    </form>
  );
}

function SessionSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label>Session
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">One service that day</option>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </label>
  );
}

function DateLine({ service, editable, onChanged }: { service: Service; editable: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(service.name);
  const [session, setSession] = useState<string>(service.session ?? "");
  const [practice, setPractice] = useState(toLocalInput(service.practice_at));
  const { busy, error, run } = useAction();
  const isEvent = service.kind === "event";
  const change = (action: () => Promise<unknown>) => void run(async () => {
    await action();
    onChanged();
  }).then((saved) => { if (saved) setEditing(false); });

  let controls: ReactNode = null;
  if (editable && !editing) {
    controls = (
      <span className="row">
        <button type="button" className="text-button" onClick={() => setEditing(true)}>Edit</button>
        <ConfirmButton disabled={busy} question={isEvent ? "Delete this day and its answers and assignments?" : "Delete this service and its answers and assignments?"}
          onConfirm={() => change(() => api.delete(`/services/${service.id}`))}>{isEvent ? "Delete day" : "Delete"}</ConfirmButton>
      </span>
    );
  }
  return (
    <li className="answer">
      <div className="answer-main">
        <div>
          <strong>{formatDate(service.date)}</strong>
          <span className="muted">{serviceTitle(service)}{isEvent && " · Special event"}</span>
          <span className="muted">{service.practice_at ? `Practice: ${formatMoment(service.practice_at)}` : "Practice not set"}</span>
        </div>
        {controls}
      </div>
      {editing && (
        <form className="stack" onSubmit={(event) => {
          event.preventDefault();
          const shared = { name, practice_at: fromLocalInput(practice) };
          change(() => isEvent ? api.put(`/events/${service.event_group}`, shared) : api.put(`/services/${service.id}`, { ...shared, session }));
        }}>
          {isEvent && <p className="muted">Changes apply to every day of the event.</p>}
          <label>Name<input value={name} required maxLength={120} onChange={(event) => setName(event.target.value)} /></label>
          {!isEvent && <SessionSelect value={session} onChange={setSession} />}
          <label>Practice<input type="datetime-local" value={practice} onChange={(event) => setPractice(event.target.value)} /></label>
          <div className="row">
            <button type="submit" disabled={busy}>Save</button>
            <button type="button" className="text-button" onClick={() => setEditing(false)}>Cancel</button>
            {isEvent && <ConfirmButton disabled={busy} question="Delete every day of this event?" onConfirm={() => change(() => api.delete(`/events/${service.event_group}`))}>Delete event</ConfirmButton>}
          </div>
        </form>
      )}
      <Messages error={error} />
    </li>
  );
}

function Deadline({ month, onChanged }: { month: Month; onChanged: () => void }) {
  return (
    <section className="panel">
      <h2>Availability deadline</h2>
      <PracticeInput key={month.availability_deadline} label="Availability deadline" value={month.availability_deadline} onSave={async (value) => {
        await api.patch(`/months/${month.id}`, { availability_deadline: value });
        onChanged();
      }} />
    </section>
  );
}

function CalendarMonth({ month, isLeader, onMonthChanged }: { month: Month; isLeader: boolean; onMonthChanged: () => void }) {
  const { data, error, reload } = useLoad<Service[]>(`/services?month_id=${month.id}`);
  const deletion = useAction();
  if (error) return <Messages error={error} />;
  if (!data) return <p role="status">Loading dates…</p>;
  const editable = isLeader && month.stage !== "closed";
  return (
    <>
      {isLeader && <StageBar month={month} onChanged={onMonthChanged} />}
      <CalendarGrid month={month} services={data} />
      {editable && <Deadline month={month} onChanged={onMonthChanged} />}
      <section className="panel">
        <h2>Services and events</h2>
        {editable && <AddDate month={month} onChanged={reload} />}
        <ul className="plain-list">
          {data.map((service) => (
            <DateLine key={`${service.id}-${service.name}-${service.session}-${service.practice_at}`} service={service} editable={editable} onChanged={reload} />
          ))}
        </ul>
      </section>
      {editable && <PracticeDays month={month} services={data} onChanged={reload} />}
      {editable && !month.dates_published && (
        <ConfirmButton disabled={deletion.busy} question={`Delete ${monthName(month)}?`} onConfirm={() => void deletion.run(async () => {
          await api.delete(`/months/${month.id}`);
          onMonthChanged();
        })}>Delete this month</ConfirmButton>
      )}
      <Messages error={deletion.error} />
    </>
  );
}

export default function MonthCalendar({ isLeader }: { isLeader: boolean }) {
  const { months, month, loading, error, select, reload } = useMonths();
  const [opening, setOpening] = useState(false);
  return (
    <section className="screen">
      <PageHeading eyebrow={isLeader ? "LEADER SPACE" : "MEMBER SPACE"} title="Month Calendar">
        <div className="row">
          <MonthPicker months={months} month={month} onSelect={select} />
          {isLeader && <button type="button" className="primary-button" onClick={() => setOpening((open) => !open)}>{opening ? "Cancel" : "Open a month"}</button>}
        </div>
      </PageHeading>
      <Messages error={error} />
      {loading && <p role="status">Loading…</p>}
      {opening && <OpenMonthForm months={months} onOpened={(id) => { setOpening(false); select(id); reload(); }} />}
      {!loading && !error && !month && !opening && (
        <Empty title="No months yet">{isLeader ? "Open a month to create its Sundays and Wednesdays." : "Dates will appear here once a leader publishes them."}</Empty>
      )}
      {month && <CalendarMonth key={month.id} month={month} isLeader={isLeader} onMonthChanged={reload} />}
    </section>
  );
}
