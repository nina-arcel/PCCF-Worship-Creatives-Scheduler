import type { NextFunction, Request, Response } from "express";
import type { CrudService } from "./crudService.js";

export function createCrudController(service: CrudService) {
  const run = (operation: keyof CrudService, status = 200) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const result = await service[operation](req);
        if (operation === "remove") {
          res.status(204).end();
          return;
        }
        res.status(status).json(result);
      } catch (error) {
        next(error);
      }
    };

  return {
    list: run("list"),
    read: run("read"),
    create: run("create", 201),
    update: run("update"),
    remove: run("remove"),
  };
}
