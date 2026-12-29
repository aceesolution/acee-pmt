/** The boards of the home page by heading, each board once and no empty group. Keeps the order given. */
export function groupBoards<B extends { teamId: string; starred: boolean }>(boards: B[], ownTeamId: string | null) {
  const isOwn = (board: B) => board.teamId === ownTeamId;
  return [
    { title: "Starred", boards: boards.filter((b) => b.starred) },
    { title: "Your team", boards: boards.filter((b) => !b.starred && isOwn(b)) },
    { title: ownTeamId ? "Other teams" : "All teams", boards: boards.filter((b) => !b.starred && !isOwn(b)) },
  ].filter((group) => group.boards.length > 0);
}
