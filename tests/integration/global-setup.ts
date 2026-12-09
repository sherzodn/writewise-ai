import "dotenv/config";
import { execSync } from "node:child_process";
import { createPrismaClient } from "../../src/server/db";
import { syncContent } from "../../src/server/services/content-sync";

/** Migrate the dedicated test database, wipe student data, and load content. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL must be set for integration tests");
  if (url === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
  const db = createPrismaClient(url);
  await db.$executeRawUnsafe('TRUNCATE "User", "LoginAttempt" CASCADE');
  await syncContent(db);
  await db.$disconnect();
}
