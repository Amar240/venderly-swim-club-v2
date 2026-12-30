import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, randomIntMock } = vi.hoisted(() => ({
  prismaMock: { staff: { findMany: vi.fn() } },
  randomIntMock: vi.fn()
}));

vi.mock("../../src/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("node:crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:crypto")>()),
  randomInt: randomIntMock
}));

import { getPinProblem as getPinProblemInApp } from "../../frontend/src/lib/pins";
import { generateUniqueStaffPin, getPinProblem } from "../../src/lib/staffPins";

const refused = [
  ["1234", "exactly 6 digits"],
  ["12345", "exactly 6 digits"],
  ["1234567", "exactly 6 digits"],
  ["12a456", "exactly 6 digits"],
  ["000000", "same digit"],
  ["777777", "same digit"],
  ["012345", "in order"],
  ["123456", "in order"],
  ["456789", "in order"],
  ["654321", "in order"],
  ["987654", "in order"],
  ["543210", "in order"]
] as const;

describe("choosing a PIN", () => {
  it.each(refused)("refuses %s and says why", (pin, reason) => {
    expect(getPinProblem(pin)).toContain(reason);
  });

  it.each(["140719", "123457", "112233", "012346", "777778"])("allows %s", (pin) => {
    expect(getPinProblem(pin)).toBeNull();
  });

  it("gives the same answer on the Staff page as on the server", () => {
    for (const pin of [...refused.map(([value]) => value), "140719", "112233"]) {
      expect(getPinProblemInApp(pin)).toBe(getPinProblem(pin));
    }
  });
});

describe("generating a PIN", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    prismaMock.staff.findMany.mockResolvedValue([]);
  });

  it("makes 6 digits, keeps leading zeros and skips easy ones", async () => {
    randomIntMock.mockReturnValueOnce(111111).mockReturnValueOnce(123456).mockReturnValueOnce(4207);

    expect((await generateUniqueStaffPin("club_1")).pin).toBe("004207");
  });

  it("looks for clashes in that club only", async () => {
    randomIntMock.mockReturnValue(140719);

    await generateUniqueStaffPin("club_1");

    expect(prismaMock.staff.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clubId: "club_1", isActive: true } })
    );
  });
});
