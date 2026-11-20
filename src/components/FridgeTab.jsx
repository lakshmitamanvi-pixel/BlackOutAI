import React from 'react';
import { ThermometerSnowflake, Clock, Info, Radio } from 'lucide-react';

export default function FridgeTab({ 
  isStale = false,
  liveTemp = null, 
  liveMins = null, 
  liveFood = null 
}) {
  const isWaiting = liveFood === null && liveTemp === null && liveMins === null;

  // Determine values strictly from live MQTT data
  let verdict = '--';
  let verdictColor = 'slate';
  let dialText = '--';
  let strokeDashoffset = 440;

  if (!isWaiting) {
    verdict = liveFood || '--';
    const mins = Math.max(0, liveMins !== null ? liveMins : 0);

    if (liveMins !== null) {
      if (mins > 0) {
        dialText = `Above 5°C: ${mins} min`;
      } else {
        dialText = 'At/Below 5°C (Safe)';
      }
    } else {
      dialText = '--';
    }

    if (verdict === 'KEEP') {
      verdictColor = 'emerald';
    } else if (verdict === 'EAT TODAY') {
      verdictColor = 'amber';
    } else if (verdict === 'DISCARD') {
      verdictColor = 'red';
    } else {
      verdictColor = 'slate';
    }

    // Dial gauge progress: 0 to 240 minutes above 5°C scale
    const progressRatio = Math.min(1, mins / 240);
    strokeDashoffset = 440 - (440 * progressRatio * 0.75); // 270 degree arc
  }

  return (
    <div className={`flex flex-col flex-1 min-h-0 w-full max-w-md mx-auto space-y-4 transition-opacity ${
      isStale ? 'opacity-60' : 'opacity-100'
    }`}>
      
      {/* Top Banner with Temperature Display */}
      <div className="bg-[#1E293B]/90 border border-slate-700/80 rounded-2xl p-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ThermometerSnowflake className="w-5 h-5 text-sky-400" />
          <span className="text-xs font-mono font-bold tracking-widest text-slate-300 uppercase">
            Thermal Core Monitor
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-slate-400">
            Live Temp:{' '}
            <strong className="text-white text-sm">
              {liveTemp !== null ? `${liveTemp.toFixed(1)}°C` : '--'}
            </strong>
            {isStale && (
              <span className="ml-1.5 text-[10px] font-mono font-bold text-amber-400 px-1 py-0.2 rounded bg-amber-950 border border-amber-500/40 animate-pulse">
                STALE
              </span>
            )}
          </span>
        </div>
      </div>

      {/* MAIN FRIDGE CARD */}
      <div className={`flex-1 rounded-3xl border-2 p-6 flex flex-col justify-between items-center text-center relative overflow-hidden transition-all duration-200 ${
        isWaiting || verdictColor === 'slate'
          ? 'border-slate-700/80 bg-slate-900/40'
          : verdictColor === 'emerald'
          ? 'border-emerald-500/80 bg-emerald-950/30 glow-green'
          : verdictColor === 'amber'
          ? 'border-amber-500/80 bg-amber-950/35 glow-amber'
          : 'border-red-500/80 bg-red-950/40 glow-red'
      }`}>

        {/* Advisory label */}
        <div className="w-full flex justify-between items-center pb-2">
          <span className="px-3 py-1 rounded-full text-xs font-mono font-black tracking-widest uppercase bg-slate-900/90 border border-slate-700 text-slate-300 flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-slate-400" />
            Advisory Only
          </span>
          <span className="text-xs font-mono text-slate-400">
            Rule: Max 4h at &gt;5°C
          </span>
        </div>

        {/* DIAL / TIMER DISPLAY */}
        <div className="relative w-56 h-56 flex items-center justify-center my-1">
          {/* Circular SVG Gauge */}
          <svg className="w-full h-full transform -rotate-135" viewBox="0 0 160 160">
            {/* Background Track */}
            <circle
              cx="80"
              cy="80"
              r="70"
              className="text-slate-800"
              strokeWidth="14"
              stroke="currentColor"
              fill="transparent"
              strokeDasharray="440"
              strokeDashoffset="110"
              strokeLinecap="round"
            />
            {/* Active Colored Arc */}
            <circle
              cx="80"
              cy="80"
              r="70"
              className={
                verdictColor === 'emerald'
                  ? 'text-emerald-500'
                  : verdictColor === 'amber'
                  ? 'text-amber-500'
                  : verdictColor === 'red'
                  ? 'text-red-500'
                  : 'text-slate-700'
              }
              strokeWidth="14"
              stroke="currentColor"
              fill="transparent"
              strokeDasharray="440"
              strokeDashoffset={isWaiting ? 440 : strokeDashoffset}
              strokeLinecap="round"
              style={{ transition: 'stroke-dashoffset 0.3s ease' }}
            />
          </svg>

          {/* Dial Center Text */}
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4">
            <Clock className={`w-6 h-6 mb-1 ${
              verdictColor === 'emerald' 
                ? 'text-emerald-400' 
                : verdictColor === 'amber' 
                ? 'text-amber-400' 
                : verdictColor === 'red' 
                ? 'text-red-400' 
                : 'text-slate-500'
            }`} />
            
            <div className="text-xl sm:text-2xl font-black text-white text-center tracking-tight leading-tight px-2">
              {dialText}
            </div>
            
            <span className="text-xs font-mono font-bold text-slate-400 uppercase mt-1">
              {isWaiting 
                ? 'Waiting for data' 
                : (liveMins !== null ? `${liveMins}m above threshold` : 'ESP32 Stream')}
            </span>
          </div>
        </div>

        {/* GIANT VERDICT: KEEP / EAT TODAY / DISCARD */}
        <div className="w-full space-y-2 pt-2">
          <div className="text-xs font-mono font-black uppercase tracking-widest text-slate-400 flex items-center justify-center gap-1.5">
            <span>Perishable Safety Verdict</span>
            <span className="text-amber-400 font-bold lowercase tracking-normal text-xs">(advisory)</span>
          </div>
          
          <div className={`text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight uppercase leading-none ${
            verdictColor === 'emerald'
              ? 'text-emerald-400 drop-shadow-[0_0_20px_rgba(16,185,129,0.5)]'
              : verdictColor === 'amber'
              ? 'text-amber-400 drop-shadow-[0_0_20px_rgba(245,158,11,0.5)]'
              : verdictColor === 'red'
              ? 'text-red-500 drop-shadow-[0_0_20px_rgba(239,68,68,0.5)]'
              : 'text-slate-500'
          }`}>
            {verdict}
          </div>

          <p className="text-slate-200 text-lg sm:text-xl font-bold leading-snug max-w-xs mx-auto">
            {isWaiting && 'Waiting for live telemetry from ESP32.'}
            {verdict === 'KEEP' && 'Chamber is chilled. Safe for overnight storage.'}
            {verdict === 'EAT TODAY' && 'Cook or consume high-risk items immediately.'}
            {verdict === 'DISCARD' && 'Danger zone exceeded. Discard meat and dairy safely.'}
          </p>
        </div>

      </div>

      {/* LIVE TELEMETRY DISPLAY */}
      <div className="bg-[#1E293B] border-2 border-slate-700/80 rounded-3xl p-4 sm:p-5 space-y-3 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className={`w-5 h-5 ${isWaiting ? 'text-slate-500' : 'text-emerald-400 animate-pulse'}`} />
            <span className="text-base sm:text-lg font-extrabold text-white">
              Live ESP32 Thermal Telemetry
            </span>
          </div>
          {isStale ? (
            <span className="px-2.5 py-1 rounded-xl bg-amber-950 border border-amber-500/50 text-xs font-mono font-black text-amber-400 animate-pulse">
              STALE
            </span>
          ) : isWaiting ? (
            <span className="px-2.5 py-1 rounded-xl bg-slate-800 border border-slate-700 text-xs font-mono font-bold text-slate-400">
              Waiting
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-xl bg-emerald-950 border border-emerald-500/50 text-xs font-mono font-black text-emerald-400">
              Live Feed
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs font-mono pt-1">
          <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-slate-400 block text-[11px] uppercase tracking-wider">Fridge Temp (temp)</span>
            <span className="text-2xl font-black text-white">
              {liveTemp !== null ? `${liveTemp.toFixed(1)}°C` : '--'}
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-900/90 border border-slate-800">
            <span className="text-slate-400 block text-[11px] uppercase tracking-wider">Above 5°C (mins)</span>
            <span className="text-2xl font-black text-amber-400">
              {liveMins !== null ? `${liveMins} min` : '--'}
            </span>
          </div>
        </div>
      </div>

    </div>
  );
}
