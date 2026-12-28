import { createAuthClient } from "better-auth/react";

// As in api-client.ts: the reset page's address holds a secret, so send no more than the origin.
export const authClient = createAuthClient({ fetchOptions: { referrerPolicy: "strict-origin" } });
