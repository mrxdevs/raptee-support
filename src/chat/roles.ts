export const roles = [
  "Support Agent",
  "Technical Support Agent",
  "Lead Support",
  "Mini Admin",
  "Admin",
] as const;
export type StaffRole = (typeof roles)[number];
export const permissions = ["Mobile", "IoT", "Service", "Add agents"] as const;
export type Permission = (typeof permissions)[number];
export const defaults: Record<StaffRole, readonly Permission[]> = {
  "Support Agent": ["Service"],
  "Technical Support Agent": ["Mobile", "IoT"],
  "Lead Support": ["Mobile", "IoT", "Service"],
  "Mini Admin": permissions,
  Admin: permissions,
};
export function canAdd(actor: {
  admin?: boolean;
  permissions?: readonly Permission[];
}) {
  return !!actor.admin || !!actor.permissions?.includes("Add agents");
}
export function contextAllowed(tab: string, access: readonly Permission[]) {
  return (
    !["Mobile", "IoT", "Service"].includes(tab.split(" ")[0]) ||
    access.includes(tab.split(" ")[0] as Permission)
  );
}
