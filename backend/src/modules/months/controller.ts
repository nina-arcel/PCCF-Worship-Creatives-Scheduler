import type { NextFunction, Request, Response } from "express";
import { createCrudController } from "../shared/crudController.js";
import { monthsService } from "./service.js";

export const monthsController = createCrudController(monthsService);

export async function changeStage(req: Request, res: Response, next: NextFunction) {
  try {
    const stage: unknown = req.body?.stage;
    if (typeof stage !== "string" || !["collecting", "scheduling", "published", "closed"].includes(stage)) {
      res.status(400).json({ error: "Invalid month stage" });
      return;
    }
    const { data, error } = await req.db.from("months").update({ stage }).eq("id", req.params.id).select("*").single();
    if (error) throw error;
    res.json(data);
  } catch (error) {
    next(error);
  }
}
