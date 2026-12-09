import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentStudent } from "@/server/auth/current";
import { Card } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getCurrentStudent()) redirect("/");
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <Card className="w-full max-w-sm">
        <h1 className="text-xl font-semibold">IELTS Writing Master</h1>
        <p className="mb-6 mt-1 text-sm text-slate-600">Sign in to continue your training.</p>
        <LoginForm />
      </Card>
    </main>
  );
}
