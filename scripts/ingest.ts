// Manual ingest runner. Run with `npm run ingest`.
//
// Loads .env.local (if present), runs the ingest pipeline once, and prints a
// summary. The same code path is invoked by the cron route in production.

import { runIngest } from "../src/pipeline/ingest";

// Load .env.local then .env if present (Node >= 20.12 built-in; no dependency).
for (const file of [".env.local", ".env"]) {
  try {
    (process as NodeJS.Process & { loadEnvFile?: (p: string) => void }).loadEnvFile?.(file);
  } catch {
    // File absent — env may be provided by the shell/host instead.
  }
}

async function main(): Promise<void> {
  process.stdout.write("Starting ingest (Corona, -14d..+30d)...\n");
  const result = await runIngest();
  process.stdout.write("\nIngest complete:\n");
  process.stdout.write(`  events fetched:        ${result.eventsFetched}\n`);
  process.stdout.write(`  meetings changed:      ${result.meetingsChanged}\n`);
  process.stdout.write(`  items upserted:        ${result.itemsUpserted}\n`);
  process.stdout.write(`  item errors:           ${result.itemErrors}\n`);
  process.stdout.write(`  items classified:      ${result.classified}\n`);
  process.stdout.write(`  classify failures:     ${result.classifyFailed}\n`);
  process.stdout.write(
    `  est. classify cost:    $${result.estimatedClassifyCostUsd.toFixed(4)}\n`,
  );
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Ingest failed: ${message}\n`);
  process.exit(1);
});
