import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/db/client";
import { invites, projects, teams, user } from "@/db/schema";

async function createTeam(): Promise<string> {
  const [team] = await db.insert(teams).values({ name: "Development" }).returning();
  return team.id;
}

const deleteTeam = (id: string) => db.delete(teams).where(eq(teams.id, id));

describe("team deletion", () => {
  it("is refused while a user belongs to the team", async () => {
    const teamId = await createTeam();
    await db.insert(user).values({ name: "M", email: "m@test.local", teamId });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "users_team_id_teams_id_fk" },
    });
  });

  it("is refused while an invite points at the team", async () => {
    const teamId = await createTeam();
    const [inviter] = await db.insert(user).values({ name: "A", email: "a@test.local" }).returning();
    await db.insert(invites).values({
      email: "new@test.local",
      role: "member",
      teamId,
      tokenHash: "hash",
      invitedBy: inviter.id,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "invites_team_id_teams_id_fk" },
    });
  });

  it("is refused while a project belongs to the team", async () => {
    const teamId = await createTeam();
    await db.insert(projects).values({ name: "Website", clientName: "Acme", teamId });

    await expect(deleteTeam(teamId)).rejects.toMatchObject({
      cause: { code: "23503", constraint: "projects_team_id_teams_id_fk" },
    });
  });
});
