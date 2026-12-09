"use client";

import { useActionState } from "react";
import { Alert, Button } from "@/components/ui";
import { LANGUAGE_MODE_LABEL } from "@/components/labels";
import { updatePreferencesAction, type PrefsState } from "../actions";

export function PreferencesForm({ languageMode, dailyMinutes }: { languageMode: keyof typeof LANGUAGE_MODE_LABEL; dailyMinutes: number }) {
  const [state, action, pending] = useActionState<PrefsState, FormData>(updatePreferencesAction, { error: null, saved: false });
  return (
    <form action={action} className="space-y-6">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.saved && <Alert tone="success">Preferences saved.</Alert>}
      <fieldset>
        <legend className="font-medium">Language support</legend>
        <p className="mb-3 text-sm text-slate-600">Move towards English as your comprehension grows. You can change this at any time.</p>
        <div className="space-y-2">
          {(Object.keys(LANGUAGE_MODE_LABEL) as (keyof typeof LANGUAGE_MODE_LABEL)[]).map((m) => (
            <label key={m} className="flex cursor-pointer items-start gap-3 rounded-lg p-3 ring-1 ring-slate-200 has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-600">
              <input type="radio" name="languageMode" value={m} defaultChecked={languageMode === m} className="mt-1 accent-brand-600" />
              <span>
                <span className="block font-medium">{LANGUAGE_MODE_LABEL[m].label}</span>
                <span className="block text-sm text-slate-600">{LANGUAGE_MODE_LABEL[m].hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="dailyMinutes" className="font-medium">
          Daily study time (minutes)
        </label>
        <p className="mb-2 text-sm text-slate-600">Used for tomorrow&apos;s plan onwards. Today&apos;s plan is not changed.</p>
        <input id="dailyMinutes" name="dailyMinutes" type="number" min={30} max={180} step={5} defaultValue={dailyMinutes} className="w-32 rounded-lg border border-slate-300 px-3 py-2" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
