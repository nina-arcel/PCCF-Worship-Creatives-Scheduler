import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { monthsService } from "./service.js";

export const monthsRouter = Router();
monthsRouter.get("/", handle(monthsService.list));
monthsRouter.post("/", requireLeader, handle(async (req) => monthsService.create(req), 201));
monthsRouter.patch("/:id", requireLeader, handle(monthsService.update));
monthsRouter.patch("/:id/stage", requireLeader, handle(async (req) => monthsService.changeStage(req)));
monthsRouter.patch("/:id/practice", requireLeader, handle(monthsService.setPractice));
monthsRouter.delete("/:id", requireLeader, handle(monthsService.remove));
