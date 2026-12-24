import { randomUUID } from "node:crypto";
import type { Request } from "express";
import { editableMonth } from "../months/service.js";
import { requireInMonth, type Service } from "../services/service.js";
import { addDays, httpError, isoDate, text, timestamp, unwrap, uuid } from "../shared/http.js";

const MAX_DAYS = 14;

async function editableEvent(req: Request): Promise<string> {
  const group = uuid(req.params.group, "Event");
  const days = await unwrap(
    req.db.from("services").select("*").eq("event_group", group),
  ) as Service[];
  if (days.length === 0) throw httpError(404, "Event not found");
  await editableMonth(req, days[0].month_id);
  return group;
}

/** A special event is one services row per day, sharing an event_group. */
export const eventsService = {
  async create(req: Request) {
    const month = await editableMonth(req, req.body?.month_id);
    const start = isoDate(req.body.date, "Start date");
    const end = isoDate(req.body.ends_on || start, "End date");
    requireInMonth(start, month);
    if (end < start) throw httpError(400, "The end date must be on or after the start date");
    if (end > addDays(start, MAX_DAYS - 1)) {
      throw httpError(400, `An event can last up to ${MAX_DAYS} days`);
    }
    const shared = {
      month_id: month.id,
      kind: "event",
      name: text(req.body.name, "Event name"),
      practice_at: timestamp(req.body.practice_at, "Practice time"),
      event_group: randomUUID(),
    };
    const days = [];
    for (let date = start; date <= end; date = addDays(date, 1)) days.push({ ...shared, date });
    return unwrap(req.db.from("services").insert(days).select("*"));
  },

  async update(req: Request) {
    const group = await editableEvent(req);
    const changes: Record<string, unknown> = {};
    if ("name" in req.body) changes.name = text(req.body.name, "Event name");
    if ("practice_at" in req.body) changes.practice_at = timestamp(req.body.practice_at, "Practice time");
    if (Object.keys(changes).length === 0) throw httpError(400, "Nothing to change");
    return unwrap(req.db.from("services").update(changes).eq("event_group", group).select("*"));
  },

  async remove(req: Request) {
    const group = await editableEvent(req);
    await unwrap(req.db.from("services").delete().eq("event_group", group));
  },
};
