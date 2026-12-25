import type { NextFunction, Request, Response } from "express";
import { membersService } from "./service.js";

function run(
  operation: "list" | "read" | "create" | "update" | "remove" | "resendInvite",
  status = 200,
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await membersService[operation](req);
      res.status(status).json(result);
    } catch (error) {
      next(error);
    }
  };
}

export const membersController = {
  list: run("list"),
  read: run("read"),
  create: run("create", 201),
  update: run("update"),
  remove: run("remove"),
  resendInvite: run("resendInvite"),
};
