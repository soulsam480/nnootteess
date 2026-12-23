import { describe, expect, test } from "bun:test";
import { choosePopoverPlacement } from "@/utils/popover";

describe("choosePopoverPlacement", () => {
  test("keeps the popover below when it fits", () => {
    expect(choosePopoverPlacement({ height: 75, bottom: 678.8 }, { top: 682.8 }, 720, 4)).toBe(
      "bottom",
    );
  });

  test("flips the popover above when it overflows below and fits above", () => {
    expect(choosePopoverPlacement({ height: 75, bottom: 790.8 }, { top: 682.8 }, 720, 4)).toBe(
      "top",
    );
  });

  test("allows an exact fit above the source", () => {
    expect(choosePopoverPlacement({ height: 145, bottom: 800 }, { top: 149 }, 720, 4)).toBe("top");
  });

  test("falls back to below when neither side fits", () => {
    expect(choosePopoverPlacement({ height: 145, bottom: 860 }, { top: 40 }, 720, 4)).toBe(
      "bottom",
    );
  });
});
