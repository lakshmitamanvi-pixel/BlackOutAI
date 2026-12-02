/**
 * Restoration-Time Predictor Module for Power-Cut Companion (BlackOutAI)
 *
 * Pure statistical estimation (median + IQR) — no ML models.
 * - Discards outages < 1 min (sensor noise).
 * - Own log: stored for 3 days by default, extended to 30 days if storage allows.
 * - Primary: median & IQR of own outage durations grouped by hour-of-day and weekday.
 * - Secondary: if crowd reports >= 3 in the last 2 hours (same areaCode),
 *   blend recency-weighted crowd median with own median (crowd weight rises with report count).
 * - Fallback: if no history, returns "NO_ESTIMATE" instead of guessing.
 * - Output: always a range [minMinutes, maxMinutes], never a single false-precise time,
 *   plus confidence label: Low / Medium / High based on sample size.
 */

export const MIN_VALID_DURATION_MIN = 1;
export const DEFAULT_RETENTION_DAYS = 3;
export const EXTENDED_RETENTION_DAYS = 30;
export const CROWD_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours
export const CROWD_MIN_REPORTS = 3;
export const RECOMPUTE_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

const STORAGE_KEY_LOG = 'blackoutai_outage_log_v1';
const STORAGE_KEY_ACTIVE = 'blackoutai_active_outage_v1';
const MAX_EXTENDED_BYTES = 256 * 1024; // 256 KB budget for 30-day retention

/**
 * Compute linear-interpolated percentile (p in [0, 1]) on a sorted numeric array.
 */
export function percentile(sortedValues, p) {
  if (!sortedValues || sortedValues.length === 0) return null;
  if (sortedValues.length === 1) return sortedValues[0];
  const idx = (sortedValues.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedValues[lo];
  const frac = idx - lo;
  return sortedValues[lo] * (1 - frac) + sortedValues[hi] * frac;
}

/**
 * Compute median and IQR stats for an array of durations (minutes).
 */
export function computeMedianAndIqr(values) {
  const sorted = [...values].filter((v) => Number.isFinite(v) && v >= MIN_VALID_DURATION_MIN).sort((a, b) => a - b);
  if (sorted.length === 0) return null;

  const q1 = percentile(sorted, 0.25);
  const median = percentile(sorted, 0.5);
  const q3 = percentile(sorted, 0.75);
  const iqr = q3 - q1;

  return { count: sorted.length, q1, median, q3, iqr };
}

/**
 * Compute weighted percentile for [{ value, weight }] items.
 */
export function weightedPercentile(items, p) {
  const valid = items
    .filter((item) => Number.isFinite(item.value) && item.value >= MIN_VALID_DURATION_MIN && item.weight > 0)
    .sort((a, b) => a.value - b.value);

  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0].value;

  const totalWeight = valid.reduce((acc, item) => acc + item.weight, 0);
  if (totalWeight <= 0) return null;

  const target = totalWeight * p;
  let cumulative = 0;
  for (let i = 0; i < valid.length; i++) {
    cumulative += valid[i].weight;
    if (cumulative >= target) {
      return valid[i].value;
    }
  }
  return valid[valid.length - 1].value;
}

/**
 * Ensure output is always a meaningful range (never a single point estimate).
 */
function ensureRange(low, median, high) {
  let minVal = Math.round(low);
  let maxVal = Math.round(high);

  // If IQR collapsed to a single point (e.g. 1 sample or identical durations),
  // apply a conservative +-25% spread (minimum +-5 min) so we never show a false-precise single time.
  if (maxVal - minVal < 10) {
    const spread = Math.max(5, Math.round(median * 0.25));
    minVal = Math.round(median - spread);
    maxVal = Math.round(median + spread);
  }

  minVal = Math.max(MIN_VALID_DURATION_MIN, minVal);
  if (maxVal <= minVal) {
    maxVal = minVal + 10;
  }
  return [minVal, maxVal];
}

/**
 * Determine confidence label based on sample size.
 */
