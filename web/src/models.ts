/**
 * Spend split by model, kept apart from React so it can be tested directly.
 * The plugin's /usage endpoint does the real grouping; groupByModel mirrors
 * it for the offline demo. The number of rows lives in config.json.
 */
import type { UsageModelRow } from "./api";

export interface ModelSession {
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
}

export type ModelLabel = { kind: "model"; name: string } | { kind: "unknown" } | { kind: "other"; count: number };

export interface ModelShare {
  row: UsageModelRow;
  label: ModelLabel;
  /** Share of the window, 0–100, by cost — or by tokens when nothing was billed. */
  pct: number;
}

export interface ModelSplit {
  byCost: boolean;
  shares: ModelShare[];
}

function rankValue(r: { estimated_cost_usd: number; input_tokens: number; output_tokens: number }): number {
  return r.estimated_cost_usd > 0 ? r.estimated_cost_usd : (r.input_tokens + r.output_tokens) / 1e9;
}

export function modelLabel(row: UsageModelRow): ModelLabel {
  if (row.other > 0) return { kind: "other", count: row.other };
  return row.model ? { kind: "model", name: row.model } : { kind: "unknown" };
}

/** Each row's share of the window. Cost when anything was billed, tokens otherwise. */
export function modelSplit(rows: UsageModelRow[]): ModelSplit {
  const cost = rows.reduce((a, r) => a + r.estimated_cost_usd, 0);
  const byCost = cost > 0;
  const total = byCost ? cost : rows.reduce((a, r) => a + r.total_tokens, 0);
  const shares = rows.map((row) => {
    const part = byCost ? row.estimated_cost_usd : row.total_tokens;
    return { row, label: modelLabel(row), pct: total > 0 ? (part / total) * 100 : 0 };
  });
  return { byCost, shares };
}

/** Sessions summed per model and ranked like /usage does, the rest folded into one row. */
export function groupByModel(sessions: ModelSession[], limit: number): UsageModelRow[] {
  const groups = new Map<string | null, UsageModelRow>();
  for (const s of sessions) {
    const name = s.model?.trim() || null;
    const g = groups.get(name) ?? {
      model: name,
      session_count: 0,
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      estimated_cost_usd: 0,
      other: 0,
    };
    g.session_count += 1;
    g.input_tokens += s.input_tokens;
    g.output_tokens += s.output_tokens;
    g.total_tokens += s.input_tokens + s.output_tokens;
    g.estimated_cost_usd += s.estimated_cost_usd;
    groups.set(name, g);
  }
  const ranked = [...groups.values()].sort(
    (a, b) => rankValue(b) - rankValue(a) || (a.model ?? "").localeCompare(b.model ?? ""),
  );
  const shown = ranked.slice(0, Math.max(1, limit));
  const rest = ranked.slice(shown.length);
  if (rest.length > 0) {
    const sum = (f: (r: UsageModelRow) => number) => rest.reduce((a, r) => a + f(r), 0);
    shown.push({
      model: null,
      session_count: sum((r) => r.session_count),
      input_tokens: sum((r) => r.input_tokens),
      output_tokens: sum((r) => r.output_tokens),
      total_tokens: sum((r) => r.total_tokens),
      estimated_cost_usd: sum((r) => r.estimated_cost_usd),
      other: rest.length,
    });
  }
  return shown;
}
