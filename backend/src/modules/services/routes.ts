import { Router } from "express";
import { requireLeader } from "../../middleware/authenticate.js";
import { handle } from "../shared/http.js";
import { servicesService } from "./service.js";

export const servicesRouter = Router();
servicesRouter.get("/", handle(servicesService.list));
servicesRouter.post("/", requireLeader, handle(servicesService.create, 201));
servicesRouter.put("/:id", requireLeader, handle(servicesService.update));
servicesRouter.delete("/:id", requireLeader, handle(servicesService.remove));
