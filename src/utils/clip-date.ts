type ClipDateValue = string | number;

interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

type ParsedCalendarDate =
  | { type: "not-calendar" }
  | { type: "invalid" }
  | { type: "calendar"; date: Date };

const CLIP_DATE_LOCALE = "en-US";
const NARROW_NO_BREAK_SPACE = /\u202f/g;
const UTC_CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?(?:Z|[+-]00:00))?$/;

const UTC_LONG_DATE_FORMATTER = new Intl.DateTimeFormat(CLIP_DATE_LOCALE, {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const LOCAL_LONG_DATE_FORMATTER = new Intl.DateTimeFormat(CLIP_DATE_LOCALE, {
  month: "long",
  day: "numeric",
  year: "numeric",
});
const LOCAL_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat(CLIP_DATE_LOCALE, {
  month: "short",
  day: "numeric",
  year: "numeric",
});
const LOCAL_TIME_FORMATTER = new Intl.DateTimeFormat(CLIP_DATE_LOCALE, {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function parseCalendarDateParts(value: unknown): CalendarDateParts | null {
  if (typeof value !== "string") return null;

  const match = UTC_CALENDAR_DATE.exec(value.trim());

  if (!match) return null;

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function toValidUtcDate({ year, month, day }: CalendarDateParts): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const isValid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;

  return isValid ? date : null;
}

function parseCalendarDate(value: unknown): ParsedCalendarDate {
  const parts = parseCalendarDateParts(value);

  if (!parts) return { type: "not-calendar" };

  const date = toValidUtcDate(parts);

  return date ? { type: "calendar", date } : { type: "invalid" };
}

function parseInstant(value: ClipDateValue): Date | null {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

function formatLongDate(date: Date): string {
  return LOCAL_LONG_DATE_FORMATTER.format(date);
}

function formatShortDateTime(date: Date): string {
  const time = LOCAL_TIME_FORMATTER.format(date).replace(NARROW_NO_BREAK_SPACE, " ");

  return `${LOCAL_SHORT_DATE_FORMATTER.format(date)}, ${time}`;
}

function formatClipDateValue(
  value: ClipDateValue,
  formatLocalDate: (date: Date) => string,
): string {
  const calendarDate = parseCalendarDate(value);

  if (calendarDate.type === "calendar") return UTC_LONG_DATE_FORMATTER.format(calendarDate.date);
  if (calendarDate.type === "invalid") return "";

  const instant = parseInstant(value);

  return instant ? formatLocalDate(instant) : "";
}

export function formatClipPublishedDate(value: ClipDateValue): string {
  return formatClipDateValue(value, formatLongDate);
}

export function formatClipTimestamp(value: ClipDateValue): string {
  return formatClipDateValue(value, formatShortDateTime);
}
