import { createHash, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { editableMonth } from "../months/service.js";
import { handle, httpError } from "../shared/http.js";
import { inbox } from "./inbox.js";
import { notifications } from "./service.js";

export const notificationsRouter = Router();
notificationsRouter.get("/", handle(inbox));
notificationsRouter.use(requireLeader);
notificationsRouter.post("/remind", handle(async (req) => {
  const month = await editableMonth(req, req.body?.month_id);
  if (!month.dates_published) throw httpError(409, "Publish the dates before sending a reminder");
  return notifications.remind(month);
}));
notificationsRouter.get("/status", handle(() => notifications.status()));
notificationsRouter.post("/test", handle(async (req) => {
  if (!req.user.email) throw httpError(400, "Your account has no email address");
  await notifications.test(req.user.email);
}));

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Called by Vercel's scheduler, which sends CRON_SECRET instead of signing in. */
export const cronRouter = Router();
cronRouter.get("/deadline", handle(async (req) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(digest(req.header("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    throw httpError(401, "Authentication required");
  }
  return notifications.deadlinesPassed();
}));
