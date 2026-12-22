import express, { type ErrorRequestHandler } from "express";
import { authenticate } from "./middleware/authenticate.js";
import { eventsRouter } from "./modules/events/routes.js";
import { memberPositionsRouter } from "./modules/member-positions/routes.js";
import { membersRouter } from "./modules/members/routes.js";
import { monthsRouter } from "./modules/months/routes.js";
import { positionsRouter } from "./modules/positions/routes.js";
import { servicesRouter } from "./modules/services/routes.js";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  const origin = req.header("origin");
  if (origin && origin === process.env.FRONTEND_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization,Content-Type");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
app.use("/api", authenticate);
app.get("/api/me", (req, res) => res.json(req.user));
app.use("/api/members", membersRouter);
app.use("/api/positions", positionsRouter);
app.use("/api/member-positions", memberPositionsRouter);
app.use("/api/months", monthsRouter);
app.use("/api/services", servicesRouter);
app.use("/api/events", eventsRouter);
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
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
  const message = status >= 500
    ? "Service unavailable"
    : status === 403
    ? "Request denied"
    : "Request could not be completed";
  res.status(status).json({ error: message });
};
app.use(errorHandler);

export default app;
