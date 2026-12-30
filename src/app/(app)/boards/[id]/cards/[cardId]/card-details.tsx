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
  const { board, list, archived, canEdit, card } = view;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted wrap-anywhere">
        In {list}
        {archived && <strong> · This card is archived</strong>}
        {board.closed && <strong> · This board is closed</strong>}
      </p>
      {canEdit ? (
        <CardForm view={view} action={action} onSaved={onSaved} />
      ) : (
        <>
          <p className="text-sm wrap-anywhere">
            <span className="font-semibold">Project:</span> {projectLabel(view, card.projectId)}
          </p>
          {/* The board was closed while this was being saved, for example. */}
          <ErrorText>{action.error}</ErrorText>
        </>
      )}
    </div>
  );
}

/** The same, on the card's own page. */
export function CardPanel({ view }: { view: CardView }) {
  return <CardDetails view={view} action={useAction()} />;
}

const projectLabel = ({ projects }: CardView, id: string | null) =>
  projects.find((project) => project.id === id)?.label ?? "No project";

function CardForm({ view, action, onSaved }: Props) {
  const { board, card, projects } = view;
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
    try {
      await changeBoard(board.id, `/cards/${card.id}`, { method: "PATCH", body });
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "CONFLICT") setVersion(null);
      if (gone.current) announce(`“${card.title}”: ${errorMessage(err)}`, true);
      throw err;
    }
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
