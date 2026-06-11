// Small helpers for typed, fail-fast access to environment variables.
//
// Server-only secrets are read lazily through `requireEnv` so importing a module
// in a context where the var is absent does not throw at import time. Call the
// getter at the point of use instead.

export { DEFAULT_CITY as CITY } from "./types";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function optionalEnv(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

// Public-facing base URL, used to build unsubscribe + item links. Matches the
// APP_URL convention used by src/email.ts.
export function appUrl(): string {
  return optionalEnv("APP_URL", "http://localhost:3000").replace(/\/$/, "");
}
