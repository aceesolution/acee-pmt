import { columnIdParams } from "@/server/columns/schemas";
import { makeColumnDone } from "@/server/columns/service";
import { handler, json } from "@/server/http/handler";

export const POST = handler({ params: columnIdParams }, async ({ user, params }) =>
  json({ column: await makeColumnDone(user, params.id) }),
);
