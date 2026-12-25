import axios from "axios";
import { useCallback, useEffect, useState } from "react";
import { load, savedCopy } from "./api";

export type Stage = "collecting" | "scheduling" | "published" | "closed";
export type Month = {
  id: string;
  year: number;
  month: number;
  stage: Stage;
  dates_published: boolean;
  availability_deadline: string | null;
};
export type Service = {
  id: string;
  month_id: string;
  date: string;
  name: string;
  kind: "service" | "event";
  session: "AM" | "PM" | null;
  practice_at: string | null;
  event_group: string | null;
};
export type Answer = {
  member_id: string;
  service_id: string;
  status: "available" | "not_available";
  note: string | null;
  entered_by: string;
  created_at?: string;
};
export type PracticeOption = "saturday" | "sunday" | "either" | "neither";
export type AvailabilityData = {
  services: Service[];
  answers: Answer[];
  practice: { member_id: string; week_start: string; option: PracticeOption }[];
  event_practice: { member_id: string; event_group: string; status: "available" | "not_available" }[];
};
export type TeamAvailabilityData = AvailabilityData & {
  /** A deleted member has no email; their name is still needed for past answers. */
  members: { id: string; full_name: string; email: string | null }[];
};

export function apiError(error: unknown) {
  if (axios.isAxiosError<{ error?: string }>(error)) {
    return error.response?.data?.error || "The request could not be completed. Try again.";
  }
  return "The request could not be completed. Try again.";
}

/**
 * Loads a URL and keeps showing the last data while reloading it. `stale` means
 * the data is a saved copy whose fresh version is still loading. Forms must not
 * start from one, or saving could undo newer answers: use `fresh` or check `stale`.
 */
export function useLoad<T>(url: string | null, { fresh = false } = {}) {
  const [state, setState] = useState<{ url: string | null; data: T | null; error: string }>(
    { url: null, data: null, error: "" },
  );
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url) return;
    let active = true;
    load<T>(url)
      .then((data) => { if (active) setState({ url, data, error: "" }); })
      .catch((error: unknown) => { if (active) setState({ url, data: null, error: apiError(error) }); });
    return () => { active = false; };
  }, [url, version]);
  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const current = state.url === url;
  const copy = current || fresh || !url ? undefined : savedCopy<T>(url);
  return {
    data: current ? state.data : copy ?? null,
    stale: copy !== undefined,
    error: current ? state.error : "",
    reload,
  };
}

/** Runs a change, tracking whether it is busy and what to tell the person. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const run = useCallback(async (action: () => Promise<unknown>, message = "") => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await action();
      setSuccess(message);
      return true;
    } catch (actionError) {
      setError(apiError(actionError));
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, success, run };
}

/** The months this person can see, starting on the next one in the preferred stage. */
export function useMonths(filter?: (month: Month) => boolean, prefer?: Stage) {
  const { data, error, reload } = useLoad<Month[]>("/months");
  const [selectedId, setSelectedId] = useState("");
  const months = (data ?? []).filter(filter ?? (() => true));
  const now = new Date();
  const thisMonth = now.getFullYear() * 12 + now.getMonth() + 1;
  const upcoming = months.filter(({ year, month }) => year * 12 + month >= thisMonth).reverse();
  const month = months.find(({ id }) => id === selectedId) 
    ?? upcoming.find(({ stage }) => stage === prefer) ?? upcoming[0] ?? months[0] ?? null;
  return { months, month, loading: !data && !error, error, reload, select: setSelectedId };
}

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

export const monthName = ({ year, month }: { year: number; month: number }) =>
  utc(`${year}-${String(month).padStart(2, "0")}-01`)
    .toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

export const formatDate = (date: string) =>
  utc(date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export const formatMoment = (moment: string) =>
  new Date(moment).toLocaleString(undefined, {
    weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });

export const weekday = (date: string) => utc(date).getUTCDay();

export function addDays(date: string, days: number) {
  const result = utc(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

/** The Saturday that starts a service's week: its practice weekend comes first. */
export const weekStart = (date: string) => addDays(date, -((weekday(date) + 1) % 7));

export const practiceWeeks = (services: Service[]) =>
  [...new Set(services.filter(({ kind }) => kind === "service").map(({ date }) => weekStart(date)))].sort();

export function localToday() {
  return toLocalInput(new Date().toISOString()).slice(0, 10);
}

export const isPast = (moment: string | null) => moment !== null && new Date(moment) < new Date();

/** Converts between an ISO moment and a datetime-local field in the person's time zone. */
export function toLocalInput(moment: string | null) {
  if (!moment) return "";
  const date = new Date(moment);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

/** What a regular service is called unless a leader renames it. */
export const defaultServiceName = (date: string) =>
  date && weekday(date) === 3 ? "Prayer Meeting" : "Worship Service";

export const serviceTitle = ({ name, session }: { name: string; session: string | null }) =>
  session ? `${name} (${session})` : name;

/** Events in the list, each with its days. */
export function eventGroups(services: Service[]) {
  const groups = new Map<string, Service[]>();
  for (const service of services) {
    if (service.event_group) {
      groups.set(service.event_group, [...(groups.get(service.event_group) ?? []), service]);
    }
  }
  return [...groups.entries()].map(([id, days]) => ({ id, days, name: days[0].name, practice_at: days[0].practice_at }));
}
