import { useState } from "react";
import { useTyped } from "@/lib/typed";

/** What is typed in a field, kept under `key`. Until that is a change, the field follows someone else's change to `saved`. */
export function useDraft(key: string, saved: string, plain: (text: string) => string) {
  const [draft, setDraft] = useTyped<string | null>(key, null);
  const [before, setBefore] = useState(saved);
  if (saved !== before) {
    setBefore(saved);
    // Typed, but the same as the old value, or as the new one: saved after all, though its answer got lost.
    if (draft !== null && [before, saved].includes(plain(draft))) setDraft(null);
  }
  const set = (value: string) => setDraft(value === saved ? null : value);
  return [draft ?? saved, set, draft !== null && plain(draft) !== saved] as const;
}
