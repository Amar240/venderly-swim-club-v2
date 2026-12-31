import { describe, expect, it } from "vitest";
import { chooseGuestPasses, describeShortage } from "../../src/lib/guestPassChoice";

const pass = (id: string, ticketType: string, day: number) => ({ id, ticketType, createdAt: new Date(Date.UTC(2026, 5, day)) });
const available = [pass("adult-new", "adult", 9), pass("child-new", "child", 8), pass("adult-old", "adult", 1), pass("child-old", "child", 2)];

describe("choosing guest passes", () => {
  it("uses the oldest pass of each kind first", () => {
    expect(chooseGuestPasses(available, { adults: 1, children: 1 })).toEqual(["adult-old", "child-old"]);
    expect(chooseGuestPasses(available, { adults: 2, children: 0 })).toEqual(["adult-old", "adult-new"]);
  });

  it("keeps one fixed order for passes added at the same moment", () => {
    expect(chooseGuestPasses([pass("b", "adult", 1), pass("a", "adult", 1)], { adults: 1, children: 0 })).toEqual(["a"]);
  });

  it("does not use one kind for the other", () => {
    expect(chooseGuestPasses(available, { adults: 3, children: 0 })).toBeNull();
    expect(chooseGuestPasses(available, { adults: 0, children: 3 })).toBeNull();
  });

  it("chooses nothing for no guests", () => {
    expect(chooseGuestPasses(available, { adults: 0, children: 0 })).toEqual([]);
  });

  it("says how many are left of each kind that is short", () => {
    expect(describeShortage({ adults: 1, children: 5 }, { adults: 2, children: 1 })).toBe("Only 1 adult guest pass is left.");
    expect(describeShortage({ adults: 0, children: 2 }, { adults: 1, children: 3 })).toBe(
      "No adult guest passes are left. Only 2 child guest passes are left."
    );
  });
});
