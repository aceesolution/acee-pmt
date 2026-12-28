import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { MAILPIT_URL, e2eEnv } from "./env";

const START_TIMEOUT_MS = 60_000;
// Longer than pg-boss's 30 s graceful stop.
const STOP_TIMEOUT_MS = 35_000;

export default async function globalSetup() {
  const env = { ...process.env, ...e2eEnv };
  const mailpit = await fetch(`${MAILPIT_URL}/api/v1/info`).catch(() => undefined);
  if (!mailpit?.ok) {
    throw new Error(`Mailpit is not answering at ${MAILPIT_URL}. Run: docker compose -f compose.dev.yaml up -d`);
  }
  execFileSync("pnpm", ["exec", "tsx", "scripts/e2e-seed.ts"], { stdio: "inherit", env });
  return startWorker(env);
}

/** Starts the email worker, and returns the function that stops it. */
async function startWorker(env: NodeJS.ProcessEnv): Promise<() => Promise<void>> {
  // Node itself, not `pnpm worker`: a signal to pnpm can leave the worker running.
  const worker = spawn(process.execPath, ["--import", "tsx", "src/worker/index.ts"], {
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  // In case the test runner ends without running the teardown.
  const killWithRunner = () => worker.kill("SIGKILL");
  process.on("exit", killWithRunner);

  try {
    await ready(worker);
  } catch (err) {
    worker.kill("SIGKILL");
    throw err;
  }

  return async () => {
    process.off("exit", killWithRunner);
    if (worker.exitCode !== null || worker.signalCode !== null) {
      console.error("the e2e worker had already stopped before the end of the run");
      return;
    }
    const exited = new Promise((resolve) => worker.once("exit", resolve));
    worker.kill("SIGTERM");
    const timer = setTimeout(killWithRunner, STOP_TIMEOUT_MS);
    await exited;
    clearTimeout(timer);
  };
}

function ready(worker: ChildProcess): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = (reason: string) => {
      clearTimeout(timer);
      reject(new Error(`The e2e worker ${reason}. See its output above.`));
    };
    const timer = setTimeout(() => fail(`was not ready after ${START_TIMEOUT_MS / 1000} s`), START_TIMEOUT_MS);
    worker.once("error", (err) => fail(`could not be started (${err.message})`));
    worker.once("exit", (code, signal) => fail(`stopped while starting (${signal ?? `exit code ${code}`})`));
    worker.stdout!.on("data", (chunk: Buffer) => {
      process.stdout.write(chunk);
      if (chunk.includes("worker ready")) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}
