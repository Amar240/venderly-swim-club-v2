import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/lib/prisma";
import { getTestApp } from "../helpers/app";
import { resetDb } from "../helpers/reset";
import { loginToken, seedClub, seedMembership, seedStaff } from "../helpers/seed";

/**
 * A check-in row that carries another club's id but points at our member should never exist.
 * It is the only way to see from outside whether a query is limited to the signed-in club.
 */
describe("Queries on club data stay inside the club (integration)", () => {
  let token: string;
  let primaryId: string;
  let childId: string;

  const addOtherClubsCheckin = async (personId: string, numGuests = 0) => {
    const other = await prisma.club.findUniqueOrThrow({ where: { slug: "other-club" } });
    const person = await prisma.person.findUniqueOrThrow({ where: { id: personId } });
    await prisma.checkinEvent.create({
      data: { clubId: other.id, personId, membershipId: person.membershipId, isActive: true, numGuests }
    });
  };

  beforeEach(async () => {
    await resetDb();
    const club = await seedClub();
    await prisma.club.create({ data: { name: "Other Club", slug: "other-club" } });
    token = loginToken(await seedStaff({ clubId: club.id, role: "ADMIN" }));
    const { persons } = await seedMembership({
      clubId: club.id,
      maxMembers: 2,
      persons: [
        { firstName: "Pat", lastName: "Member" },
        { firstName: "Kid", lastName: "Member" }
      ]
    });
    primaryId = persons[0]?.id ?? "";
    childId = persons[1]?.id ?? "";
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("member details count only this club's guests", async () => {
    await addOtherClubsCheckin(primaryId, 3);

    const response = await request(await getTestApp())
      .get(`/api/v1/members/${primaryId}`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.member.membership).toMatchObject({ currentGuestsInPool: 0, guestPassesUsedToday: 0 });
  });

  it("manual check-in looks only at this club's check-ins", async () => {
    await addOtherClubsCheckin(primaryId);
    await addOtherClubsCheckin(childId);

    const response = await request(await getTestApp())
      .post("/api/v1/dashboard/checkin/manual")
      .set("Authorization", `Bearer ${token}`)
      .send({ personId: primaryId });

    expect(response.status).toBe(200);
  });

  it("removing a member looks only at this club's check-ins", async () => {
    await addOtherClubsCheckin(childId);

    const response = await request(await getTestApp())
      .delete(`/api/v1/members/persons/${childId}`)
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
  });
});
