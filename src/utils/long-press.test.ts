import { describe, expect, test } from "bun:test";
import { createLongPressClickGuard } from "@/utils/long-press";

describe("createLongPressClickGuard", () => {
  test("does not suppress clicks when never armed", () => {
    const guard = createLongPressClickGuard();

    expect(guard.consume()).toBe(false);
  });

  test("consumes only the first click after arming", () => {
    const guard = createLongPressClickGuard();

    guard.arm();

    expect(guard.consume()).toBe(true);
    expect(guard.consume()).toBe(false);
  });

  test("disarm cancels a stale armed click before the next gesture", () => {
    const guard = createLongPressClickGuard();

    guard.arm();
    guard.disarm();

    expect(guard.consume()).toBe(false);
  });
});
