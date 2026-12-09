import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { findStudentBySessionToken } from "./session-store";

export const SESSION_COOKIE = "iwm_session";

/** The signed-in student's profile, or null. Deduplicated per request. */
export const getCurrentStudent = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return findStudentBySessionToken(db, token);
});

/** Data-access guard: every protected page and action calls this; studentId never comes from the client. */
export async function requireStudent() {
  const student = await getCurrentStudent();
  if (!student) redirect("/login");
  return student;
}
