import { createRateLimiter } from "@/server/http/rate-limit";

/**
 * Stops flooding, not guessing: a token has 256 random bits. 60 per IP per 15 minutes, because
 * successful accepts count too and staff who join together share the office address.
 * Shared by the route and its tests, which reset it.
 */
export const acceptLimiter = createRateLimiter({ max: 60, windowMs: 15 * 60 * 1000 });
