import "dotenv/config";
import { createPrismaClient } from "../../src/server/db";
import { ensureStudent, syncContent } from "../../src/server/services/content-sync";

// Run via tsx from global-setup: wipes student data in the TEST database and seeds the E2E student.
async function main() {
  const url = process.env.TEST_DATABASE_URL!;
  const [email, password] = process.argv.slice(2);
  const db = createPrismaClient(url);
  await db.$executeRawUnsafe('TRUNCATE "User", "LoginAttempt" CASCADE');
  await syncContent(db);
  await ensureStudent(db, { email, password, displayName: "Salohiddin" });
  await db.$disconnect();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
