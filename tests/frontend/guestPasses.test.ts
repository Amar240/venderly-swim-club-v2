import { describe, expect, it } from "vitest";
import { countAvailablePasses, describeGuestCounts, describeWhoCameIn, limitGuests } from "../../frontend/src/lib/guestPasses";

describe("guest passes on the screens", () => {
  it("names the kinds a household has", () => {
    expect(describeGuestCounts({ adults: 2, children: 1 })).toBe("2 adult, 1 child");
    expect(describeGuestCounts({ adults: 0, children: 3 })).toBe("3 child");
    expect(describeGuestCounts({ adults: 0, children: 0 })).toBe("None");
  });

  it("counts only passes that can still be used", () => {
    expect(
      countAvailablePasses([
        { id: "1", ticketType: "adult", status: "available", usedAt: null },
        { id: "2", ticketType: "adult", status: "used", usedAt: null },
        { id: "3", ticketType: "child", status: "available", usedAt: null }
      ])
    ).toEqual({ adults: 1, children: 1 });
  });

  it("lowers the chosen guests when another tablet used a pass", () => {
    expect(limitGuests({ adults: 2, children: 1 }, { adults: 1, children: 4 })).toEqual({ adults: 1, children: 1 });
  });

  it("says who came in", () => {
    expect(describeWhoCameIn(["Ana"], { adults: 0, children: 0 })).toBe("Ana");
    expect(describeWhoCameIn(["Ana", "Ben"], { adults: 1, children: 1 })).toBe("Ana, Ben and 2 guests");
    expect(describeWhoCameIn([], { adults: 0, children: 1 })).toBe("1 guest");
  });
});
