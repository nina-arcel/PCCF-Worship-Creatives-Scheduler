import { createCrudService } from "../shared/crudService.js";

export const memberPositionsService = createCrudService(
  "member_positions",
  undefined,
  [
    { column: "member_id", param: "memberId" },
    { column: "position_id", param: "positionId" },
  ],
);
