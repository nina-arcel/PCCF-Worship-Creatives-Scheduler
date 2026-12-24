import assert from "node:assert/strict";
import test from "node:test";
import { hasRole } from "./authz.js";

test("leaders can access member and leader capabilities", () => {
  const leader = { access_role: "leader" as const };
  assert.equal(hasRole(leader, "member"), true);
  assert.equal(hasRole(leader, "leader"), true);
});

test("members cannot access leader capabilities", () => {
  const member = { access_role: "member" as const };
  assert.equal(hasRole(member, "member"), true);
  assert.equal(hasRole(member, "leader"), false);
});
