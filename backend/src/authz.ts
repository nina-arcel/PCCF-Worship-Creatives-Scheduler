export type AccessRole = "member" | "leader";

export interface AccessProfile {
  access_role: AccessRole;
}

export function hasRole(profile: AccessProfile, role: AccessRole): boolean {
  return profile.access_role === "leader" || role === "member";
}
