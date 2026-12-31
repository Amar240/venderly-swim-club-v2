import { prisma } from "./prisma";

/** Saves when someone signed in. False when their account was switched off or deleted a moment ago. */
export const recordSignIn = async (staffId: string): Promise<boolean> => {
  const { count } = await prisma.staff.updateMany({
    where: { id: staffId, isActive: true },
    data: { lastSignInAt: new Date() }
  });
  return count === 1;
};
