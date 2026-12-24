import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { scheduleService } from "./service.js";

export const scheduleRouter = Router();
scheduleRouter.get("/", handle(scheduleService.published));
scheduleRouter.get("/mine", handle(scheduleService.mine));
scheduleRouter.get("/months/:id/summary", requireLeader, handle(scheduleService.monthSummary));
scheduleRouter.get("/services/:id/summary", handle(scheduleService.serviceSummary));
