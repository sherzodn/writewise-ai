import "dotenv/config";
import { execFileSync, execSync } from "node:child_process";

export const E2E_EMAIL = "e2e-student@test.local";
export const E2E_PASSWORD = "e2e-password-123";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL must be set");
  if (url === process.env.DATABASE_URL) throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "inherit" });
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/e2e/reset-db.ts", E2E_EMAIL, E2E_PASSWORD], { stdio: "inherit" });
}
