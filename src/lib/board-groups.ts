type Board = { teamId: string; starred: boolean; closedAt: Date | null };

/** The boards of the home page by heading, each board once and no empty group. Keeps the order given. */
export function groupBoards<B extends Board>(boards: B[], ownTeamId: string | null) {
  const open = boards.filter((b) => !b.closedAt);
  const unstarred = open.filter((b) => !b.starred);
  return [
    { title: "Starred", boards: open.filter((b) => b.starred) },
    { title: "Your team", boards: unstarred.filter((b) => b.teamId === ownTeamId) },
    { title: ownTeamId ? "Other teams" : "All teams", boards: unstarred.filter((b) => b.teamId !== ownTeamId) },
    { title: "Closed boards", boards: boards.filter((b) => b.closedAt) },
  ].filter((group) => group.boards.length > 0);
}
