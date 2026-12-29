import { ApiError, emailAddress, parseHours, phoneNumber, requiredText, timezoneName, websiteUrl } from "@/lib/api";
import type { NewLocation } from "@/lib/db";
import type { Location } from "@/lib/types";

export function locationSettings(body: Record<string, unknown>, existing?: Location): NewLocation {
  if ("is_default" in body && typeof body.is_default !== "boolean") throw new ApiError(400, "is_default must be a boolean.");
  return {
    name: existing && !("name" in body) ? existing.name : requiredText(body.name, "name", 120),
    address: existing && !("address" in body) ? existing.address : requiredText(body.address, "address", 300),
    phone: "phone" in body ? body.phone == null || body.phone === "" ? null : phoneNumber(body.phone) : existing?.phone ?? null,
    ...("bookingUrl" in body ? { bookingUrl: websiteUrl(body.bookingUrl, "Online booking URL", { preserveFragment: true }) ?? undefined } : {}),
    email: "notification_email" in body
      ? body.notification_email == null || body.notification_email === "" ? null : emailAddress(body.notification_email, "notification_email")
      : existing?.email ?? null,
    timezone: "timezone" in body ? timezoneName(body.timezone) : existing?.timezone ?? "UTC",
    office_hours: "hours" in body ? parseHours(body.hours) : existing?.office_hours ?? {},
    is_default: typeof body.is_default === "boolean" ? body.is_default : existing?.is_default ?? false,
  };
}
