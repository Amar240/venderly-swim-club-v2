import { prisma } from "./prisma";
import { sessionClubSelect } from "./staffTokens";
import { HttpError } from "../middleware/errorHandler";

export const getActiveDemoProspect = async (clubId: string, prospectId?: string) => {
  const [club, prospect] = await Promise.all([
    prisma.club.findUnique({
      where: { id: clubId },
      select: { ...sessionClubSelect, isActive: true }
    }),
    prisma.prospect.findFirst({
      where: {
        clubId,
        expiresAt: { gt: new Date() },
        ...(prospectId ? { id: prospectId } : {})
      },
      select: { id: true, clubId: true, contactName: true, email: true, expiresAt: true }
    })
  ]);

  if (!club?.isActive || !prospect) {
    throw new HttpError(404, "DEMO_NOT_FOUND", "Demo club was not found or has expired");
  }

  return { club, prospect };
};

export const isDemoStaffEmail = (email: string): boolean => /\+demo-[a-f0-9]{12,}@/i.test(email);

export type DemoStatus = { isDemo: false } | { isDemo: true; expiresAt: Date | null };

/** Tells a demo club from a real one. `expiresAt` is null once the demo has ended. */
export const getDemoStatus = async (clubId: string): Promise<DemoStatus> => {
  const latest = await prisma.prospect.findFirst({
    where: { clubId },
    orderBy: { expiresAt: "desc" },
    select: { expiresAt: true }
  });
  if (!latest) return { isDemo: false };
  return { isDemo: true, expiresAt: latest.expiresAt > new Date() ? latest.expiresAt : null };
};

/** For demo accounts: false once the demo has expired or been deleted. */
export const isDemoActive = async (clubId: string): Promise<boolean> => {
  const status = await getDemoStatus(clubId);
  return status.isDemo && status.expiresAt !== null;
};
