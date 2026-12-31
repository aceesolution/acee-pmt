import type { CardView } from "./load-card";

export function CardDetails({ view }: { view: CardView }) {
  const { board, list, archived, card, projects } = view;
  const project = projects.find(({ id }) => id === card.projectId);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted wrap-anywhere">
        In {list}
        {archived && <strong> · This card is archived</strong>}
        {board.closed && <strong> · This board is closed</strong>}
      </p>
      <p className="text-sm wrap-anywhere">
        <span className="font-semibold">Project:</span> {project?.label ?? "No project"}
      </p>
    </div>
  );
}
