import type { Request } from "express";
import { editableMonth, type Month } from "../months/service.js";
import { httpError, isoDate, text, timestamp, unwrap, uuid } from "../shared/http.js";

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

export function requireInMonth(date: string, month: Month) {
  if (!date.startsWith(`${month.year}-${String(month.month).padStart(2, "0")}-`)) {
    throw httpError(400, "The date must be in this month");
  }
}

function session(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (value !== "AM" && value !== "PM") throw httpError(400, "Session must be AM, PM or none");
  return value;
}

async function editableService(req: Request): Promise<Service> {
  const service = await unwrap(
    req.db.from("services").select("*").eq("id", uuid(req.params.id, "Service")).single(),
  ) as Service;
  await editableMonth(req, service.month_id);
  return service;
}

export const servicesService = {
  list: async (req: Request) => unwrap(
    req.db.from("services").select("*")
      .eq("month_id", uuid(req.query.month_id, "Month")).order("date").order("session"),
  ),

  async create(req: Request) {
    const month = await editableMonth(req, req.body?.month_id);
    const date = isoDate(req.body.date, "Date");
    requireInMonth(date, month);
    if (![0, 3].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) {
      throw httpError(400, "Services are on Sundays and Wednesdays. Add other dates as a special event");
    }
    return unwrap(req.db.from("services").insert({
      month_id: month.id,
      date,
      name: text(req.body.name, "Name"),
      session: session(req.body.session),
      practice_at: timestamp(req.body.practice_at, "Practice time"),
    }).select("*").single());
  },

  async update(req: Request) {
    const service = await editableService(req);
    const changes: Record<string, unknown> = {};
    if ("name" in req.body) changes.name = text(req.body.name, "Name");
    if ("session" in req.body) changes.session = session(req.body.session);
    if ("practice_at" in req.body) changes.practice_at = timestamp(req.body.practice_at, "Practice time");
    if (Object.keys(changes).length === 0) throw httpError(400, "Nothing to change");
    return unwrap(req.db.from("services").update(changes).eq("id", service.id).select("*").single());
  },

  async remove(req: Request) {
    const service = await editableService(req);
    await unwrap(req.db.from("services").delete().eq("id", service.id));
  },
};