export function getConfidenceLabel(sampleSize) {
  if (sampleSize <= 0) return 'None';
  if (sampleSize <= 4) return 'Low';
  if (sampleSize <= 11) return 'Medium';
  return 'High';
}

/**
 * Prune outage log entries according to retention policy:
 * - Keep last 30 days if serialized payload fits within MAX_EXTENDED_BYTES.
 * - Otherwise fall back to last 3 days.
 */
export function pruneOutageLog(events, nowMs = Date.now()) {
  const valid = (events || []).filter(
    (e) =>
      e &&
      typeof e.lossAt === 'number' &&
      (e.restoreAt === null || (typeof e.restoreAt === 'number' && (e.restoreAt - e.lossAt) / 60000 >= MIN_VALID_DURATION_MIN))
  );

  const extendedCutoff = nowMs - EXTENDED_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const extendedList = valid.filter((e) => e.lossAt >= extendedCutoff);

  try {
    const serialized = JSON.stringify(extendedList);
    if (serialized.length <= MAX_EXTENDED_BYTES) {
      return { events: extendedList, retentionDays: EXTENDED_RETENTION_DAYS };
    }
  } catch {
    // Fall through to 3-day retention
  }

  const defaultCutoff = nowMs - DEFAULT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const defaultList = valid.filter((e) => e.lossAt >= defaultCutoff);
  return { events: defaultList, retentionDays: DEFAULT_RETENTION_DAYS };
}

/**
 * Load outage log from localStorage.
 */
export function loadOutageLog(nowMs = Date.now()) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { events: [], retentionDays: DEFAULT_RETENTION_DAYS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LOG);
    if (!raw) return { events: [], retentionDays: EXTENDED_RETENTION_DAYS };
    const parsed = JSON.parse(raw);
    return pruneOutageLog(Array.isArray(parsed) ? parsed : [], nowMs);
  } catch {
    return { events: [], retentionDays: DEFAULT_RETENTION_DAYS };
  }
}

/**
 * Save outage log to localStorage with automatic 30-day -> 3-day fallback on quota pressure.
 */
export function saveOutageLog(events, nowMs = Date.now()) {
  const { events: pruned, retentionDays } = pruneOutageLog(events, nowMs);
  if (typeof window === 'undefined' || !window.localStorage) {
    return { events: pruned, retentionDays };
  }
  try {
    window.localStorage.setItem(STORAGE_KEY_LOG, JSON.stringify(pruned));
    return { events: pruned, retentionDays };
  } catch {
    // QuotaExceededError: fall back strictly to 3-day window
    const cutoff3d = nowMs - DEFAULT_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const fallback = pruned.filter((e) => e.lossAt >= cutoff3d);
    try {
      window.localStorage.setItem(STORAGE_KEY_LOG, JSON.stringify(fallback));
    } catch {
      // Ignore if storage is completely unavailable
    }
    return { events: fallback, retentionDays: DEFAULT_RETENTION_DAYS };
  }
}

