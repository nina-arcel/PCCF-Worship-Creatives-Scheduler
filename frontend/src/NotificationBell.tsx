import { useEffect, useRef, useState } from "react";
import { onServerChange } from "./api";
import { BellIcon } from "./icons";
import { formatDate, formatMoment, isPast, localToday, monthName, serviceTitle, useLoad } from "./lib";

type Slot = {
  id: string; kind: "request" | "confirm" | "needs_replacement" | "to_confirm"; date: string;
  service_name: string; session: "AM" | "PM" | null; position_name: string; member_name: string;
};
type Inbox = {
  months: { id: string; year: number; month: number; availability_deadline: string | null }[];
  slots: Slot[];
};

const REFRESH_EVERY = 2 * 60_000;

const slotTitles: Record<Slot["kind"], (slot: Slot) => string> = {
  request: ({ position_name: position }) => `Can you serve as ${position}?`,
  confirm: ({ position_name: position }) => `Please confirm your role: ${position}`,
  needs_replacement: ({ member_name: name, position_name: position }) => `${name} can't serve as ${position}. Find a replacement`,
  to_confirm: ({ member_name: name, position_name: position }) => `${name} can take ${position}. Waiting for you to confirm`,
};
const pageFor = (kind: Slot["kind"]) =>
  kind === "request" || kind === "confirm" ? "My Schedule" : "Schedule Builder";

/** Lists what is waiting for this person; each item opens the page to deal with it. */
export default function NotificationBell({ onNavigate }: { onNavigate: (page: string) => void }) {
  const { data, error, reload } = useLoad<Inbox>("/notifications");
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") reload(); };
    const stopListening = onServerChange(reload);
    const timer = window.setInterval(refresh, REFRESH_EVERY);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopListening();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const today = localToday();
  const items = [
    ...(data?.months ?? []).map((month) => {
      const deadline = month.availability_deadline;
      const late = isPast(deadline);
      return {
        key: `month-${month.id}`,
        page: "My Availability",
        title: `${late ? "Your availability is late" : "Send your availability"} for ${monthName(month)}`,
        detail: deadline ? `${late ? "The deadline was" : "Please answer by"} ${formatMoment(deadline)}` : "No deadline set",
      };
    }),
    ...(data?.slots ?? []).filter(({ date }) => date >= today).map((slot) => ({
      key: `${slot.kind}-${slot.id}`,
      page: pageFor(slot.kind),
      title: slotTitles[slot.kind](slot),
      detail: `${formatDate(slot.date)} · ${serviceTitle({ name: slot.service_name, session: slot.session })}`,
    })),
  ];
  const count = items.length;

  return (
    <div className="bell" ref={container}>
      <button type="button" className="icon-button" ref={button} aria-expanded={open} title="Notifications"
        aria-label={count > 0 ? `Notifications, ${count} waiting for you` : "Notifications"}
        onClick={() => setOpen((current) => !current)}>
        <BellIcon />
        {count > 0 && <span className="badge" aria-hidden="true">{count > 99 ? "99+" : count}</span>}
      </button>
      {open && (
        <section className="bell-panel" aria-label="Notifications">
          <h2>Notifications</h2>
          {error && !data && <p className="error">{error}</p>}
          {!error && !data && <p className="muted">Loading…</p>}
          {data && count === 0 && <p className="muted">You're all caught up. Nothing is waiting for you.</p>}
          <ul className="plain-list">
            {items.map((item) => (
              <li key={item.key}>
                <button type="button" onClick={() => { setOpen(false); onNavigate(item.page); }}>
                  <strong>{item.title}</strong>
                  <span>{item.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
