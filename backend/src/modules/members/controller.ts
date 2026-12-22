import { createCrudController } from "../shared/crudController.js";
import { membersService } from "./service.js";

export const membersController = createCrudController(membersService);
