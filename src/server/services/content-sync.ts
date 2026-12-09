import type { Db } from "@/server/db";
import { CONTENT_VERSION, loadContent } from "@/content";
import { hashPassword } from "@/server/auth/password";
import { syncPromptVersions } from "./examiner";

/** Idempotently upsert all versioned content into the database. */
export async function syncContent(db: Db) {
  const content = loadContent();

  for (const s of content.skills) {
    await db.skill.upsert({ where: { code: s.code }, create: s, update: s });
  }
  const skills = await db.skill.findMany({ select: { id: true, code: true } });
  const skillId = new Map(skills.map((s) => [s.code, s.id]));

  for (const [i, c] of content.collocations.entries()) {
    const data = { ...c, sortOrder: i };
    await db.collocation.upsert({ where: { id: c.id }, create: data, update: data });
  }

  for (const e of content.exercises) {
    const { skillCode, options, distractorRationale, ...rest } = e;
    const data = {
      ...rest,
      skillId: skillId.get(skillCode)!,
      options: options ?? undefined,
      distractorRationale: distractorRationale ?? undefined,
      collocationId: e.collocationId ?? null,
      contentVersion: CONTENT_VERSION,
    };
    await db.exercise.upsert({ where: { id: e.id }, create: data, update: data });
  }

  for (const [i, v] of content.vocabulary.entries()) {
    const data = { ...v, sortOrder: i };
    await db.vocabularyItem.upsert({ where: { id: v.id }, create: data, update: data });
  }

  for (const w of content.writingPrompts) {
    const data = { ...w, visual: w.visual ?? undefined };
    await db.writingPrompt.upsert({ where: { id: w.id }, create: data, update: data });
  }

  for (const [i, p] of content.phrases.entries()) {
    const data = { ...p, sortOrder: i };
    await db.phrase.upsert({ where: { id: p.id }, create: data, update: data });
  }

  for (const t of content.openTasks) {
    const { skillCode, ...rest } = t;
    const data = {
      ...rest,
      skillId: skillId.get(skillCode)!,
      collocationId: t.collocationId ?? null,
      vocabularyItemId: t.vocabularyItemId ?? null,
      phraseFunction: t.phraseFunction ?? null,
      contentVersion: CONTENT_VERSION,
    };
    await db.openTask.upsert({ where: { id: t.id }, create: data, update: data });
  }

  await syncPromptVersions(db);

  return {
    skills: content.skills.length,
    exercises: content.exercises.length,
    collocations: content.collocations.length,
    vocabulary: content.vocabulary.length,
    writingPrompts: content.writingPrompts.length,
    phrases: content.phrases.length,
    openTasks: content.openTasks.length,
  };
}

export async function ensureStudent(
  db: Db,
  input: { email: string; password: string; displayName: string },
) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.user.findUnique({ where: { email }, include: { profile: true } });
  if (existing?.profile) return existing.profile;
  const passwordHash = await hashPassword(input.password);
  const user = existing ?? (await db.user.create({ data: { email, passwordHash } }));
  return db.studentProfile.create({ data: { userId: user.id, displayName: input.displayName } });
}
