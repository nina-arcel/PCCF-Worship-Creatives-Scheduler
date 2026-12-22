import { createCrudService } from "../shared/crudService.js";

export const servicesService = createCrudService("services", { column: "kind", value: "service" });