export function loadActiveOutage() {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_ACTIVE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveActiveOutage(activeOutage) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!activeOutage) {
      window.localStorage.removeItem(STORAGE_KEY_ACTIVE);
    } else {
      window.localStorage.setItem(STORAGE_KEY_ACTIVE, JSON.stringify(activeOutage));
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Predict restoration time range and confidence from own outage log + optional crowd reports.
 *
 * @param {Object} params
 * @param {Array} params.ownLog - Completed/logged own outage events
 * @param {Array} [params.crowdReports=[]] - Optional crowd outage reports
 * @param {string} [params.areaCode='560034'] - Area code to filter crowd reports
 * @param {number} [params.outageStartMs=Date.now()] - Start timestamp of current outage
 * @param {number} [params.nowMs=Date.now()] - Current timestamp
 * @returns {Object} Prediction result
 */
export function predictRestorationTime({
  ownLog = [],
  crowdReports = [],
  areaCode = '560034',
  outageStartMs = Date.now(),
  nowMs = Date.now(),
} = {}) {
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const safeStartMs = Number.isFinite(outageStartMs) ? outageStartMs : safeNowMs;

  try {
    const startDate = new Date(safeStartMs);
    const targetHour = startDate.getHours();
    const targetWeekday = startDate.getDay();

    // 1. Filter completed own outages >= 1 min (discard sensor noise)
    const validOwn = (Array.isArray(ownLog) ? ownLog : [])
      .map((e) => {
        if (!e || typeof e.lossAt !== 'number') return null;
        const durationMin =
          typeof e.durationMin === 'number'
            ? e.durationMin
            : e.restoreAt && e.lossAt
            ? (e.restoreAt - e.lossAt) / 60000
            : null;
        if (!Number.isFinite(durationMin) || durationMin < MIN_VALID_DURATION_MIN) return null;
        const d = new Date(e.lossAt);
        return {
          ...e,
          durationMin,
          hourOfDay: typeof e.hourOfDay === 'number' ? e.hourOfDay : d.getHours(),
          weekday: typeof e.weekday === 'number' ? e.weekday : d.getDay(),
        };
      })
      .filter(Boolean);

  // Group by (hourOfDay, weekday) first, then widen if sparse
  const exactBucket = validOwn.filter((e) => e.hourOfDay === targetHour && e.weekday === targetWeekday);
  const hourWindowBucket = validOwn.filter((e) => Math.abs(e.hourOfDay - targetHour) <= 1 || Math.abs(e.hourOfDay - targetHour) === 23);

  let selectedOwn = exactBucket;
  let ownGrouping = 'hour_weekday';

  if (exactBucket.length < 3 && hourWindowBucket.length > exactBucket.length) {
    selectedOwn = hourWindowBucket;
    ownGrouping = 'hour_window';
  }
  if (selectedOwn.length === 0 && validOwn.length > 0) {
    selectedOwn = validOwn;
    ownGrouping = 'all_own';
  }

  const ownStats = computeMedianAndIqr(selectedOwn.map((e) => e.durationMin));

  // 2. Crowd signal: same areaCode, within last 2 hours, duration >= 1 min
  const recentCrowd = (Array.isArray(crowdReports) ? crowdReports : [])
    .filter((r) => {
      if (!r || (areaCode && r.areaCode && r.areaCode !== areaCode)) return false;
      const reportedAt = r.reportedAt ?? r.restoreAt ?? r.lossAt;
      if (typeof reportedAt !== 'number' || !Number.isFinite(reportedAt)) return false;
      const ageMs = safeNowMs - reportedAt;
      if (ageMs < 0 || ageMs > CROWD_WINDOW_MS) return false;

      const dur =
        typeof r.durationMin === 'number'
          ? r.durationMin
          : r.restoreAt && r.lossAt
          ? (r.restoreAt - r.lossAt) / 60000
          : null;
      return Number.isFinite(dur) && dur >= MIN_VALID_DURATION_MIN;
    })
    .map((r) => {
      const reportedAt = r.reportedAt ?? r.restoreAt ?? r.lossAt;
      const ageMin = Math.max(0, (safeNowMs - reportedAt) / 60000);
      // Recency weight decays linearly from 1.0 (now) to 0.1 (120m ago)
      const weight = Math.max(0.1, 1 - ageMin / 120);
      const durationMin =
        typeof r.durationMin === 'number'
          ? r.durationMin
          : (r.restoreAt - r.lossAt) / 60000;
      return { value: durationMin, weight };
    });

  const hasCrowdBlend = recentCrowd.length >= CROWD_MIN_REPORTS;

  let crowdStats = null;
  if (hasCrowdBlend) {
    const q1 = weightedPercentile(recentCrowd, 0.25);
    const median = weightedPercentile(recentCrowd, 0.5);
    const q3 = weightedPercentile(recentCrowd, 0.75);
    if (Number.isFinite(q1) && Number.isFinite(median) && Number.isFinite(q3)) {
      crowdStats = { count: recentCrowd.length, q1, median, q3 };
    }
  }

  // 3. Fallback: if no own history and insufficient crowd signal, return "no estimate"
  if (!ownStats && !crowdStats) {
    return {
      status: 'NO_ESTIMATE',
      label: 'No estimate',
      reason: 'Insufficient outage history (need >= 1 valid outage >= 1 min)',
      rangeMin: null,
      rangeMax: null,
      remainingMin: null,
      remainingMax: null,
      confidence: 'None',
      sampleSize: 0,
      ownSamples: 0,
      crowdSamples: recentCrowd.length,
      crowdWeight: 0,
      ownGrouping: null,
      computedAt: nowMs,
    };
  }

  // 4. Blend own median + crowd median when crowd >= 3
  let blendedLow;
  let blendedMedian;
  let blendedHigh;
  let crowdWeight = 0;

  if (ownStats && crowdStats) {
    // Crowd weight rises with report count: 0.25 at 3 reports -> up to 0.75 at 13+ reports
    crowdWeight = Math.min(0.75, 0.25 + 0.05 * (crowdStats.count - CROWD_MIN_REPORTS));
    const ownWeight = 1 - crowdWeight;
    blendedLow = ownWeight * ownStats.q1 + crowdWeight * crowdStats.q1;
    blendedMedian = ownWeight * ownStats.median + crowdWeight * crowdStats.median;
    blendedHigh = ownWeight * ownStats.q3 + crowdWeight * crowdStats.q3;
  } else if (ownStats) {
    blendedLow = ownStats.q1;
    blendedMedian = ownStats.median;
    blendedHigh = ownStats.q3;
  } else {
    // Only crowdStats available (>= 3 recent reports)
    crowdWeight = 1.0;
    blendedLow = crowdStats.q1;
    blendedMedian = crowdStats.median;
    blendedHigh = crowdStats.q3;
  }

  const [rangeMin, rangeMax] = ensureRange(blendedLow, blendedMedian, blendedHigh);

  // Elapsed time adjustment for active outage
  const elapsedMin = Math.max(0, Math.round((safeNowMs - safeStartMs) / 60000));
  let remainingMin = rangeMin - elapsedMin;
  let remainingMax = rangeMax - elapsedMin;

  if (remainingMax < 10) {
    // Outage has exceeded historical upper bound; widen remaining window conservatively
    remainingMin = 5;
    remainingMax = Math.max(20, Math.round((rangeMax - rangeMin) * 0.5) + 10);
  } else if (remainingMin < 1) {
    remainingMin = 1;
    if (remainingMax <= remainingMin) {
      remainingMax = remainingMin + 10;
    }
  }

  const totalSamples = (ownStats ? ownStats.count : 0) + (crowdStats ? crowdStats.count : 0);
  const confidence = getConfidenceLabel(totalSamples);

  return {
    status: 'ESTIMATE_AVAILABLE',
    label: `${remainingMin}-${remainingMax} min`,
    rangeMin,
    rangeMax,
    remainingMin,
    remainingMax,
    elapsedMin,
    medianMin: Math.round(blendedMedian),
    confidence,
    sampleSize: totalSamples,
    ownSamples: ownStats ? ownStats.count : 0,
    crowdSamples: recentCrowd.length,
    crowdWeight: Number(crowdWeight.toFixed(2)),
    ownGrouping: ownStats ? ownGrouping : null,
    etaStartMs: safeNowMs + remainingMin * 60000,
    etaEndMs: safeNowMs + remainingMax * 60000,
    computedAt: safeNowMs,
  };
  } catch (err) {
    console.error('[BlackOutAI] predictRestorationTime error:', err);
    return {
      status: 'NO_ESTIMATE',
      label: 'No estimate',
      reason: 'Prediction error (see console)',
      rangeMin: null,
      rangeMax: null,
      remainingMin: null,
      remainingMax: null,
      confidence: 'None',
      sampleSize: 0,
      ownSamples: 0,
      crowdSamples: 0,
      crowdWeight: 0,
      ownGrouping: null,
      computedAt: safeNowMs,
    };
  }
}
