// Agenda-item classification using Claude Haiku.
//
// For each unclassified agenda item we ask claude-haiku-4-5-20251001 to extract
// a small, fixed JSON shape: categories, a 1-5 significance score, any street
// addresses mentioned, a one-paragraph plain-English summary, and a status.
//
// Design constraints (from the spec):
//   - Use the Haiku model for cheap extraction.
//   - Skip items that are already classified.
//   - Isolate errors per item so one failure never aborts the batch.
//   - Keep total Anthropic spend under $1 per run via a hard token budget.

import Anthropic from "@anthropic-ai/sdk";
import { enqueueReview, saveClassification } from "./db";
import { DEFAULT_CITY, type AgendaItem } from "./types";

// Note: this module defines a stricter, category-typed Classification for the
// extraction step; it is structurally assignable to the broader
// `Classification` in types.ts that db.saveClassification consumes.

const MODEL = "claude-haiku-4-5-20251001";

// Haiku pricing (USD per million tokens). Used only to estimate spend so we can
// stop before exceeding the per-run budget. Update if pricing changes.
const PRICE_INPUT_PER_MTOK = 1.0;
const PRICE_OUTPUT_PER_MTOK = 5.0;

// Hard ceiling per run. We stop classifying once the estimate crosses this.
const RUN_BUDGET_USD = 1.0;

const MAX_OUTPUT_TOKENS = 400;

// The fixed set of categories we ask the model to choose from. Keeping this
// closed makes downstream filtering (alerts, briefs) reliable.
export const CATEGORIES = [
  "development",
  "housing",
  "zoning",
  "public-safety",
  "budget-finance",
  "transportation",
  "utilities-water",
  "parks-recreation",
  "environment",
  "governance",
  "contracts-procurement",
  "personnel",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export interface Classification {
  categories: Category[];
  significance: number; // 1..5
  addresses: string[];
  summary: string;
  status: string;
}

let client: Anthropic | null = null;
function getAnthropic(): Anthropic {
  if (client) return client;
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("Missing ANTHROPIC_API_KEY environment variable.");
  client = new Anthropic({ apiKey });
  return client;
}

function estimateCostUsd(inputTokens: number, outputTokens: number): number {
  return (
    (inputTokens / 1_000_000) * PRICE_INPUT_PER_MTOK +
    (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_MTOK
  );
}

// Build the text we hand to the model from an item's fields. We include only
// the descriptive fields, never anything we don't actually have.
function itemToPrompt(item: AgendaItem): string {
  const parts: string[] = [];
  if (item.agenda_number) parts.push(`Agenda #: ${item.agenda_number}`);
  if (item.matter_type) parts.push(`Type: ${item.matter_type}`);
  if (item.matter_file) parts.push(`File: ${item.matter_file}`);
  if (item.title) parts.push(`Title: ${item.title}`);
  if (item.matter_name) parts.push(`Matter: ${item.matter_name}`);
  if (item.action_text) parts.push(`Action: ${item.action_text}`);
  if (item.agenda_note) parts.push(`Agenda note: ${item.agenda_note}`);
  if (item.minutes_note) parts.push(`Minutes note: ${item.minutes_note}`);
  if (item.matter_status) parts.push(`Matter status: ${item.matter_status}`);
  return parts.join("\n");
}

const SYSTEM_PROMPT = `You classify items from City of Corona, California local-government meeting agendas.

Return ONLY a single JSON object, no prose, no code fences, with exactly these keys:
- "categories": array of 1-3 strings from this fixed list: ${CATEGORIES.join(", ")}
- "significance": integer 1-5, where 1 = routine/ceremonial and 5 = major public impact (large spending, rezoning, new ordinances, public-safety policy)
- "addresses": array of street addresses or named locations explicitly mentioned; [] if none. Do NOT invent addresses.
- "summary": one plain-English sentence a resident would understand. No jargon. Do NOT add facts not present in the input.
- "status": short status such as "proposed", "approved", "tabled", "informational", or "unknown" if not stated.

Base everything strictly on the provided text. Never fabricate details.`;

// Extract a JSON object from the model's text, tolerating accidental fences.
function parseClassification(text: string): Classification {
  let raw = text.trim();
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  }
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("no JSON object in model output");

  const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;

  const categories = Array.isArray(parsed.categories)
    ? parsed.categories
        .map((c) => String(c))
        .filter((c): c is Category => (CATEGORIES as readonly string[]).includes(c))
    : [];

  let significance = Number(parsed.significance);
  if (!Number.isFinite(significance)) significance = 1;
  significance = Math.min(5, Math.max(1, Math.round(significance)));

  const addresses = Array.isArray(parsed.addresses)
    ? parsed.addresses.map((a) => String(a)).filter((a) => a.length > 0)
    : [];

  const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
  const status = typeof parsed.status === "string" ? parsed.status.trim() : "unknown";

  return {
    categories: categories.length > 0 ? categories : ["other"],
    significance,
    addresses,
    summary,
    status: status || "unknown",
  };
}

// Classify a single item. Returns the classification, or null if the input was
// too empty to classify. Throws on API/parse errors (callers isolate).
export async function classifyItem(item: AgendaItem): Promise<Classification | null> {
  const userText = itemToPrompt(item);
  if (userText.trim().length === 0) return null;

  const res = await getAnthropic().messages.create({
    model: MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userText }],
  });

  const textBlock = res.content.find((b) => b.type === "text");
  const text = textBlock && textBlock.type === "text" ? textBlock.text : "";
  const classification = parseClassification(text);

  return classification;
}

export interface ClassifyRunResult {
  attempted: number;
  classified: number;
  skipped: number;
  failed: number;
  estimatedCostUsd: number;
}

// Classify a batch of items, persisting each result. Stops early if the
// estimated spend would exceed RUN_BUDGET_USD. Per-item errors are caught and
// routed to the review queue; they never abort the run.
export async function classifyItems(
  items: AgendaItem[],
  city: string = DEFAULT_CITY,
): Promise<ClassifyRunResult> {
  const result: ClassifyRunResult = {
    attempted: 0,
    classified: 0,
    skipped: 0,
    failed: 0,
    estimatedCostUsd: 0,
  };

  for (const item of items) {
    // Skip already-classified items (idempotency).
    if (item.classified_at) {
      result.skipped++;
      continue;
    }

    // Budget guard: stop before we risk crossing the ceiling.
    if (result.estimatedCostUsd >= RUN_BUDGET_USD) {
      break;
    }

    result.attempted++;
    try {
      const classification = await classifyItem(item);

      if (!classification) {
        result.skipped++;
        continue;
      }

      await saveClassification(item.id, classification);

      // Low-confidence / empty summaries get a human review flag but are still
      // saved so the pipeline stays idempotent.
      if (classification.summary.length === 0) {
        await enqueueReview({
          city,
          agenda_item_id: item.id,
          brief_id: null,
          reason: "empty-summary",
          status: "pending",
          payload: { title: item.title },
        }).catch(() => {});
      }

      result.classified++;
    } catch (err) {
      result.failed++;
      const message = err instanceof Error ? err.message : String(err);
      // Isolate: log to review queue, keep going.
      await enqueueReview({
        city,
        agenda_item_id: item.id,
        brief_id: null,
        reason: `classify-error: ${message}`,
        status: "pending",
        payload: { title: item.title },
      }).catch(() => {});
    }

    // Rough running estimate (typical item: ~600 input, ~150 output tokens).
    result.estimatedCostUsd += estimateCostUsd(600, 150);
  }

  return result;
}
