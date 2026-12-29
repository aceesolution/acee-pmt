import { env } from "@/lib/env";

/** Ends the process with a readable message when a setting is missing or wrong. */
export function checkSettings(): void {
  try {
    env();
  } catch (err) {
    console.error((err as Error).message);
    // Next.js would log a thrown error and keep running, with every request failing.
    process.exit(1);
  }
}
