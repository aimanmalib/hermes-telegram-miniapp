"""``/usage``: window totals, the most expensive sessions, and spend split by model."""

from __future__ import annotations

import sys
import time

import pytest

from conftest import PREFIX


def _row(model, cost, inp=100, out=10, *, age_days=0.0, msgs=2, sid=None):
    return {
        "id": sid or f"s-{model}-{cost}-{inp}",
        "title": "t",
        "source": "cli",
        "model": model,
        "input_tokens": inp,
        "output_tokens": out,
        "estimated_cost_usd": cost,
        "message_count": msgs,
        "last_active": time.time() - age_days * 86400,
    }


@pytest.fixture
def usage(plugin, monkeypatch):
    compat = sys.modules["hermes_tma_hermes_compat"]

    def get(rows, **params):
        monkeypatch.setattr(compat, "list_sessions", lambda limit, source=None: rows)
        r = plugin.client.get(f"{PREFIX}/usage", params=params)
        assert r.status_code == 200, r.text
        return r.json()

    return get


ROWS = [
    _row("opus", 1.5, 1000, 100),
    _row("opus", 0.5, 400, 40),
    _row("sonnet", 0.75, 800, 80),
    _row("haiku", 0.01, 50, 5),
    _row("", 0.2, 30, 3),
    _row(None, 0.1, 20, 2),
    _row("sonnet", 9.0, 9000, 900, age_days=3),  # outside "today"
]


def test_existing_fields_are_unchanged(usage):
    body = usage(ROWS)
    for key in ("window", "session_count", "input_tokens", "output_tokens", "total_tokens",
                "estimated_cost_usd", "message_count", "top_sessions", "as_of"):
        assert key in body
    assert body["session_count"] == 6
    assert body["estimated_cost_usd"] == pytest.approx(3.06)
    assert body["top_sessions"][0]["model"] == "opus"


def test_by_model_sums_each_model_and_ranks_by_cost(usage):
    rows = usage(ROWS)["by_model"]
    assert [r["model"] for r in rows] == ["opus", "sonnet", None, "haiku"]
    opus = rows[0]
    assert opus == {"model": "opus", "session_count": 2, "input_tokens": 1400, "output_tokens": 140,
                    "total_tokens": 1540, "estimated_cost_usd": 2.0, "other": 0}


def test_blank_and_missing_model_share_one_unknown_row(usage):
    unknown = [r for r in usage(ROWS)["by_model"] if r["model"] is None]
    assert len(unknown) == 1
    assert unknown[0]["session_count"] == 2 and unknown[0]["estimated_cost_usd"] == pytest.approx(0.3)


@pytest.mark.parametrize("window", ["today", "week", "all"])
def test_by_model_adds_up_to_the_window_totals(usage, window):
    body = usage(ROWS, window=window, models=2)
    rows = body["by_model"]
    for key in ("session_count", "input_tokens", "output_tokens", "total_tokens"):
        assert sum(r[key] for r in rows) == body[key]
    assert sum(r["estimated_cost_usd"] for r in rows) == pytest.approx(body["estimated_cost_usd"])


def test_models_past_the_limit_fold_into_one_other_row(usage):
    rows = usage(ROWS, models=2)["by_model"]
    assert [r["model"] for r in rows] == ["opus", "sonnet", None]
    other = rows[-1]
    assert other["other"] == 2  # unknown + haiku
    assert other["session_count"] == 3
    assert other["estimated_cost_usd"] == pytest.approx(0.31)
    assert all(r["other"] == 0 for r in rows[:-1])


def test_no_other_row_when_every_model_fits(usage):
    rows = usage(ROWS, models=4)["by_model"]
    assert len(rows) == 4 and all(r["other"] == 0 for r in rows)


def test_free_models_rank_by_tokens(usage):
    rows = usage([_row("small", 0, 10, 1), _row("big", 0, 5000, 500)])["by_model"]
    assert [r["model"] for r in rows] == ["big", "small"]


def test_window_filters_the_breakdown(usage):
    today = usage(ROWS)["by_model"]
    week = usage(ROWS, window="week")["by_model"]
    assert next(r for r in today if r["model"] == "sonnet")["session_count"] == 1
    assert next(r for r in week if r["model"] == "sonnet")["session_count"] == 2


def test_models_param_is_clamped(usage):
    status = sys.modules["hermes_tma_routes_status"]
    many = [_row(f"m{i:02d}", 1.0 + i) for i in range(status.USAGE_MODELS_MAX + 5)]
    capped = usage(many, models=10_000)["by_model"]
    assert len(capped) == status.USAGE_MODELS_MAX + 1 and capped[-1]["other"] == 5
    assert len(usage(many, models=0)["by_model"]) == 2  # one model, then everything else
    assert len(usage(many)["by_model"]) == status.USAGE_MODELS_DEFAULT + 1


def test_empty_window_has_empty_breakdown(usage):
    assert usage([])["by_model"] == []


def test_bad_window_is_refused(plugin):
    assert plugin.client.get(f"{PREFIX}/usage", params={"window": "year"}).status_code == 400
