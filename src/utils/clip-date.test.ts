import { expect, test } from "bun:test";
import { formatClipDate } from "@/utils/clip-date";
import { formatDate } from "@/utils/date";

test("formatClipDate preserves date-only calendar dates regardless of timezone", () => {
  const expected = new Date(Date.UTC(2024, 4, 6)).toLocaleDateString(undefined, {
    timeZone: "UTC",
  });

  expect(formatClipDate("2024-05-06", true)).toBe(expected);
  expect(formatClipDate("2024-05-06T00:00:00+00:00", true)).toBe(expected);
  expect(formatClipDate("2024-05-06T00:00:00Z", true)).toBe(expected);
  expect(formatClipDate("2024-02-30", true)).toBe("2024-02-30");
});

test("formatClipDate formats full timestamps in the local calendar and clipped date+time", () => {
  const timestamp = "2024-05-06T18:30:00Z";

  expect(formatClipDate(timestamp, true)).toBe(new Date(timestamp).toLocaleDateString());
  expect(formatClipDate(timestamp)).toBe(formatDate(new Date(timestamp)));
  expect(formatClipDate("not a date", true)).toBe("not a date");
});

test("formatClipDate shows the right day for date-only values in America/Los_Angeles", () => {
  const helperPath = new URL("./clip-date.ts", import.meta.url).pathname;
  const script = `
    import { formatClipDate } from ${JSON.stringify(helperPath)};
    const utc = new Date(Date.UTC(2024, 4, 6)).toLocaleDateString(undefined, { timeZone: "UTC" });
    const localMidnight = new Date(Date.UTC(2024, 4, 6)).toLocaleDateString();
    const fullTimestamp = "2024-05-06T18:30:00Z";
    console.log(JSON.stringify({
      dateOnly: formatClipDate("2024-05-06", true),
      midnightUtc: formatClipDate("2024-05-06T00:00:00+00:00", true),
      full: formatClipDate(fullTimestamp, true),
      utc,
      localMidnight,
      localFull: new Date(fullTimestamp).toLocaleDateString(),
    }));
  `;
  const result = Bun.spawnSync({
    cmd: [process.execPath, "-e", script],
    env: { ...process.env, TZ: "America/Los_Angeles" },
    stdout: "pipe",
    stderr: "pipe",
  });

  expect(result.exitCode).toBe(0);
  const output = JSON.parse(result.stdout.toString().trim());

  expect(output.localMidnight).not.toBe(output.utc);
  expect(output.dateOnly).toBe(output.utc);
  expect(output.midnightUtc).toBe(output.utc);
  expect(output.full).toBe(output.localFull);
});
