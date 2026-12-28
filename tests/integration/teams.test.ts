import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { PATCH } from "@/app/api/v1/teams/[id]/route";
import { GET, POST } from "@/app/api/v1/teams/route";
import { db } from "@/db/client";
import { teams } from "@/db/schema";
import { call } from "./helpers/http";
import { loginAs } from "./helpers/users";

const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000";

type Headers = Record<string, string>;

const create = (headers: Headers, body: unknown) => call(POST, { method: "POST", headers, body });
const rename = (headers: Headers, id: string, body: unknown) =>
  call(PATCH, { method: "PATCH", headers, params: { id }, body });

async function insertTeam(name: string) {
  const [team] = await db.insert(teams).values({ name }).returning();
  return team;
}

const storedNames = async () => (await db.select().from(teams)).map((t) => t.name).sort();

describe("teams API", () => {
  it("lets an admin create a team and anyone list teams", async () => {
    const admin = await loginAs("admin");
    const created = await create(admin.headers, { name: "Development" });
    expect(created.status).toBe(201);
    expect(created.body.team).toMatchObject({ name: "Development" });

    const member = await loginAs("member");
    const list = await call(GET, { headers: member.headers });
    expect(list.status).toBe(200);
    expect(list.body.teams.map((t: { name: string }) => t.name)).toEqual(["Development"]);
  });

  it("lists teams without regard to case, with accented letters beside the plain ones", async () => {
    for (const name of ["Zebra", "apple", "मिडिया", "Émile", "Banana", "echo", "Fox"]) await insertTeam(name);
    const { headers } = await loginAs("member");
    const list = await call(GET, { headers });
    expect(list.body.teams.map((t: { name: string }) => t.name)).toEqual([
      "apple",
      "Banana",
      "echo",
      "Émile",
      "Fox",
      "Zebra",
      "मिडिया",
    ]);
  });

  it("forbids non-admins from creating teams", async () => {
    const lead = await loginAs("team_lead");
    const res = await create(lead.headers, { name: "Media" });
    expect(res.status).toBe(403);
    expect(await storedNames()).toEqual([]);
  });

  it("forbids a team lead from renaming a team", async () => {
    const lead = await loginAs("team_lead");
    const team = await insertTeam("Media");
    const res = await rename(lead.headers, team.id, { name: "Design" });
    expect(res.status).toBe(403);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it("rejects a duplicate team name with 409", async () => {
    const admin = await loginAs("admin");
    await create(admin.headers, { name: "Media" });
    const res = await create(admin.headers, { name: "Media" });
    expect(res.status).toBe(409);
  });

  it("renames a team and updates updated_at", async () => {
    const admin = await loginAs("admin");
    const before = await insertTeam("Media");

    const renamed = await rename(admin.headers, before.id, { name: "Design" });
    expect(renamed.status).toBe(200);
    expect(renamed.body.team).toEqual({ id: before.id, name: "Design" });

    const [after] = await db.select().from(teams).where(eq(teams.id, before.id));
    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
  });

  it("returns 404 when renaming an unknown id", async () => {
    const admin = await loginAs("admin");
    const res = await rename(admin.headers, UNKNOWN_ID, { name: "X" });
    expect(res.status).toBe(404);
  });

  it("returns 422 when renaming an id that is not a UUID", async () => {
    const admin = await loginAs("admin");
    const res = await rename(admin.headers, "not-a-uuid", { name: "X" });
    expect(res.status).toBe(422);
  });

  it("requires a session", async () => {
    expect((await call(GET)).status).toBe(401);
  });
});

describe.each(["POST", "PATCH"] as const)("team name rules on %s", (method) => {
  /** Sends `body` as a new team, or as a rename of an existing team called "Original". */
  async function send(body: unknown) {
    const { headers } = await loginAs("admin");
    if (method === "POST") return create(headers, body);
    const team = await insertTeam("Original");
    return rename(headers, team.id, body);
  }

  it.each([
    ["a plain name", "Media", "Media"],
    ["surrounding spaces, stored trimmed", "  Media  ", "Media"],
    ["60 characters", "a".repeat(60), "a".repeat(60)],
    ["60 characters inside spaces", `  ${"a".repeat(60)}  `, "a".repeat(60)],
    ["punctuation", "R&D / Media", "R&D / Media"],
    ["Nepali text", "मिडिया", "मिडिया"],
    ["digits", "Team 1", "Team 1"],
    ["a zero-width joiner", "क्\u200dष", "क्\u200dष"],
    ["a joined emoji", "Dev \u{1F469}\u200d\u{1F4BB}", "Dev \u{1F469}\u200d\u{1F4BB}"],
  ])("accepts %s", async (_label, name, stored) => {
    const res = await send({ name });
    expect(res.status).toBe(method === "POST" ? 201 : 200);
    expect(res.body.team.name).toBe(stored);
    expect(await storedNames()).toEqual([stored]);
  });

  const required = "Enter a name";
  const tooLong = "Use 60 characters or fewer";
  const control = "Remove line breaks, tabs and other control characters";
  const noLetter = "Include at least one letter or number";

  it.each([
    ["a missing name", {}, required],
    ["a null name", { name: null }, required],
    ["a numeric name", { name: 5 }, required],
    ["an empty name", { name: "" }, required],
    ["a blank name", { name: "   " }, required],
    ["61 characters", { name: "a".repeat(61) }, tooLong],
    ["a NUL inside the name", { name: "Med\u0000ia" }, control],
    ["a newline inside the name", { name: "Med\nia" }, control],
    ["a tab inside the name", { name: "Med\tia" }, control],
    ["a line separator inside the name", { name: "Med\u2028ia" }, control],
    ["a paragraph separator inside the name", { name: "Med\u2029ia" }, control],
    ["a right-to-left override inside the name", { name: "Med\u202eia" }, control],
    ["a bidi isolate inside the name", { name: "Med\u2066ia" }, control],
    ["a right-to-left mark inside the name", { name: "Med\u200fia" }, control],
    ["punctuation only", { name: "---" }, noLetter],
    ["a zero-width space only", { name: "\u200b" }, noLetter],
  ])("rejects %s with 422", async (_label, body, message) => {
    const res = await send(body);
    expect(res.status).toBe(422);
    expect(res.body.error.details.issues).toEqual([{ path: "name", message }]);
    expect(await storedNames()).toEqual(method === "POST" ? [] : ["Original"]);
  });
});

describe("team name uniqueness", () => {
  it("lets a team change the case of its own name", async () => {
    const admin = await loginAs("admin");
    const team = await insertTeam("media");
    const res = await rename(admin.headers, team.id, { name: "Media" });
    expect(res.status).toBe(200);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it("refuses to create another team's name in a different case", async () => {
    const admin = await loginAs("admin");
    await insertTeam("Media");
    const res = await create(admin.headers, { name: "mEDIA" });
    expect(res.status).toBe(409);
    expect(await storedNames()).toEqual(["Media"]);
  });

  it.each([
    ["the same case", "Media"],
    ["a different case", "media"],
  ])("refuses to rename to another team's name in %s", async (_label, name) => {
    const admin = await loginAs("admin");
    await insertTeam("Media");
    const design = await insertTeam("Design");
    const res = await rename(admin.headers, design.id, { name });
    expect(res.status).toBe(409);
    expect(await storedNames()).toEqual(["Design", "Media"]);
  });

  it.each([
    ["the same case", "Media"],
    ["a different case", "media"],
  ])("gives one 201 and one 409 for two simultaneous creates in %s", async (_label, second) => {
    const admin = await loginAs("admin");
    const results = await Promise.all([
      create(admin.headers, { name: "Media" }),
      create(admin.headers, { name: second }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await storedNames()).toHaveLength(1);
  });
});
