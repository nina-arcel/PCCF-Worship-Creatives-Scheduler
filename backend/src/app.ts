import express, { type ErrorRequestHandler } from "express";
import { authenticate } from "./middleware/authenticate.js";
import { accountRouter } from "./modules/account/routes.js";
import { assignmentsRouter, requestsRouter } from "./modules/assignments/routes.js";
import { availabilityRouter } from "./modules/availability/routes.js";
import { eventsRouter } from "./modules/events/routes.js";
import { memberPositionsRouter } from "./modules/member-positions/routes.js";
import { membersRouter } from "./modules/members/routes.js";
import { monthsRouter } from "./modules/months/routes.js";
import { cronRouter, notificationsRouter } from "./modules/notifications/routes.js";
import { positionsRouter } from "./modules/positions/routes.js";
import { rulesRouter } from "./modules/rules/routes.js";
import { scheduleRouter } from "./modules/schedule/routes.js";
import { servicesRouter } from "./modules/services/routes.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api/cron", cronRouter);
app.use("/api", authenticate);
app.use("/api/me", accountRouter);
app.use("/api/members", membersRouter);
app.use("/api/positions", positionsRouter);
app.use("/api/member-positions", memberPositionsRouter);
app.use("/api/months", monthsRouter);
app.use("/api/services", servicesRouter);
app.use("/api/events", eventsRouter);
app.use("/api/availability", availabilityRouter);
app.use("/api/assignments", assignmentsRouter);
app.use("/api/requests", requestsRouter);
app.use("/api/schedule", scheduleRouter);
app.use("/api/rules", rulesRouter);
app.use("/api/notifications", notificationsRouter);
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// Database errors people can act on. P0001 messages come from our own SQL functions.
function databaseMessage(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  if (error.code === "P0001" && "message" in error) return String(error.message);
  if (error.code === "23505") return "That already exists";
  if (error.code === "23503") return "This is still in use, so it can't be removed";
  return undefined;
}

const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  const conflict = databaseMessage(error);
  if (conflict) {
    res.status(409).json({ error: conflict });
    return;
  }
  console.error("API request failed", error);
  const status =
    typeof error === "object" && error !== null && "status" in error &&
    typeof error.status === "number"
      ? error.status
      : typeof error === "object" && error !== null && "code" in error &&
          error.code === "42501"
        ? 403
      : typeof error === "object" && error !== null && "code" in error
        ? error.code === "PGRST116" ? 404 : 400
        : 500;
  const message =
    typeof error === "object" && error !== null &&
      "publicMessage" in error && typeof error.publicMessage === "string"
      ? error.publicMessage
      : status >= 500
        ? "Service unavailable"
        : status === 403
          ? "Request denied"
          : "Request could not be completed";
  res.status(status).json({ error: message });
};
app.use(errorHandler);

export default app;
