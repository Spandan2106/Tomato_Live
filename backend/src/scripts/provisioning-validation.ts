export type ProvisioningAction =
  | "CREATE_RIDER"
  | "CREATE_ADMIN"
  | "APPROVE_RIDER";

export const parseProvisioningAction = (
  value: string
): ProvisioningAction | null => {
  const action = value.trim().toUpperCase();
  return action === "CREATE_RIDER" ||
    action === "CREATE_ADMIN" ||
    action === "APPROVE_RIDER"
    ? action
    : null;
};

export const validateProvisioningRiderCapacity = (
  value: string
): number | null => {
  if (!/^\d+$/.test(value.trim())) {
    return null;
  }

  const capacity = Number(value.trim());
  return Number.isSafeInteger(capacity) &&
    capacity > 0 &&
    capacity <= 999999999
    ? capacity
    : null;
};

export const provisioningRoleForAction = (
  action: ProvisioningAction
): "RIDER" | "ADMIN" | null =>
  action === "CREATE_RIDER"
    ? "RIDER"
    : action === "CREATE_ADMIN"
      ? "ADMIN"
      : null;
