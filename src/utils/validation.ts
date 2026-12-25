const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function validateEmail(email: string): string | null {
  const trimmed = email.trim();
  if (!trimmed) return "Email is required.";
  if (trimmed.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return "Password is required.";
  if (password.length < 8) return "Password must be at least 8 characters.";
  if (utf8ByteLength(password) > 72) {
    return "Password must not exceed 72 UTF-8 bytes.";
  }
  return null;
}

export function validateLatitude(value: number): string | null {
  if (!Number.isFinite(value) || value < -90 || value > 90) {
    return "Latitude must be a number between -90 and 90.";
  }
  return null;
}

export function validateLongitude(value: number): string | null {
  if (!Number.isFinite(value) || value < -180 || value > 180) {
    return "Longitude must be a number between -180 and 180.";
  }
  return null;
}

export function validateRiderCapacityValue(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) {
    return "Maximum capacity must be greater than zero.";
  }
  if (value > 999999999.999) {
    return "Maximum capacity exceeds the allowed limit.";
  }
  if (Math.round(value * 1000) !== value * 1000) {
    return "Maximum capacity supports at most 3 decimal places.";
  }
  return null;
}

export function validateOrderItemDraft(item: {
  name: string;
  quantity: number;
  capacityUnits: number;
}): string | null {
  if (!item.name.trim()) return "Each item needs a name.";
  if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
    return "Item quantity must be a positive whole number.";
  }
  if (!Number.isFinite(item.capacityUnits) || item.capacityUnits <= 0) {
    return "Item capacity units must be greater than zero.";
  }
  return null;
}
