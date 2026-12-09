"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/server/db";
import { attemptLogin, createSession, deleteSession } from "@/server/auth/session-store";
import { SESSION_COOKIE } from "@/server/auth/current";

const LoginSchema = z.object({
  email: z.email().max(200),
  password: z.string().min(1).max(200),
});

export type LoginState = { error: string | null };

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = LoginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { error: "Enter a valid email and password." };

  const result = await attemptLogin(db, parsed.data.email, parsed.data.password);
  if (!result.ok) {
    return {
      error:
        result.reason === "rate_limited"
          ? "Too many failed attempts. Please wait 15 minutes and try again."
          : "Invalid email or password.",
    };
  }
  const { token, expiresAt } = await createSession(db, result.userId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  redirect("/");
}

export async function logoutAction() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(db, token);
  store.delete(SESSION_COOKIE);
  redirect("/login");
}
