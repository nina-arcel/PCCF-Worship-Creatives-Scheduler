import { createCrudService } from "../shared/crudService.js";

export const eventsService = createCrudService("services", { column: "kind", value: "event" });
