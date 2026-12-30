"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, SelectField, buttonClass } from "@/components/ui";
import { ApiClientError, errorMessage } from "@/lib/api-client";
import { useAnnounce } from "../../../../announcer";
import { useAction } from "../../../../use-action";
import { changeBoard } from "../../change-board";
import { useDraft } from "../../use-draft";
import type { CardView } from "./load-card";

type Props = {
  view: CardView;
  action: ReturnType<typeof useAction>;
  /** The pop-up closes after a save. The page stays. */
  onSaved?: () => void;
};

export function CardDetails({ view, action, onSaved }: Props) {
  const { board, list, archived } = view;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted wrap-anywhere">
        In {list}
        {archived && <strong> · This card is archived</strong>}
        {board.closed && <strong> · This board is closed</strong>}
      </p>
      <CardForm view={view} action={action} onSaved={onSaved} />
    </div>
  );
}

/** The same, on the card's own page. */
export function CardPanel({ view }: { view: CardView }) {
  return <CardDetails view={view} action={useAction()} />;
}

const projectLabel = ({ projects }: CardView, id: string | null) =>
  projects.find((project) => project.id === id)?.label ?? "No project";

/** Read-only for who may not change the card. That can begin while it is open, so what was typed is kept. */
function CardForm({ view, action, onSaved }: Props) {
  const { board, card, projects, canEdit } = view;
  const { run, pending, error } = action;
  const [title, setTitle, titleChanged] = useDraft(card.title, (text) => text.trim());
  const savedProject = card.projectId ?? "";
  const [projectId, setProjectId, projectChanged] = useDraft(savedProject, (id) => id);
  const changed = titleChanged || projectChanged;
  // The version the changes here were made to. Another action can load a newer one under them, and the server
  // has to refuse them then. Null once it did: they may replace what is loaded after that.
  const [version, setVersion] = useState<number | null>(card.version);
  if (version !== card.version && (!changed || (version === null && !pending))) setVersion(card.version);
  const announce = useAnnounce();
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  async function save() {
    // Only what was changed here, so that someone else's change to the other field stays.
    const body = {
      version: version ?? card.version,
      ...(titleChanged && { title }),
      ...(projectChanged && { projectId: projectId || null }),
    };
    const address = location.pathname;
    try {
      await changeBoard(board.id, `/cards/${card.id}`, { method: "PATCH", body });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "CONFLICT") setVersion(null);
      // After Back, this stays until the board has loaded, but its error would go with it.
      if (gone.current || location.pathname !== address) announce(`“${card.title}”: ${errorMessage(err)}`, true);
      throw err;
    }
  }

  if (!canEdit) {
    return (
      <div className="space-y-4 text-sm wrap-anywhere">
        <p>
          <span className="font-semibold">Project:</span> {projectLabel(view, card.projectId)}
        </p>
        <ErrorText>{error}</ErrorText>
        {titleChanged && <p>Title not saved: {title}</p>}
        {projectChanged && <p>Project not saved: {projectLabel(view, projectId || null)}</p>}
      </div>
    );
  }

  return (
    <form
      aria-label="Card"
      method="post"
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) void run(save, "Card saved", onSaved);
        else if (!pending) onSaved?.();
      }}
    >
      <Field
        label="Card title"
        name="title"
        required
        autoComplete="off"
        readOnly={pending}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <SelectField
        label="Project"
        name="projectId"
        aria-disabled={pending}
        value={projectId}
        onChange={(e) => {
          if (!pending) setProjectId(e.target.value);
        }}
      >
        <option value="">No project</option>
        {/* Archived since it was chosen here. It stays, so that the server can say why it was not saved. */}
        {projectId && !projects.some((project) => project.id === projectId) && (
          <option value={projectId}>Archived project</option>
        )}
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.label}
          </option>
        ))}
      </SelectField>
      <ErrorText>{error}</ErrorText>
      {error && projectChanged && (
        <p className="text-sm wrap-anywhere">Project now: {projectLabel(view, card.projectId)}</p>
      )}
      <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
        Save
      </button>
    </form>
  );
}
