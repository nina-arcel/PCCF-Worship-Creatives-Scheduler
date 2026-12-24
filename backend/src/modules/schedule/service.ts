import type { Request } from "express";
import { hasRole } from "../../authz.js";
import type { SlotRequest } from "../assignments/service.js";
import { fetchAll, httpError, unwrap, uuid } from "../shared/http.js";
import { formatSummary, type ScheduleRow } from "./summary.js";

const readSchedule = (req: Request, column: "month_id" | "service_id" | "member_id", value: string) =>
  fetchAll<ScheduleRow>((from, to) =>
    req.db.from("published_schedule").select("*").eq(column, value).order("id").range(from, to));

function timeZone(req: Request) {
  const zone = typeof req.query.tz === "string" ? req.query.tz : "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    throw httpError(400, "Unknown time zone");
  }
}

function requireRows(rows: ScheduleRow[]) {
  if (rows.length === 0) throw httpError(404, "There is no published schedule to copy yet");
  return rows;
}

export const scheduleService = {
  /** The signed-in member's roles, requests and open slots they could fill. */
  async mine(req: Request) {
    const [assignments, requests, openSlots] = await Promise.all([
      readSchedule(req, "member_id", req.user.id),
      unwrap(req.db.from("slot_requests").select("*").eq("member_id", req.user.id)
        .in("status", ["pending", "accepted"]).order("created_at")) as Promise<SlotRequest[]>,
      unwrap(req.db.rpc("open_slots")),
    ]);
    const [services, positions] = await Promise.all([
      unwrap(req.db.from("services").select("*").in("id", requests.map((item) => item.service_id))),
      unwrap(req.db.from("positions").select("*").in("id", requests.map((item) => item.position_id))),
    ]);
    return {
      assignments,
      open_slots: openSlots,
      requests: requests.flatMap((request) => {
        const service = services.find(({ id }) => id === request.service_id);
        if (!service) return [];
        return [{
          id: request.id,
          status: request.status,
          volunteered: request.volunteered,
          position_name: positions.find(({ id }) => id === request.position_id)?.name ?? "",
          service_name: service.name,
          session: service.session,
          date: service.date,
          practice_at: service.practice_at,
        }];
      }),
    };
  },

  published: async (req: Request) => readSchedule(req, "month_id", uuid(req.query.month_id, "Month")),

  async monthSummary(req: Request) {
    const rows = requireRows(await readSchedule(req, "month_id", uuid(req.params.id, "Month")));
    return { text: formatSummary(rows, timeZone(req)) };
  },

  /** For leaders, and for whoever is Program Coordinator of this service. */
  async serviceSummary(req: Request) {
    const rows = await readSchedule(req, "service_id", uuid(req.params.id, "Service"));
    const coordinates = rows.some((row) => row.member_id === req.user.id &&
      row.role_tag === "program_coordinator" && ["assigned", "confirmed"].includes(row.status));
    if (!hasRole(req.user, "leader") && !coordinates) {
      throw httpError(403, "Only leaders and this service's Program Coordinator can copy the schedule");
    }
    return { text: formatSummary(requireRows(rows), timeZone(req)) };
  },
};
