import "dotenv/config";
import { createPrismaClient } from "../src/server/db";
import { ensureStudent, syncContent } from "../src/server/services/content-sync";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const email = process.env.SEED_STUDENT_EMAIL;
  const password = process.env.SEED_STUDENT_PASSWORD;
  if (!email || !password) throw new Error("SEED_STUDENT_EMAIL and SEED_STUDENT_PASSWORD must be set");
  if (password.length < 8) throw new Error("SEED_STUDENT_PASSWORD must be at least 8 characters");

  const db = createPrismaClient(url);
  try {
    const counts = await syncContent(db);
    console.log("Content synced:", counts);
    const profile = await ensureStudent(db, { email, password, displayName: "Salohiddin" });
    console.log(`Student ready: ${profile.displayName} (${email})`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
