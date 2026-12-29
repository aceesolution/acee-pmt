import { boardIdParams } from "@/server/boards/schemas";
import { getArchive } from "@/server/boards/service";
import { handler, json } from "@/server/http/handler";

export const GET = handler({ params: boardIdParams }, async ({ params }) => json(await getArchive(params.id)));
