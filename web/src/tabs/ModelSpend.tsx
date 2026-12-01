import type { UsageModelRow } from "../api";
import { fmtNumber, t } from "../i18n";
import { ModelLabel, modelSplit } from "../models";
import { formatTokens, formatUsd } from "../utils";

function labelText(label: ModelLabel): string {
  if (label.kind === "model") return label.name;
  if (label.kind === "other") return t("status.byModelOther", { count: label.count });
  return t("status.byModelUnknown");
}

/** Status card: the usage window's spend split by model, largest first. */
export function ModelSpend({ rows }: { rows: UsageModelRow[] }) {
  if (rows.length === 0) return null;
  const { byCost, shares } = modelSplit(rows);

  return (
    <div className="model-spend">
      <div className="model-spend-head">
        <span className="name">{t(byCost ? "status.byModel" : "status.byModelTokens")}</span>
      </div>
      <ul className="model-spend-list">
        {shares.map(({ row, label, pct }) => {
          const name = labelText(label);
          const value = byCost ? formatUsd(row.estimated_cost_usd) : formatTokens(row.total_tokens);
          const share = fmtNumber(pct / 100, { style: "percent", maximumFractionDigits: 0 });
          return (
            <li key={`${row.model ?? ""}:${row.other}`} className={label.kind === "model" ? "model-row" : "model-row muted"}>
              <div className="model-row-head">
                <span className="model-name" title={name}>
                  {name}
                </span>
                <span className="model-value">{value}</span>
              </div>
              <div className="model-bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
              </div>
              <div className="model-row-meta">
                {t("status.byModelMeta", { share, sessions: t("status.sessionCount", { count: row.session_count }) })}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
