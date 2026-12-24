import type { Request } from "express";
import { notifications } from "../notifications/service.js";
import { addDays, httpError, isoDate, timestamp, unwrap, uuid } from "../shared/http.js";

const stages = ["collecting", "scheduling", "published", "closed"];

export type Month = {
  id: string;
  year: number;
  month: number;
  stage: string;
  dates_published: boolean;
  availability_deadline: string | null;
};

export async function readMonth(req: Request, id: string): Promise<Month> {
  return await unwrap(req.db.from("months").select("*").eq("id", uuid(id, "Month")).single()) as Month;
}

/** Reads a month a leader is about to change; closed months are a record. */
export async function editableMonth(req: Request, id: string): Promise<Month> {
  const month = await readMonth(req, id);
  if (month.stage === "closed") throw httpError(409, "This month is closed");
  return month;
}

export const monthsService = {
  list: (req: Request) => unwrap(
    req.db.from("months").select("*").order("year", { ascending: false }).order("month", { ascending: false }),
  ),

  create(req: Request) {
    const { year, month, availability_deadline: deadline } = req.body ?? {};
    if (!Number.isInteger(year) || year < 2000 || year > 2200 ||
        !Number.isInteger(month) || month < 1 || month > 12) {
      throw httpError(400, "Choose a valid month");
    }
    return unwrap(req.db.rpc("open_month", {
      target_year: year,
      target_month: month,
      deadline: timestamp(deadline, "Deadline"),
    }));
  },

  async update(req: Request) {
    const month = await editableMonth(req, req.params.id);
    const changes: Record<string, unknown> = {};
    if ("availability_deadline" in (req.body ?? {})) {
      changes.availability_deadline = timestamp(req.body.availability_deadline, "Deadline");
      // A new deadline gets its own missed-deadline email.
      changes.deadline_notice_sent_at = null;
    }
    if (req.body?.dates_published === true) changes.dates_published = true;
    if (Object.keys(changes).length === 0) throw httpError(400, "Nothing to change");
    const updated = await unwrap(
      req.db.from("months").update(changes).eq("id", month.id).select("*").single(),
    ) as Month;
    if (!month.dates_published && updated.dates_published) await notifications.datesPublished(updated);
    return updated;
  },

  async changeStage(req: Request) {
    const stage: unknown = req.body?.stage;
    if (typeof stage !== "string" || !stages.includes(stage)) {
      throw httpError(400, "Invalid month stage");
    }
    // Every stage after collecting relies on members being able to see the dates.
    const changes = stage === "collecting" ? { stage } : { stage, dates_published: true };
    const month = await readMonth(req, req.params.id);
    const updated = await unwrap(
      req.db.from("months").update(changes).eq("id", month.id).select("*").single(),
    ) as Month;
    // Reopening a closed month is not news to members.
    if (stage === "published" && month.stage !== "published" && month.stage !== "closed") {
      await notifications.schedulePublished(updated);
    }
    return updated;
  },

  /** Records the practice agreed for one weekend's services (Saturday to Friday). */
  async setPractice(req: Request) {
    const month = await editableMonth(req, req.params.id);
    const weekStart = isoDate(req.body?.week_start, "Week");
    return unwrap(
      req.db.from("services")
        .update({ practice_at: timestamp(req.body?.practice_at, "Practice time") })
        .eq("month_id", month.id)
        .eq("kind", "service")
        .gte("date", weekStart)
        .lte("date", addDays(weekStart, 6))
        .select("*"),
    );
  },

  async remove(req: Request) {
    const month = await editableMonth(req, req.params.id);
    if (month.dates_published) {
      throw httpError(409, "Members can already see this month, so it can't be deleted. Close it instead");
    }
    await unwrap(req.db.from("months").delete().eq("id", month.id));
  },
};
