import { createGhlClient, type GhlClient } from "../lib/ghlClient";
import { GHL_PROVIDER, ghlIntegrationKey } from "../lib/ghlToken";
import { prisma } from "../lib/prisma";
import { openSecret, type SealedSecret } from "../lib/secretBox";
import { HttpError } from "../middleware/errorHandler";

export const tokenNotSet = () =>
  new HttpError(409, "GHL_TOKEN_NOT_SET", "This club has no GoHighLevel token. Set one first.");

const openToken = (sealed: SealedSecret, clubId: string): string => {
  try {
    return openSecret(sealed, { clubId, provider: GHL_PROVIDER });
  } catch {
    throw new HttpError(409, "GHL_TOKEN_UNREADABLE", "The saved token can no longer be read. Replace the token.");
  }
};

/** What it takes to call GoHighLevel for a club. Throws an HttpError when that is not possible yet. */
export const connectClub = async (
  clubId: string
): Promise<{ client: GhlClient; locationId: string; ciphertext: string }> => {
  const integration = await prisma.clubIntegration.findUnique({
    where: ghlIntegrationKey(clubId),
    select: {
      ciphertext: true,
      iv: true,
      authTag: true,
      keyVersion: true,
      club: { select: { ghlLocationId: true } }
    }
  });
  if (!integration) throw tokenNotSet();
  const { club, ...sealed } = integration;
  if (!club.ghlLocationId) {
    throw new HttpError(409, "GHL_LOCATION_NOT_SET", "This club has no GoHighLevel location ID. Set it first.");
  }

  const client = createGhlClient({ token: openToken(sealed, clubId), fetch: globalThis.fetch });
  return { client, locationId: club.ghlLocationId, ciphertext: sealed.ciphertext };
};
