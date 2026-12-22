import assert from "node:assert/strict";
import test from "node:test";
import { hasRole, isCoordinator } from "./authz.js";

test("leaders can access member and leader capabilities", () => {
  const leader = { access_role: "leader" as const, is_coordinator: false };
  assert.equal(hasRole(leader, "member"), true);
  assert.equal(hasRole(leader, "leader"), true);
});

test("members cannot access leader capabilities", () => {
  const member = { access_role: "member" as const, is_coordinator: false };
  assert.equal(hasRole(member, "member"), true);
  assert.equal(hasRole(member, "leader"), false);
});

test("only a leader marked as coordinator can publish", () => {
  assert.equal(isCoordinator({ access_role: "leader", is_coordinator: true }), true);
  assert.equal(isCoordinator({ access_role: "leader", is_coordinator: false }), false);
  assert.equal(isCoordinator({ access_role: "member", is_coordinator: true }), false);
});
