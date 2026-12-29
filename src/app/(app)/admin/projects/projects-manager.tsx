"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorText, Field, SelectField, buttonClass, panelClass, secondaryButtonClass } from "@/components/ui";
import { type Person, type ProjectDraft, assigneeOptions, projectChanges } from "@/lib/admin-changes";
import { api } from "@/lib/api-client";
import { useAction } from "../../use-action";
import { CreateTeamFirst } from "../create-team-first";

type Project = {
  id: string;
  name: string;
  clientName: string;
  teamId: string;
  defaultAssigneeId: string | null;
  archived: boolean;
};
type Team = { id: string; name: string };
type Choices = { teams: Team[]; people: Person[] };

// Cards when narrow; from @3xl one table-like grid whose rows share the columns.
const rowClass = "gap-x-4 gap-y-2 px-4 py-3 @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid @3xl:items-center";

export function ProjectsManager({ projects, teams, people }: { projects: Project[] } & Choices) {
  return (
    <div className="space-y-6">
      <CreateProject teams={teams} people={people} />
      {projects.length === 0 ? (
        <p className="text-sm text-muted">No projects yet.</p>
      ) : (
        <div className="@container">
          <div
            className={`${panelClass} overflow-clip text-sm @3xl:grid @3xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto]`}
          >
            <div aria-hidden="true" className={`${rowClass} hidden border-be border-line bg-column/60 font-semibold`}>
              <span>Project and client</span>
              <span>Team</span>
              <span>Default assignee</span>
            </div>
            <ul className="divide-y divide-line @3xl:col-span-full @3xl:grid @3xl:grid-cols-subgrid">
              {projects.map((project) => (
                <ProjectRow key={project.id} project={project} teams={teams} people={people} />
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

const EMPTY: ProjectDraft = { name: "", clientName: "", teamId: "", defaultAssigneeId: "" };

type InputsProps = Choices & {
  draft: ProjectDraft;
  onChange: (draft: ProjectDraft) => void;
  /** The assignee already stored, offered even if deactivated. */
  currentAssigneeId: string | null;
  autoFocus?: boolean;
  error: string | null;
  errorField?: string;
};

// The two inputs share their messages, such as "Enter a name", so each shows its own.
const ownsError = (field?: string) => field === "name" || field === "clientName";

function ProjectInputs({
  draft,
  onChange,
  teams,
  people,
  currentAssigneeId,
  autoFocus,
  error,
  errorField,
}: InputsProps) {
  const errorFor = (field: keyof ProjectDraft) => (error && errorField === field ? error : undefined);
  const set = (field: keyof ProjectDraft) => (e: { target: { value: string } }) =>
    onChange({ ...draft, [field]: e.target.value });

  return (
    <>
      <Field
        label="Project name"
        name="name"
        required
        autoFocus={autoFocus}
        value={draft.name}
        onChange={set("name")}
        error={errorFor("name")}
      />
      <Field
        label="Client"
        name="clientName"
        required
        value={draft.clientName}
        onChange={set("clientName")}
        error={errorFor("clientName")}
      />
      <SelectField label="Team" name="teamId" required value={draft.teamId} onChange={set("teamId")}>
        <option value="" disabled>
          Choose a team
        </option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Default assignee"
        name="defaultAssigneeId"
        value={draft.defaultAssigneeId}
        onChange={set("defaultAssigneeId")}
      >
        <option value="">Nobody</option>
        {assigneeOptions(people, currentAssigneeId).map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </SelectField>
    </>
  );
}

const inputsGrid = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-3";

function CreateProject({ teams, people }: Choices) {
  const { run, pending, error, errorField } = useAction();
  const [draft, setDraft] = useState(EMPTY);

  return (
    <form
      aria-label="Create project"
      method="post"
      className={`${panelClass} space-y-4 p-4`}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api("/projects", {
            method: "POST",
            body: { ...draft, defaultAssigneeId: draft.defaultAssigneeId || null },
          });
          setDraft(EMPTY);
        }, `Project ${draft.name.trim()} created`);
      }}
    >
      <h2 className="text-lg font-bold">New project</h2>
      <div className={inputsGrid}>
        <ProjectInputs
          draft={draft}
          onChange={setDraft}
          teams={teams}
          people={people}
          currentAssigneeId={null}
          error={error}
          errorField={errorField}
        />
        <button
          type="submit"
          disabled={teams.length === 0}
          aria-disabled={pending}
          aria-busy={pending}
          className={`${buttonClass} self-end`}
        >
          Create project
        </button>
      </div>
      {teams.length === 0 && <CreateTeamFirst>before creating a project.</CreateTeamFirst>}
      <ErrorText>{ownsError(errorField) ? null : error}</ErrorText>
    </form>
  );
}

function ProjectRow({ project, teams, people }: { project: Project } & Choices) {
  const { run, pending, error, errorField, clearError } = useAction();
  // `from` is what the edit started from, so only what the admin changed is sent.
  const [editing, setEditing] = useState<{ from: Project; draft: ProjectDraft } | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (editing || pending || !refocus.current) return;
    editButton.current?.focus();
    refocus.current = false;
  }, [editing, pending]);

  const patch = (body: object, success: string, onSuccess?: () => void) =>
    run(() => api(`/projects/${project.id}`, { method: "PATCH", body }), success, onSuccess);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const changes = projectChanges(editing.from, editing.draft);
    if (!changes) {
      clearError();
      return setEditing(null);
    }
    void patch(changes, `Saved changes to ${editing.draft.name.trim()}`, () => setEditing(null));
  }

  const teamName = teams.find((t) => t.id === project.teamId)?.name ?? "Unknown team";
  const assignee = assigneeOptions(people, project.defaultAssigneeId).find((o) => o.id === project.defaultAssigneeId);

  return (
    <li className={`${rowClass} ${project.archived ? "bg-board/60 text-muted" : ""}`}>
      {editing ? (
        <form
          aria-label={`Edit ${editing.from.name}`}
          method="post"
          className="space-y-3 @3xl:col-span-full"
          onSubmit={save}
        >
          <div className={inputsGrid}>
            <ProjectInputs
              draft={editing.draft}
              onChange={(draft) => setEditing({ ...editing, draft })}
              teams={teams}
              people={people}
              currentAssigneeId={editing.from.defaultAssigneeId}
              autoFocus
              error={error}
              errorField={errorField}
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" aria-disabled={pending} aria-busy={pending} className={buttonClass}>
              Save
            </button>
            <button
              type="button"
              disabled={pending}
              className={`${secondaryButtonClass} min-h-11`}
              onClick={() => {
                clearError();
                setEditing(null);
              }}
            >
              Cancel
            </button>
          </div>
          <ErrorText>{ownsError(errorField) ? null : error}</ErrorText>
        </form>
      ) : (
        <>
          <div className="min-w-0">
            <p className="text-base font-semibold wrap-anywhere">
              {project.name}
              {project.archived && <span className="ms-2 rounded-md bg-column px-1.5 py-0.5 text-xs">Archived</span>}
            </p>
            <p className="text-muted wrap-anywhere">{project.clientName}</p>
          </div>
          <p className="mbs-2 min-w-0 wrap-anywhere @3xl:mbs-0">
            <span className="text-muted @3xl:sr-only">Team: </span>
            {teamName}
          </p>
          <p className="min-w-0 wrap-anywhere">
            <span className="text-muted @3xl:sr-only">Default assignee: </span>
            {assignee?.label ?? <span className="text-muted">Nobody</span>}
          </p>
          <div className="mbs-3 flex flex-wrap gap-2 @3xl:mbs-0 @3xl:justify-end">
            <button
              ref={editButton}
              type="button"
              disabled={pending}
              className={secondaryButtonClass}
              aria-label={`Edit ${project.name}`}
              onClick={() => {
                clearError();
                refocus.current = true;
                setEditing({
                  from: project,
                  draft: { ...project, defaultAssigneeId: project.defaultAssigneeId ?? "" },
                });
              }}
            >
              Edit
            </button>
            <button
              type="button"
              aria-disabled={pending}
              className={`${secondaryButtonClass} min-w-20`}
              aria-label={`${project.archived ? "Restore" : "Archive"} ${project.name}`}
              onClick={() =>
                patch({ archived: !project.archived }, `${project.name} ${project.archived ? "restored" : "archived"}`)
              }
            >
              {project.archived ? "Restore" : "Archive"}
            </button>
          </div>
          {error && (
            <div className="mbs-2 @3xl:col-span-full @3xl:mbs-0">
              <ErrorText>{error}</ErrorText>
            </div>
          )}
        </>
      )}
    </li>
  );
}
