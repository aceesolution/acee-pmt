import { useTyped } from "@/lib/typed";

/** What is typed in a field, kept under `key`. Until that is a change, the field follows someone else's change to `saved`. */
export function useDraft(key: string, saved: string, plain: (text: string) => string) {
  /** `before` is the saved value that the text was typed over. */
  const [draft, setDraft] = useTyped<{ text: string; before: string } | null>(key, null);
  if (draft && draft.before !== saved) {
    // Typed, but the same as the old value, or as the new one: saved after all, though its answer got lost.
    const same = [draft.before, saved].includes(plain(draft.text));
    setDraft(same ? null : { ...draft, before: saved });
  }
  const set = (text: string) => setDraft(text === saved ? null : { text, before: saved });
  return [draft?.text ?? saved, set, draft !== null && plain(draft.text) !== saved] as const;
}
