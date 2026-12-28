import { z } from "zod";

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

/** Passwords and session tokens must not cross a network unencrypted. */
function isHttpsOrLocal(url: string): boolean {
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" || ["localhost", "127.0.0.1"].includes(hostname);
}

const schema = z
  .object({
    NODE_ENV: z.string().optional(),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    APP_URL: z.url({ protocol: /^https?$/ }).transform((v) => new URL(v).origin),
    BETTER_AUTH_SECRET: z
      .string()
      .min(32)
      .refine((v) => !v.startsWith("change-me"), {
        message: "Replace the placeholder, for example with the output of `openssl rand -base64 48`",
      }),
    SMTP_HOST: z.string().min(1),
    SMTP_PORT: z.coerce.number().int().positive().max(65535),
    SMTP_SECURE: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    SMTP_USER: z.preprocess(emptyToUndefined, z.string().optional()),
    SMTP_PASSWORD: z.preprocess(emptyToUndefined, z.string().optional()),
    MAIL_FROM: z.string().min(1),
  })
  .refine((v) => Boolean(v.SMTP_USER) === Boolean(v.SMTP_PASSWORD), {
    path: ["SMTP_PASSWORD"],
    message: "Set both SMTP_USER and SMTP_PASSWORD, or neither",
  })
  .refine((v) => v.NODE_ENV !== "production" || isHttpsOrLocal(v.APP_URL), {
    path: ["APP_URL"],
    message: "Use https in production; http is only for localhost and 127.0.0.1",
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Validated environment, read on first use (not at import, so `next build` works without secrets). */
export function env(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
