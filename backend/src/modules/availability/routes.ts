import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { availabilityService } from "./service.js";

export const availabilityRouter = Router();
availabilityRouter.get("/me", handle(availabilityService.mine));
availabilityRouter.put("/me", handle(availabilityService.saveMine));
availabilityRouter.get("/team", requireLeader, handle(availabilityService.team));
availabilityRouter.put("/members/:memberId", requireLeader, handle(availabilityService.saveForMember));
