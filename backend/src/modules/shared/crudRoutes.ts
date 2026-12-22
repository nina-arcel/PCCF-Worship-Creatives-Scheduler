import { Router } from "express";
import type { ReturnTypeOfCrudController } from "./types.js";
import { requireLeader } from "../../middleware/authenticate.js";

export function createCrudRoutes(
  controller: ReturnTypeOfCrudController,
  options: { readOnly?: boolean; itemPath?: string } = {},
) {
  const router = Router();
  const itemPath = options.itemPath ?? "/:id";
  router.get("/", controller.list);
  router.get(itemPath, controller.read);
  if (!options.readOnly) {
    router.post("/", requireLeader, controller.create);
    router.put(itemPath, requireLeader, controller.update);
    router.delete(itemPath, requireLeader, controller.remove);
  }
  return router;
}
