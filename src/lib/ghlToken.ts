import type { Prisma } from "@prisma/client";

export const GHL_PROVIDER = "ghl";

export const ghlIntegrationKey = (clubId: string) => ({ clubId_provider: { clubId, provider: GHL_PROVIDER } });

/** The only parts of a saved token that may leave the server. */
export const ghlTokenSelect = {
  tokenLast4: true,
  setAt: true,
  lastCheckedAt: true,
  lastCheckResult: true
} satisfies Prisma.ClubIntegrationSelect;

type SavedGhlToken = Prisma.ClubIntegrationGetPayload<{ select: typeof ghlTokenSelect }>;

export const describeGhlToken = (saved: SavedGhlToken | undefined) => ({
  isSet: saved !== undefined,
  tokenLast4: saved?.tokenLast4 ?? null,
  setAt: saved?.setAt ?? null,
  lastCheckedAt: saved?.lastCheckedAt ?? null,
  lastCheckResult: saved?.lastCheckResult ?? null
});
