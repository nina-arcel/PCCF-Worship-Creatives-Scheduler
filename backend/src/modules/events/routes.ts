import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { eventsService } from "./service.js";

export const eventsRouter = Router();
eventsRouter.post("/", requireLeader, handle(eventsService.create, 201));
eventsRouter.put("/:group", requireLeader, handle(eventsService.update));
eventsRouter.delete("/:group", requireLeader, handle(eventsService.remove));
