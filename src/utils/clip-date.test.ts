import { expect, test } from "bun:test";
import { formatClipPublishedDate, formatClipTimestamp } from "@/utils/clip-date";

test("formatClipPublishedDate uses readable month names and preserves calendar dates", () => {
  expect(formatClipPublishedDate("2024-05-06")).toBe("May 6, 2024");
  expect(formatClipPublishedDate("2024-05-06T00:00:00+00:00")).toBe("May 6, 2024");
  expect(formatClipPublishedDate("2024-05-06T00:00:00Z")).toBe("May 6, 2024");
  expect(formatClipPublishedDate("2024-05-06T00:00:00.000+00:00")).toBe("May 6, 2024");
  expect(formatClipPublishedDate("2024-12-01")).toBe("December 1, 2024");
  expect(formatClipTimestamp("2024-05-06")).toBe("May 6, 2024");
});

test("invalid clip dates render as empty strings", () => {
  expect(formatClipPublishedDate("2024-02-30")).toBe("");
  expect(formatClipPublishedDate("not a date")).toBe("");
  expect(formatClipPublishedDate("")).toBe("");
  expect(formatClipTimestamp("not a date")).toBe("");
  expect(formatClipTimestamp(Number.NaN)).toBe("");
});

test("formatClipPublishedDate keeps full timestamps on their local readable date", () => {
  const timestamp = "2024-05-06T18:30:00Z";
  const expected = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(timestamp));

  expect(formatClipPublishedDate(timestamp)).toBe(expected);
});

test("clip dates stay correct in America/Los_Angeles", () => {
  const helperPath = new URL("./clip-date.ts", import.meta.url).pathname;
  const script = `
    import { formatClipPublishedDate, formatClipTimestamp } from ${JSON.stringify(helperPath)};
    console.log(JSON.stringify({
      dateOnly: formatClipPublishedDate("2024-05-06"),
      midnightUtc: formatClipPublishedDate("2024-05-06T00:00:00+00:00"),
      fullPublished: formatClipPublishedDate("2024-05-06T18:30:00Z"),
      clipped: formatClipTimestamp("2026-12-24T10:00:00Z"),
      naiveLocalMidnight: new Date(Date.UTC(2024, 4, 6)).toLocaleDateString(),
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

  expect(output.naiveLocalMidnight).not.toBe("May 6, 2024");
  expect(output.dateOnly).toBe("May 6, 2024");
  expect(output.midnightUtc).toBe("May 6, 2024");
  expect(output.fullPublished).toBe("May 6, 2024");
  expect(output.clipped).toBe("Dec 24, 2026, 2:00 AM");
});
