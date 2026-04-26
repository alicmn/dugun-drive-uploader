import { DEVICE_ID_STORAGE_KEY } from "@/lib/constants";
import { sanitizeDeviceId } from "@/lib/file";

function generateDeviceId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

export function getOrCreateDeviceId(): string {
  try {
    const currentValue = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);

    if (currentValue) {
      return sanitizeDeviceId(currentValue);
    }
  } catch {
    return generateDeviceId();
  }

  const deviceId = generateDeviceId();

  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, deviceId);
  } catch {
    return deviceId;
  }

  return deviceId;
}

