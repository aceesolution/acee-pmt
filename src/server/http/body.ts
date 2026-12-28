import { ApiError } from "./errors";

/** For JSON. deploy/nginx/teamboard.conf allows more, so that this limit gives the answer. */
export const MAX_BODY_BYTES = 64 * 1024;

/** Reads the body, counting as it arrives: Content-Length can be missing or wrong. */
export async function readBody(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
    size += next.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      throw new ApiError("PAYLOAD_TOO_LARGE", "The request body is over 64 KB");
    }
    chunks.push(next.value);
  }
  return Buffer.concat(chunks);
}
