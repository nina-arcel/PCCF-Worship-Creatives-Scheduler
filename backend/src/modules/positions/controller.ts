import { createCrudController } from "../shared/crudController.js";
import { positionsService } from "./service.js";

export const positionsController = createCrudController(positionsService);
