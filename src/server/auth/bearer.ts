/**
 * Whether the request authenticates with a bearer token. Browsers send cookies and HTTP Basic
 * credentials on their own, but never a bearer token.
 */
export function isBearerRequest(headers: Headers): boolean {
  return /^bearer /i.test(headers.get("authorization") ?? "");
}
