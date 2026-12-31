import { getMemberKind } from "../lib/household";
import { createPassCode, hashPassCode } from "../lib/passCodes";
import { prisma } from "../lib/prisma";
import { openSecret, sealSecret, type SealedSecret } from "../lib/secretBox";
import { HttpError } from "../middleware/errorHandler";

/** The member site expects this shape too. */
export type Pass = { id: string; name: string; kind: string; code: string };

type StaffMember = { clubId: string; staffId: string };

const passOwner = (clubId: string) => ({ clubId, provider: "pass" });
const sealedFields = { ciphertext: true, iv: true, authTag: true, keyVersion: true } as const;
const personFields = { id: true, firstName: true, lastName: true, relationship: true, age: true } as const;
type PassPerson = { id: string; firstName: string; lastName: string; relationship: string; age: number | null };

const fullName = ({ firstName, lastName }: PassPerson): string => `${firstName} ${lastName}`.trim();

const describePass = (person: PassPerson, source: string, code: string): Pass => ({
  id: person.id,
  name: fullName(person),
  kind: getMemberKind({ ...person, source }),
  code
});

const sealNewCode = (clubId: string) => {
  const code = createPassCode();
  return { code, saved: { tokenHash: hashPassCode(code), ...sealSecret(code, passOwner(clubId)) } };
};

const openCode = (sealed: SealedSecret, clubId: string): string => {
  try {
    return openSecret(sealed, passOwner(clubId));
  } catch {
    throw new HttpError(
      409,
      "PASS_UNREADABLE",
      "The saved passes can no longer be read. Ask Venderly to check this server's encryption key."
    );
  }
};

/** The pass of every active person in the household. Makes the ones that are missing. */
export const listHouseholdPasses = async (clubId: string, membershipId: string): Promise<Pass[]> => {
  const readHousehold = () =>
    prisma.membership.findFirst({
      where: { id: membershipId, clubId },
      select: {
        source: true,
        persons: {
          where: { status: "ACTIVE" },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
          select: { ...personFields, pass: { select: sealedFields } }
        }
      }
    });

  let household = await readHousehold();
  if (!household) throw new HttpError(404, "MEMBERSHIP_NOT_FOUND", "Membership was not found");

  const withoutPass = household.persons.filter(({ pass }) => !pass);
  if (withoutPass.length > 0) {
    // Two admins can ask at the same moment. The first one's codes are kept, so read them back.
    await prisma.personPass.createMany({
      data: withoutPass.map(({ id: personId }) => ({ clubId, personId, ...sealNewCode(clubId).saved })),
      skipDuplicates: true
    });
    household = (await readHousehold()) ?? household;
  }

  const { source, persons } = household;
  return persons.flatMap(({ pass, ...person }) =>
    pass ? [describePass(person, source, openCode(pass, clubId))] : []
  );
};

/** Gives the person a new code. The old one stops working at once. */
export const replacePass = async ({ clubId, staffId }: StaffMember, personId: string): Promise<Pass> => {
  const { code, saved } = sealNewCode(clubId);

  return prisma.$transaction(async (tx) => {
    const person = await tx.person.findFirst({
      where: { id: personId, clubId, status: "ACTIVE" },
      select: { ...personFields, membershipId: true, membership: { select: { source: true } } }
    });
    if (!person) throw new HttpError(404, "PERSON_NOT_FOUND", "Member was not found");

    await tx.personPass.upsert({
      where: { personId },
      create: { clubId, personId, ...saved },
      update: { ...saved, replacedAt: new Date() }
    });
    await tx.memberEditLog.create({
      data: {
        clubId,
        staffId,
        targetType: "pass_replace",
        personId,
        membershipId: person.membershipId,
        targetLabel: fullName(person),
        // Says that the pass changed, never which code it had or has.
        changes: { pass: { from: "Old pass", to: "New pass" } }
      }
    });
    return describePass(person, person.membership.source, code);
  });
};

/** The household a pass belongs to, or null for an unknown code, a replaced one or another club's. */
export const findHouseholdByCode = async (clubId: string, code: string) => {
  const pass = await prisma.personPass.findFirst({
    where: { tokenHash: hashPassCode(code), clubId, person: { status: "ACTIVE" } },
    select: {
      personId: true,
      person: {
        select: {
          membership: {
            select: {
              id: true,
              source: true,
              status: true,
              paymentStatus: true,
              persons: {
                where: { status: "ACTIVE" },
                orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
                select: { ...personFields, checkinEvents: { where: { clubId, isActive: true }, select: { id: true }, take: 1 } }
              }
            }
          }
        }
      }
    }
  });
  return pass && { personId: pass.personId, membership: pass.person.membership };
};
