import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/server/db";

export type Tx = Prisma.TransactionClient;
export type DbOrTx = Db | Tx;

/** Minimal student identity passed into services (always from the server session). */
export interface StudentCtx {
  id: string;
  timezone: string;
  languageMode: "BILINGUAL" | "ENGLISH_DOMINANT" | "IMMERSION";
  dailyMinutes: number;
  diagnosticCompletedAt: Date | null;
}

export class ServiceError extends Error {
  constructor(
    public code: "NOT_FOUND" | "FORBIDDEN" | "INVALID" | "CONFLICT" | "LIMIT" | "UNAVAILABLE",
    message: string,
  ) {
    super(message);
  }
}
