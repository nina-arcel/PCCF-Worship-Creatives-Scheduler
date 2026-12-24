import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { assignmentsService as service } from "./service.js";

export const assignmentsRouter = Router();
assignmentsRouter.get("/builder", requireLeader, handle(service.builder));
assignmentsRouter.get("/attention", requireLeader, handle(service.attention));
assignmentsRouter.get("/candidates", requireLeader, handle(service.candidates));
assignmentsRouter.post("/", requireLeader, handle(service.create, 201));
assignmentsRouter.delete("/:id", requireLeader, handle(service.remove));
assignmentsRouter.post("/:id/confirm", handle(service.confirm));
assignmentsRouter.post("/:id/not-available", handle(service.decline));

export const requestsRouter = Router();
requestsRouter.post("/", requireLeader, handle(service.ask, 201));
requestsRouter.post("/volunteer", handle(service.volunteer));
requestsRouter.post("/:id/respond", handle(service.respond));
requestsRouter.post("/:id/confirm", requireLeader, handle(service.confirmRequest));
requestsRouter.post("/:id/cancel", requireLeader, handle(service.cancelRequest));
