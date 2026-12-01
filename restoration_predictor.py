"""
Restoration-Time Predictor Module for Power-Cut Companion (ESP32 + App).

Pure statistical estimation using median & IQR — no ML models.
- Discards outages < 1 min (sensor noise).
- Own outage log retention: 3 days default, extended to 30 days if storage allows.
- Primary: median outage duration from own log grouped by hour-of-day and weekday.
- Secondary: if crowd reports >= 3 in last 2 hours (same area_code), blend recency-weighted
  crowd median with own median (crowd weight rises with report count).
- Fallback: if no history, returns "no estimate" instead of guessing.
- Output: always a range (min_minutes, max_minutes), never a single point estimate,
  plus confidence label: Low / Medium / High based on sample size.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal, Optional


MIN_VALID_DURATION_MIN = 1.0
DEFAULT_RETENTION_DAYS = 3
EXTENDED_RETENTION_DAYS = 30
CROWD_WINDOW_SEC = 2 * 3600
CROWD_MIN_REPORTS = 3
RECOMPUTE_INTERVAL_SEC = 5 * 60


@dataclass(frozen=True)
class OutageEvent:
    """Data schema for a single own-node power-loss / power-restore event."""
    id: str
    node_id: str
    area_code: str
    loss_at_ms: int
    restore_at_ms: Optional[int] = None
    fault_type: Literal["GRID", "HOUSE", "UNKNOWN"] = "UNKNOWN"

    @property
    def duration_min(self) -> Optional[float]:
        if self.restore_at_ms is None:
            return None
        return (self.restore_at_ms - self.loss_at_ms) / 60000.0

    @property
    def hour_of_day(self) -> int:
        return datetime.fromtimestamp(self.loss_at_ms / 1000.0, tz=timezone.utc).astimezone().hour

    @property
    def weekday(self) -> int:
        # 0 = Monday .. 6 = Sunday
        return datetime.fromtimestamp(self.loss_at_ms / 1000.0, tz=timezone.utc).astimezone().weekday()


@dataclass(frozen=True)
class CrowdReport:
    """Data schema for an anonymized crowd outage report in the same area_code."""
    id: str
    area_code: str
    reported_at_ms: int
    loss_at_ms: int
    restore_at_ms: Optional[int] = None
    duration_min: Optional[float] = None

    @property
    def resolved_duration_min(self) -> Optional[float]:
        if self.duration_min is not None:
            return float(self.duration_min)
        if self.restore_at_ms is not None:
            return (self.restore_at_ms - self.loss_at_ms) / 60000.0
        return None


@dataclass(frozen=True)
class RestorationPrediction:
    status: Literal["NO_ESTIMATE", "ESTIMATE_AVAILABLE"]
    label: str
    range_min: Optional[int]
    range_max: Optional[int]
    remaining_min: Optional[int]
    remaining_max: Optional[int]
    confidence: Literal["None", "Low", "Medium", "High"]
    sample_size: int
    own_samples: int
    crowd_samples: int
    crowd_weight: float


def _percentile(sorted_vals: list[float], p: float) -> float:
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    idx = (len(sorted_vals) - 1) * p
    lo = int(idx)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = idx - lo
    return sorted_vals[lo] * (1.0 - frac) + sorted_vals[hi] * frac


def _weighted_percentile(items: list[tuple[float, float]], p: float) -> float:
    ordered = sorted(items, key=lambda x: x[0])
    if len(ordered) == 1:
        return ordered[0][0]
    total_w = sum(w for _, w in ordered)
    target = total_w * p
    cum = 0.0
    for val, w in ordered:
        cum += w
        if cum >= target:
            return val
    return ordered[-1][0]


def _ensure_range(low: float, median: float, high: float) -> tuple[int, int]:
    r_min = round(low)
    r_max = round(high)
    if r_max - r_min < 10:
        spread = max(5, round(median * 0.25))
        r_min = round(median - spread)
        r_max = round(median + spread)
    r_min = max(1, r_min)
    if r_max <= r_min:
        r_max = r_min + 10
    return r_min, r_max


def _confidence_label(sample_size: int) -> Literal["None", "Low", "Medium", "High"]:
    if sample_size <= 0:
        return "None"
    if sample_size <= 4:
        return "Low"
    if sample_size <= 11:
        return "Medium"
    return "High"


def prune_outage_log(
    events: list[OutageEvent],
    now_ms: int,
    allow_extended_30d: bool = True,
) -> list[OutageEvent]:
    """Keep 30 days if storage allows, otherwise 3 days; discard < 1 min noise."""
    days = EXTENDED_RETENTION_DAYS if allow_extended_30d else DEFAULT_RETENTION_DAYS
    cutoff_ms = now_ms - days * 86_400_000
    return [
        e for e in events
        if e.loss_at_ms >= cutoff_ms
        and (e.duration_min is None or e.duration_min >= MIN_VALID_DURATION_MIN)
    ]


def predict_restoration_time(
    own_log: list[OutageEvent],
    crowd_reports: list[CrowdReport] | None = None,
    area_code: str = "560034",
    outage_start_ms: int | None = None,
    now_ms: int | None = None,
) -> RestorationPrediction:
    now_ms = now_ms or int(datetime.now(tz=timezone.utc).timestamp() * 1000)
    outage_start_ms = outage_start_ms or now_ms

    start_dt = datetime.fromtimestamp(outage_start_ms / 1000.0, tz=timezone.utc).astimezone()
    target_hour = start_dt.hour
    target_weekday = start_dt.weekday()

    # 1. Filter completed own outages >= 1 min
    valid_own = [
        e for e in own_log
        if e.duration_min is not None and e.duration_min >= MIN_VALID_DURATION_MIN
    ]

    exact_bucket = [e for e in valid_own if e.hour_of_day == target_hour and e.weekday == target_weekday]
    hour_bucket = [
        e for e in valid_own
        if abs(e.hour_of_day - target_hour) <= 1 or abs(e.hour_of_day - target_hour) == 23
    ]

    selected_own = exact_bucket
    if len(exact_bucket) < 3 and len(hour_bucket) > len(exact_bucket):
        selected_own = hour_bucket
    if not selected_own and valid_own:
        selected_own = valid_own

    own_durations = sorted(e.duration_min for e in selected_own if e.duration_min is not None)
    own_stats = (
        (_percentile(own_durations, 0.25), _percentile(own_durations, 0.5), _percentile(own_durations, 0.75))
        if own_durations
        else None
    )

    # 2. Crowd signal: same area_code, within last 2 hours, duration >= 1 min
    recent_crowd: list[tuple[float, float]] = []
    for r in (crowd_reports or []):
        if r.area_code != area_code:
            continue
        age_sec = (now_ms - r.reported_at_ms) / 1000.0
        if age_sec < 0 or age_sec > CROWD_WINDOW_SEC:
            continue
        dur = r.resolved_duration_min
        if dur is None or dur < MIN_VALID_DURATION_MIN:
            continue
        recency_weight = max(0.1, 1.0 - (age_sec / CROWD_WINDOW_SEC) * 0.9)
        recent_crowd.append((dur, recency_weight))

    has_crowd = len(recent_crowd) >= CROWD_MIN_REPORTS
    crowd_stats = (
        (
            _weighted_percentile(recent_crowd, 0.25),
            _weighted_percentile(recent_crowd, 0.5),
            _weighted_percentile(recent_crowd, 0.75),
        )
        if has_crowd
        else None
    )

    # 3. Fallback: never guess when there is no history
    if own_stats is None and crowd_stats is None:
        return RestorationPrediction(
            status="NO_ESTIMATE",
            label="no estimate",
            range_min=None,
            range_max=None,
            remaining_min=None,
            remaining_max=None,
            confidence="None",
            sample_size=0,
            own_samples=0,
            crowd_samples=len(recent_crowd),
            crowd_weight=0.0,
        )

    # 4. Blend own median + crowd median when crowd >= 3
    if own_stats is not None and crowd_stats is not None:
        crowd_weight = min(0.75, 0.25 + 0.05 * (len(recent_crowd) - CROWD_MIN_REPORTS))
        own_weight = 1.0 - crowd_weight
        blended_low = own_weight * own_stats[0] + crowd_weight * crowd_stats[0]
        blended_med = own_weight * own_stats[1] + crowd_weight * crowd_stats[1]
        blended_high = own_weight * own_stats[2] + crowd_weight * crowd_stats[2]
    elif own_stats is not None:
        crowd_weight = 0.0
        blended_low, blended_med, blended_high = own_stats
    else:
        crowd_weight = 1.0
        blended_low, blended_med, blended_high = crowd_stats  # type: ignore[misc]

    range_min, range_max = _ensure_range(blended_low, blended_med, blended_high)
    elapsed_min = max(0, round((now_ms - outage_start_ms) / 60000.0))
    rem_min = range_min - elapsed_min
    rem_max = range_max - elapsed_min

    if rem_max < 10:
        rem_min = 5
        rem_max = max(20, round((range_max - range_min) * 0.5) + 10)
    elif rem_min < 1:
        rem_min = 1
        if rem_max <= rem_min:
            rem_max = rem_min + 10

    total_samples = len(own_durations) + (len(recent_crowd) if has_crowd else 0)
    confidence = _confidence_label(total_samples)

    return RestorationPrediction(
        status="ESTIMATE_AVAILABLE",
        label=f"{rem_min}-{rem_max} min",
        range_min=range_min,
        range_max=range_max,
        remaining_min=rem_min,
        remaining_max=rem_max,
        confidence=confidence,
        sample_size=total_samples,
        own_samples=len(own_durations),
        crowd_samples=len(recent_crowd),
        crowd_weight=round(crowd_weight, 2),
    )


if __name__ == "__main__":
    base_ms = 1_764_615_000_000
    # Empty history -> no estimate
    assert predict_restoration_time([], [], now_ms=base_ms).status == "NO_ESTIMATE"

    # Sensor noise (< 1 min) -> discarded -> no estimate
    noise_log = [OutageEvent("n1", "m402", "560034", base_ms - 120_000, base_ms - 90_000)]
    assert predict_restoration_time(noise_log, [], now_ms=base_ms).status == "NO_ESTIMATE"

    # Own history + crowd blend
    sample_log = [
        OutageEvent(f"e{i}", "m402", "560034", base_ms - (i + 1) * 86_400_000, base_ms - (i + 1) * 86_400_000 + d * 60_000)
        for i, d in enumerate([35, 45, 50, 65, 80])
    ]
    crowd = [
        CrowdReport(f"c{i}", "560034", base_ms - i * 900_000, base_ms - 3_600_000, duration_min=55 + i * 5)
        for i in range(4)
    ]
    pred = predict_restoration_time(sample_log, crowd, area_code="560034", outage_start_ms=base_ms, now_ms=base_ms)
    print("Sample prediction:", pred)
    assert pred.status == "ESTIMATE_AVAILABLE"
    assert pred.remaining_min is not None and pred.remaining_max is not None
    assert pred.remaining_max > pred.remaining_min
    assert pred.confidence == "Medium"
    print("All Python predictor checks passed.")
