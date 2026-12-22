import type { RequestHandler } from "express";

export interface ReturnTypeOfCrudController {
  list: RequestHandler;
  read: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}
