import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { positionsService } from "./service.js";

export const positionsRouter = Router();
positionsRouter.get("/", handle(positionsService.list));
positionsRouter.get("/ministries", handle(positionsService.ministries));
positionsRouter.post("/", requireLeader, handle(positionsService.create, 201));
positionsRouter.put("/:id", requireLeader, handle(positionsService.update));
positionsRouter.delete("/:id", requireLeader, handle(positionsService.remove));
