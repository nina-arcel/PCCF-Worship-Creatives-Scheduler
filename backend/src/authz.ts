export type AccessRole = "member" | "leader";

export interface AccessProfile {
  access_role: AccessRole;
  is_coordinator: boolean;
}

export function hasRole(profile: AccessProfile, role: AccessRole): boolean {
  return profile.access_role === "leader" || role === "member";
}

export function isCoordinator(profile: AccessProfile): boolean {
  return profile.access_role === "leader" && profile.is_coordinator;
}
