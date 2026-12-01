import { describe, expect, it } from "vitest";
import type { UsageModelRow } from "./api";
import CONFIG from "./config.json";
import { handleDemoRequest } from "./demo";
import { groupByModel, modelLabel, modelSplit, type ModelSession } from "./models";

const STATUS_TAB = import.meta.glob("./tabs/StatusTab.tsx", { query: "?raw", import: "default", eager: true }) as Record<
  string,
  string
>;

const row = (model: string | null, cost: number, tokens = 100, other = 0, sessions = 1): UsageModelRow => ({
  model,
  session_count: sessions,
  input_tokens: tokens,
  output_tokens: 0,
  total_tokens: tokens,
  estimated_cost_usd: cost,
  other,
});

const session = (model: string | null, cost: number, inTok = 100, outTok = 10): ModelSession => ({
  model,
  input_tokens: inTok,
  output_tokens: outTok,
  estimated_cost_usd: cost,
});

describe("model split", () => {
  it("gives each model its share of the cost", () => {
    const { byCost, shares } = modelSplit([row("a", 3), row("b", 1)]);
    expect(byCost).toBe(true);
    expect(shares.map((s) => s.pct)).toEqual([75, 25]);
  });

  it("falls back to tokens when nothing was billed", () => {
    const { byCost, shares } = modelSplit([row("a", 0, 900), row("b", 0, 100)]);
    expect(byCost).toBe(false);
    expect(shares.map((s) => s.pct)).toEqual([90, 10]);
  });

  it("returns zero shares for an empty window instead of dividing by zero", () => {
    expect(modelSplit([row("a", 0, 0)]).shares[0].pct).toBe(0);
    expect(modelSplit([]).shares).toEqual([]);
  });

  it("labels named, unknown and folded rows", () => {
    expect(modelLabel(row("opus", 1))).toEqual({ kind: "model", name: "opus" });
    expect(modelLabel(row(null, 1))).toEqual({ kind: "unknown" });
    expect(modelLabel(row(null, 1, 100, 3))).toEqual({ kind: "other", count: 3 });
  });
});

describe("group by model", () => {
  const sessions = [
    session("opus", 1.5),
    session("opus", 0.5),
    session("sonnet", 0.75),
    session("haiku", 0.01),
    session(" ", 0.2),
    session(null, 0.1),
  ];

  it("sums each model and ranks by cost", () => {
    const rows = groupByModel(sessions, 10);
    expect(rows.map((r) => r.model)).toEqual(["opus", "sonnet", null, "haiku"]);
    expect(rows[0]).toMatchObject({ session_count: 2, input_tokens: 200, total_tokens: 220, estimated_cost_usd: 2 });
  });

  it("folds models past the limit into one row so the rows still add up", () => {
    const rows = groupByModel(sessions, 2);
    expect(rows).toHaveLength(3);
    expect(rows[2]).toMatchObject({ model: null, other: 2, session_count: 3 });
    expect(rows.reduce((a, r) => a + r.session_count, 0)).toBe(sessions.length);
    expect(rows.reduce((a, r) => a + r.estimated_cost_usd, 0)).toBeCloseTo(3.06);
  });

  it("ranks free models by tokens", () => {
    const rows = groupByModel([session("small", 0, 10, 1), session("big", 0, 5000, 500)], 5);
    expect(rows.map((r) => r.model)).toEqual(["big", "small"]);
  });
});

describe("spend by model in the Status tab", () => {
  it("asks /usage for the number of rows set in config.json", () => {
    const src = Object.values(STATUS_TAB)[0];
    expect(src).toContain("CONFIG.usageByModel.rows");
    expect(CONFIG.usageByModel.rows).toBeGreaterThan(0);
  });

  it("demo usage carries a split that adds up to its totals", async () => {
    const u = (await handleDemoRequest("/usage?window=month")) as {
      session_count: number;
      by_model: UsageModelRow[];
    };
    expect(u.by_model.length).toBeGreaterThan(0);
    expect(u.by_model.length).toBeLessThanOrEqual(CONFIG.usageByModel.rows + 1);
    expect(u.by_model.reduce((a, r) => a + r.session_count, 0)).toBe(u.session_count);
  });
});
