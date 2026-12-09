import type { ReactNode } from "react";

export type LanguageMode = "BILINGUAL" | "ENGLISH_DOMINANT" | "IMMERSION";

/**
 * Uzbek support according to the student's language mode:
 * BILINGUAL → shown inline; ENGLISH_DOMINANT → available on demand; IMMERSION → hidden.
 */
export function UzText({ mode, children, label = "O'zbekcha" }: { mode: LanguageMode; children: ReactNode; label?: string }) {
  if (!children || mode === "IMMERSION") return null;
  if (mode === "BILINGUAL") {
    return (
      <p lang="uz" className="mt-1 text-sm text-slate-500">
        {children}
      </p>
    );
  }
  return (
    <details className="mt-1 text-sm text-slate-500">
      <summary className="cursor-pointer select-none text-brand-700">{label}</summary>
      <p lang="uz" className="mt-1">
        {children}
      </p>
    </details>
  );
}
