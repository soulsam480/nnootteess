import { formatDate } from "@/utils/date";

const UTC_CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?(?:Z|[+-]00:00))?$/;

function formatUtcCalendarDate(match: RegExpExecArray): string | null {
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return date.toLocaleDateString(undefined, { timeZone: "UTC" });
}

export function formatClipDate(value: string | number, dateOnly = false): string {
  if (dateOnly && typeof value === "string") {
    const trimmed = value.trim();
    const match = UTC_CALENDAR_DATE.exec(trimmed);

    if (match) {
      return formatUtcCalendarDate(match) ?? trimmed;
    }
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return String(value);

  return dateOnly ? date.toLocaleDateString() : formatDate(date);
}
