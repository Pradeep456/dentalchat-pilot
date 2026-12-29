import type { Day, OfficeHours } from "@/lib/types";

const days: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function clockMinutes(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new RangeError("Office hours must be in HH:mm format.");
  }
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function formatClock(value: string) {
  const minutes = clockMinutes(value);
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export function getOfficeHours(officeHours: OfficeHours, timezone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value;
  const day = dayNames.indexOf(value("weekday") ?? "");
  const minutes = Number(value("hour")) * 60 + Number(value("minute"));
  const today = officeHours[days[day]] ?? [];
  const yesterday = officeHours[days[(day + 6) % days.length]] ?? [];
  const isOpen = today.some(({ open, close }) => {
    const start = clockMinutes(open);
    const end = clockMinutes(close);
    return minutes >= start && (start > end || minutes < end);
  }) || yesterday.some(({ open, close }) => {
    const start = clockMinutes(open);
    const end = clockMinutes(close);
    return start > end && minutes < end;
  });

  const hoursSummary = days.map((key, index) => {
    const intervals = officeHours[key] ?? [];
    return `${dayNames[index]}: ${intervals.map(({ open, close }) =>
      `${formatClock(open)}–${formatClock(close)}${open > close ? " (next day)" : ""}`,
    ).join(", ") || "Closed"}`;
  }).join("\n");
  const hasHours = days.some((key) => officeHours[key]?.length);

  return {
    isOpen,
    statusText: !hasHours
      ? "Office hours have not been published. You can still leave an inquiry."
      : isOpen ? "The office is currently open." : "The office is currently closed, but you can still leave an inquiry.",
    hoursSummary: hasHours ? hoursSummary : "Office hours not available.",
  };
}
