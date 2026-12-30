import { randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "./prisma";
import { HttpError } from "../middleware/errorHandler";

export const PIN_LENGTH = 6;

// The keypad's digits in order, with 0 at both ends.
const RUN_UP = "01234567890";
const RUN_DOWN = "09876543210";

/** Says why a PIN cannot be used, or null when it can. The Staff page applies the same rule in frontend/src/lib/pins.ts. */
export const getPinProblem = (pin: string): string | null => {
  if (!/^\d{6}$/.test(pin)) return "The PIN must be exactly 6 digits.";
  if (/^(\d)\1+$/.test(pin)) {
    return "This PIN is too easy to guess because it repeats the same digit. Choose a different one.";
  }
  if (RUN_UP.includes(pin) || RUN_DOWN.includes(pin)) {
    return "This PIN is too easy to guess because its digits are in order. Choose a different one.";
  }
  return null;
};

/** For choosing a PIN. Signing in checks the length only, so an easy PIN is simply a wrong one. */
export const newPinSchema = z.string().superRefine((pin, context) => {
  const problem = getPinProblem(pin);
  if (problem) context.addIssue({ code: z.ZodIssueCode.custom, message: problem });
});

/** For people who sign in by email. Hashing 32 random bytes means no PIN can ever match. */
export const createUnusablePinHash = (): Promise<string> => bcrypt.hash(randomBytes(32).toString("base64"), 10);

export type StaffPinRecord = {
  id: string;
  passwordHash: string;
};

export const findActivePinConflict = async (
  pin: string,
  staff: StaffPinRecord[],
  excludeStaffId?: string
): Promise<StaffPinRecord | null> => {
  for (const candidate of staff) {
    if (candidate.id === excludeStaffId) continue;
    if (await bcrypt.compare(pin, candidate.passwordHash)) return candidate;
  }

  return null;
};

const listActivePinRecords = (clubId: string): Promise<StaffPinRecord[]> =>
  prisma.staff.findMany({
    where: { clubId, isActive: true },
    select: { id: true, passwordHash: true }
  });

/** Looks inside one club only: a clash with another club would reveal that club's PIN. */
export const assertActivePinAvailable = async (
  clubId: string,
  pin: string,
  excludeStaffId?: string
): Promise<void> => {
  const conflict = await findActivePinConflict(pin, await listActivePinRecords(clubId), excludeStaffId);
  if (conflict) {
    throw new HttpError(409, "PIN_TAKEN", "PIN is already assigned to another active staff member");
  }
};

export const hashStaffPin = (pin: string): Promise<string> => bcrypt.hash(pin, 10);

export const generateUniqueStaffPin = async (clubId: string): Promise<{ pin: string; passwordHash: string }> => {
  const activeStaff = await listActivePinRecords(clubId);

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const pin = randomInt(0, 10 ** PIN_LENGTH).toString().padStart(PIN_LENGTH, "0");
    if (getPinProblem(pin)) continue;
    if (!(await findActivePinConflict(pin, activeStaff))) {
      return { pin, passwordHash: await hashStaffPin(pin) };
    }
  }

  throw new HttpError(503, "PIN_GENERATION_FAILED", "A unique staff PIN could not be generated");
};
