import dotenv from "dotenv";

dotenv.config({ path: ".env.local", override: true });
dotenv.config();

import { execSync } from "node:child_process";
import bcrypt from "bcrypt";
import { PrismaClient, type StaffRole } from "@prisma/client";

const prisma = new PrismaClient();

const WEDGEWOOD_CLUB_ID = "9dd5014c-8c15-4959-869c-2f61dc80c8af";
const VENDERLY_CLUB_ID = "5b0c1c0e-7d0a-4c39-9a53-3f2e8a6d4b17";
const BCRYPT_ROUNDS = 10;
const DEV_DATABASE_NAME = "swimclub_dev";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const staffSeeds = [
  {
    clubId: WEDGEWOOD_CLUB_ID,
    email: "admin@wedgewood.com",
    name: "Wedgewood Admin",
    pin: "987610",
    role: "ADMIN" as StaffRole,
    isPlatformAdmin: false
  },
  {
    clubId: WEDGEWOOD_CLUB_ID,
    email: "staff@wedgewood.com",
    name: "Wedgewood Staff",
    pin: "202658",
    role: "STAFF" as StaffRole,
    isPlatformAdmin: false
  },
  {
    clubId: VENDERLY_CLUB_ID,
    email: "amarnath@venderly.test",
    name: "Amarnath",
    pin: "730418",
    role: "ADMIN" as StaffRole,
    isPlatformAdmin: true
  }
];

const getDevDatabaseUrl = (): string => {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to seed local dev data.");
  }

  if (!new RegExp(`/${DEV_DATABASE_NAME}(\\?|$)`).test(databaseUrl)) {
    throw new Error(`Refusing to seed local dev data: DATABASE_URL must point at ${DEV_DATABASE_NAME}.`);
  }

  // This script makes a Venderly admin, so a database of the same name on another machine is refused too.
  if (!LOCAL_HOSTS.includes(new URL(databaseUrl).hostname)) {
    throw new Error("Refusing to seed local dev data: DATABASE_URL must point at this computer.");
  }

  return databaseUrl;
};

const main = async (): Promise<void> => {
  const databaseUrl = getDevDatabaseUrl();

  console.log(`Applying migrations to ${DEV_DATABASE_NAME}...`);
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit"
  });

  const club = await prisma.club.upsert({
    where: { id: WEDGEWOOD_CLUB_ID },
    update: {
      name: "Wedgewood Swim Club",
      slug: "wedgewood",
      maxCapacity: 80,
      isActive: true
    },
    create: {
      id: WEDGEWOOD_CLUB_ID,
      name: "Wedgewood Swim Club",
      slug: "wedgewood",
      maxCapacity: 80,
      isActive: true
    },
    select: { id: true, name: true, slug: true, maxCapacity: true }
  });

  const venderlyClub = { name: "Venderly", slug: "venderly", isActive: true, isInternal: true };
  const homeClub = await prisma.club.upsert({
    where: { id: VENDERLY_CLUB_ID },
    update: venderlyClub,
    create: { id: VENDERLY_CLUB_ID, ...venderlyClub },
    select: { id: true, name: true, slug: true }
  });

  const staffResults = [];

  for (const staff of staffSeeds) {
    const passwordHash = await bcrypt.hash(staff.pin, BCRYPT_ROUNDS);
    // accountPasswordHash is left out on purpose, so seeding again keeps a password already set.
    const result = await prisma.staff.upsert({
      where: { email: staff.email },
      update: {
        clubId: staff.clubId,
        name: staff.name,
        role: staff.role,
        isPlatformAdmin: staff.isPlatformAdmin,
        isActive: true,
        passwordHash
      },
      create: {
        clubId: staff.clubId,
        email: staff.email,
        name: staff.name,
        role: staff.role,
        isPlatformAdmin: staff.isPlatformAdmin,
        isActive: true,
        passwordHash
      },
      select: { email: true, name: true, role: true, isActive: true, isPlatformAdmin: true }
    });
    staffResults.push(result);
  }

  console.log("Local dev seed restored.");
  console.log(`Club: ${club.name} (${club.id}), slug=${club.slug}, capacity=${club.maxCapacity}`);
  console.log(`Club: ${homeClub.name} (${homeClub.id}), slug=${homeClub.slug}, home club for Venderly admins`);
  for (const staff of staffResults) {
    console.log(
      `Staff: ${staff.email}, role=${staff.role}, active=${staff.isActive}, venderlyAdmin=${staff.isPlatformAdmin}`
    );
  }
};

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown local seed failure";
    console.error(message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
