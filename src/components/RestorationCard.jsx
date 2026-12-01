import React from 'react';
import { Clock, Users, Database, RefreshCw, HelpCircle } from 'lucide-react';

function formatClock(ms) {
  if (!ms) return '--:--';
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

const CONFIDENCE_STYLES = {
  High: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
  Medium: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
  Low: 'bg-red-950/80 text-red-300 border-red-500/50',
  None: 'bg-slate-800 text-slate-400 border-slate-700',
};

const GROUPING_LABELS = {
  hour_weekday: 'Same hour & weekday',
  hour_window: '±1h time-of-day window',
  all_own: 'All logged outages',
};

export default function RestorationCard({
  prediction,
  isOutageActive = false,
  retentionDays = 30,
  onRecompute,
}) {
  if (!prediction) return null;

  const hasEstimate = prediction.status === 'ESTIMATE_AVAILABLE';
  const confidenceStyle = CONFIDENCE_STYLES[prediction.confidence] || CONFIDENCE_STYLES.None;

  return (
    <div
      className="rounded-2xl bg-slate-900/90 border border-slate-700/80 p-4 space-y-3 text-slate-200 shadow-lg"
      aria-label="Restoration Time Predictor"
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="text-xs font-mono font-black uppercase tracking-wider text-slate-300">
            Restoration Estimate
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono font-black uppercase tracking-wider border ${confidenceStyle}`}
            title={`Confidence based on ${prediction.sampleSize} valid samples`}
          >
            {hasEstimate ? `${prediction.confidence} Confidence` : 'No Estimate'}
          </span>

          {onRecompute && (
            <button
              type="button"
              onClick={onRecompute}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white border border-slate-700 transition active:scale-95"
              title="Recompute statistical estimate now"
              aria-label="Recompute restoration estimate"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Primary Range Display (Never a single false-precise time) */}
      {hasEstimate ? (
        <div className="flex items-baseline justify-between gap-3 py-1">
          <div>
            <div className="text-2xl sm:text-3xl font-mono font-black text-white tracking-tight">
              {prediction.remainingMin}–{prediction.remainingMax}{' '}
              <span className="text-base font-bold text-slate-400">min</span>
            </div>
            <div className="text-xs font-mono text-slate-400 mt-0.5">
              Window: {formatClock(prediction.etaStartMs)} – {formatClock(prediction.etaEndMs)}
              {prediction.elapsedMin > 0 && ` · ${prediction.elapsedMin}m elapsed`}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Samples
            </div>
            <div className="text-sm font-mono font-bold text-slate-200">
              n = {prediction.sampleSize}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 py-2 px-3 rounded-xl bg-slate-950/60 border border-slate-800">
          <HelpCircle className="w-5 h-5 text-slate-500 shrink-0" />
          <div>
            <div className="text-base font-mono font-black text-slate-300">
              No estimate
            </div>
            <div className="text-xs text-slate-400">
              No prior outages ≥ 1 min logged yet and &lt; 3 recent crowd reports.
            </div>
          </div>
        </div>
      )}

      {/* Statistical Basis & Signal Breakdown */}
      <div className="pt-2 border-t border-slate-800/90 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
        <div className="flex items-center gap-1.5">
          <Database className="w-3.5 h-3.5 text-slate-500" />
          <span>
            Own: {prediction.ownSamples}
            {prediction.ownGrouping ? ` (${GROUPING_LABELS[prediction.ownGrouping]})` : ''}
            {` · ${retentionDays}d log`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-slate-500" />
          <span>
            {prediction.crowdWeight > 0
              ? `Crowd: ${prediction.crowdSamples} (${Math.round(prediction.crowdWeight * 100)}% wt)`
              : `Crowd: ${prediction.crowdSamples}/3 (2h)`}
          </span>
        </div>
      </div>

      {/* Active 5-minute recompute footer */}
      {isOutageActive && (
        <div className="text-[10px] font-mono text-amber-400/90 flex items-center justify-between pt-1">
          <span>● Outage active — recomputes every 5 min</span>
          <span>Median + IQR</span>
        </div>
      )}
    </div>
  );
}
