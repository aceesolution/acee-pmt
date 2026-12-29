/** Next.js runs this once when the server starts, but not during `next build`, which has no settings. */
export async function register(): Promise<void> {
  // The app has no Edge code, but Next.js compiles this file for Edge too, where process.exit is missing.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkSettings } = await import("./instrumentation-node");
    checkSettings();
  }
}
