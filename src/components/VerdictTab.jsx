import React from 'react';
import RestorationCard from './RestorationCard';
import { 
  Zap, 
  ZapOff, 
  AlertTriangle, 
  CheckCircle2, 
  Building2, 
  Home, 
  ShieldCheck, 
  Radio, 
  ArrowRight,
  Flashlight,
  Activity
} from 'lucide-react';

export default function VerdictTab({
  isStale = false,
  mainsStatus = 'Waiting for data', // 'Waiting for data' | 'OK' | 'LOST'
  dark = null,
  crowd = null,
  cap = null,
  sendDark,
  restorationPrediction = null,
  retentionDays = 30,
  onRecomputeRestoration,
  onOpenSafeSteps,
  onOpenTorch
}) {
  const isWaiting = mainsStatus === 'Waiting for data';
  const isPowerLost = mainsStatus === 'LOST';
  const isPowerOk = mainsStatus === 'OK';

  const isHouseFault = isPowerLost && (crowd === 'HOUSE FAULT' || (crowd !== 'GRID FAULT' && dark === 0));
  const isGridFault = isPowerLost && (crowd === 'GRID FAULT' || (crowd !== 'HOUSE FAULT' && (dark !== null ? dark > 0 : true)));

  // Theme definition strictly matching design
  const cardTheme = isWaiting
    ? {
        border: 'border-slate-700/80',
        bg: 'bg-slate-900/60',
        glow: '',
        badgeBg: 'bg-slate-800',
        badgeBorder: 'border-slate-700',
        badgeText: 'text-slate-400',
        accentColor: 'text-slate-400',
      }
    : isPowerOk
    ? {
        border: 'border-emerald-500/80',
        bg: 'bg-emerald-950/30',
        glow: 'glow-green',
        badgeBg: 'bg-emerald-900/60',
        badgeBorder: 'border-emerald-500/50',
        badgeText: 'text-emerald-400',
        accentColor: 'text-emerald-400',
      }
    : isHouseFault
    ? {
        border: 'border-amber-500/80',
        bg: 'bg-amber-950/35',
        glow: 'glow-amber',
        badgeBg: 'bg-amber-900/70',
        badgeBorder: 'border-amber-500/60',
        badgeText: 'text-amber-400',
        accentColor: 'text-amber-400',
      }
    : {
        border: 'border-red-500/80',
        bg: 'bg-red-950/40',
        glow: 'glow-red',
        badgeBg: 'bg-red-900/70',
        badgeBorder: 'border-red-500/60',
        badgeText: 'text-red-400',
        accentColor: 'text-red-400',
      };

  return (
    <div className={`flex flex-col flex-1 min-h-0 w-full max-w-md mx-auto space-y-3 transition-opacity ${
      isStale ? 'opacity-60' : 'opacity-100'
    }`}>
      
      {/* Mains Status Strip */}
      <div className="bg-[#1E293B]/80 border border-slate-700/80 rounded-2xl p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className={`w-3 h-3 rounded-full ${
            isPowerLost 
              ? 'bg-red-500 animate-pulse' 
              : isPowerOk 
              ? 'bg-emerald-500' 
              : 'bg-slate-500'
          }`} />
          <span className="text-xs font-mono font-bold uppercase tracking-wider text-slate-300">
            {isPowerLost ? 'Mains: LOST' : isPowerOk ? 'Mains: OK' : 'Waiting for data'}
          </span>
          {isStale && (
            <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-950 text-amber-400 border border-amber-500/40 animate-pulse">
              STALE
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-mono font-black uppercase tracking-wider border flex items-center gap-1.5 ${
            isPowerLost
              ? 'bg-red-950/80 text-red-300 border-red-500/50'
              : isPowerOk
              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
              : 'bg-slate-800 text-slate-400 border-slate-700'
          }`}>
            {isPowerLost ? (
              <ZapOff className="w-3.5 h-3.5 text-red-400" />
            ) : isPowerOk ? (
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Activity className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>{isPowerLost ? 'Mains: LOST' : isPowerOk ? 'Mains: OK' : 'Waiting for data'}</span>
          </span>

          <button
            onClick={onOpenTorch}
            className="min-h-[40px] min-w-[40px] p-2 bg-slate-800 hover:bg-slate-700 text-amber-400 border border-slate-600 rounded-xl transition flex items-center justify-center active:scale-95"
            title="Emergency Screen Torch"
            aria-label="Torch mode"
          >
            <Flashlight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Requirement 6: Clear RED ALERT BANNER when mains is LOST */}
      {isPowerLost && (
        <div className="w-full p-4 rounded-2xl bg-red-600 border-2 border-red-500 text-white shadow-xl animate-pulse flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-black/25 flex items-center justify-center shrink-0">
              <ZapOff className="w-6 h-6 text-white stroke-[2.5]" />
            </div>
            <div>
              <div className="text-[10px] font-mono font-black uppercase tracking-widest text-red-100">
                CRITICAL OUTAGE ALERT
              </div>
              <div className="text-xl sm:text-2xl font-black uppercase tracking-tight leading-tight">
                MAINS POWER LOST
              </div>
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-red-100">
              Supercap Left
            </div>
            <div className="text-2xl font-mono font-black text-white">
              {cap !== null ? `${cap}s` : '--'}
            </div>
          </div>
        </div>
      )}

      {/* SUPERCAP COUNTDOWN RUNTIME STRIP */}
      <div className="bg-[#1E293B]/80 border border-slate-700/80 rounded-2xl p-2.5 px-3 flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-2">
          <Zap className={`w-3.5 h-3.5 ${isPowerLost && cap !== null && cap > 0 ? 'text-amber-400 animate-pulse' : 'text-slate-400'}`} />
          <span className="text-slate-300 font-bold uppercase tracking-wider">Supercap Backup:</span>
        </div>
        <span className={`font-black text-xs sm:text-sm ${
          isPowerLost && cap !== null && cap > 0
            ? 'text-amber-400 animate-pulse'
            : isPowerLost && cap === 0
            ? 'text-red-400'
            : isPowerOk
            ? 'text-emerald-400'
            : 'text-slate-400'
        }`}>
          {isPowerLost 
            ? (cap !== null ? (cap > 0 ? `${cap}s countdown` : '0s (Exhausted)') : '--')
            : isPowerOk 
            ? 'Mains OK' 
            : '--'}
        </span>
      </div>

      {/* MAIN IMMERSIVE VERDICT CARD */}
      <div 
        className={`flex-1 rounded-3xl border-2 ${cardTheme.border} ${cardTheme.bg} ${cardTheme.glow} p-6 sm:p-7 flex flex-col justify-between transition-all duration-200 relative overflow-hidden`}
      >
        {/* Ambient background watermark icon */}
        <div className="absolute -right-12 -bottom-12 opacity-5 pointer-events-none select-none">
          {isPowerOk && <ShieldCheck className="w-72 h-72 text-emerald-400" />}
          {isHouseFault && <Home className="w-72 h-72 text-amber-400" />}
          {isGridFault && <Building2 className="w-72 h-72 text-red-400" />}
        </div>

        {/* Top Header Row of the Card */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono font-black tracking-widest uppercase border ${cardTheme.badgeBg} ${cardTheme.badgeBorder} ${cardTheme.badgeText}`}>
              <Radio className="w-3.5 h-3.5" />
              {isWaiting 
                ? 'DIAGNOSTIC: WAITING FOR DATA' 
                : isPowerOk 
                ? 'DIAGNOSTIC: IDLE' 
                : isHouseFault 
                ? 'DIAGNOSTIC: ISOLATED' 
                : 'DIAGNOSTIC: GRID WIDE'}
            </span>
            <span className="text-xs font-mono text-slate-400">
              Meter #402
            </span>
          </div>

          {/* STATE CONTENT */}
          {isWaiting && (
            <div className="space-y-4 pt-4">
              <div className="w-16 h-16 rounded-2xl bg-slate-800 border-2 border-slate-700 flex items-center justify-center text-slate-400">
                <Activity className="w-10 h-10 animate-pulse" />
              </div>

              <div className="space-y-2">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-none uppercase">
                  WAITING FOR DATA
                </h1>
                <p className="text-xl sm:text-2xl font-bold text-slate-400 leading-snug">
                  Connecting to live ESP32 MQTT stream on pcc/blackoutai/data.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 text-slate-300 text-base space-y-2">
                <div className="flex justify-between items-center py-1">
                  <span>DISCOM Feeder Status:</span>
                  <span className="font-mono font-bold text-slate-400">--</span>
                </div>
                <div className="flex justify-between items-center py-1 border-t border-slate-800">
                  <span>Local Mesh Meters:</span>
                  <span className="font-mono font-bold text-slate-400">--</span>
                </div>
                <div className="flex justify-between items-center py-1 border-t border-slate-800">
                  <span>Supercap Remaining:</span>
                  <span className="font-mono font-bold text-slate-400">--</span>
                </div>
              </div>
            </div>
          )}

          {isPowerOk && (
            <div className="space-y-4 pt-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border-2 border-emerald-500/60 flex items-center justify-center text-emerald-400">
                <CheckCircle2 className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white tracking-tight leading-none uppercase">
                  POWER OK
                </h1>
                <p className="text-2xl sm:text-2xl font-bold text-emerald-400 leading-snug">
                  Mains voltage stable. All neighborhood circuits live.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900/80 border border-slate-700/80 text-slate-300 text-base">
                <div className="flex justify-between items-center py-1">
                  <span>DISCOM Feeder Status:</span>
                  <span className="font-mono font-bold text-emerald-400">NORMAL (50 Hz)</span>
                </div>
                <div className="flex justify-between items-center py-1 border-t border-slate-800">
                  <span>Local Mesh Meters:</span>
                  <span className="font-mono font-bold text-white">Reporting Active</span>
                </div>
              </div>
            </div>
          )}

          {isHouseFault && (
            <div className="space-y-4 pt-4">
              <div className="w-16 h-16 rounded-2xl bg-amber-500/20 border-2 border-amber-500/60 flex items-center justify-center text-amber-400 animate-pulse">
                <AlertTriangle className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-mono font-extrabold uppercase tracking-widest text-amber-400">
                  Isolated Internal Trip
                </div>
                <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight leading-none uppercase">
                  HOUSE FAULT
                </h1>
                <p className="text-2xl sm:text-3xl font-extrabold text-amber-300 leading-tight">
                  Only you. Check MCB.
                </p>
                <p className="text-slate-300 text-lg font-medium pt-1">
                  Nearby homes have power. The issue is inside your consumer breaker unit.
                </p>
              </div>

              {/* 1-Tap button opening Safe steps modal */}
              <button
                onClick={onOpenSafeSteps}
                className="w-full min-h-[58px] py-4 px-6 rounded-2xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-black font-black text-xl tracking-wide flex items-center justify-center gap-3 transition shadow-xl shadow-amber-950/60 mt-2"
                aria-label="Open Safe Steps for MCB"
              >
                <span>SAFE STEPS (MCB)</span>
                <ArrowRight className="w-6 h-6 stroke-[3]" />
              </button>
            </div>
          )}

          {isGridFault && (
            <div className="space-y-4 pt-4">
              <div className="w-16 h-16 rounded-2xl bg-red-500/20 border-2 border-red-500/60 flex items-center justify-center text-red-400 animate-pulse">
                <Building2 className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-mono font-extrabold uppercase tracking-widest text-red-400">
                  External Sector Blackout
                </div>
                <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight leading-none uppercase">
                  GRID FAULT
                </h1>
                <p className="text-2xl sm:text-3xl font-extrabold text-red-300 leading-tight">
                  {dark !== null ? dark : '--'} nearby also dark. DISCOM notified.
                </p>
                <p className="text-slate-300 text-lg font-medium pt-1">
                  Do not touch MCB. Substation 11kV Feeder #09 trip auto-reported.
                </p>
              </div>

              {/* DISCOM Telemetry Status Card */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-red-900/60 text-slate-300 space-y-2 text-sm sm:text-base">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Auto-Ticket Ref:</span>
                  <span className="font-mono font-bold text-red-400">#DSC-88219-AUTO</span>
                </div>
                <div className="flex justify-between items-center border-t border-slate-800 pt-1.5">
                  <span className="text-slate-400">Estimated Restore:</span>
                  <span className="font-mono font-bold text-white">
                    {restorationPrediction?.status === 'ESTIMATE_AVAILABLE'
                      ? `${restorationPrediction.remainingMin}–${restorationPrediction.remainingMax} min (${restorationPrediction.confidence})`
                      : 'No estimate'}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-slate-800 pt-1.5">
                  <span className="text-slate-400">DISCOM Lineworker:</span>
                  <span className="font-mono font-bold text-amber-400">Dispatched (Van #4)</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer info */}
        <div className="pt-4 border-t border-slate-800/80 mt-4 flex items-center justify-between text-xs sm:text-sm font-semibold text-slate-400">
          <span>OLED Low-Glare Mode Active</span>
          <span className="font-mono text-slate-500">Live via MQTT</span>
        </div>
      </div>

      {/* RESTORATION-TIME PREDICTOR CARD */}
      <RestorationCard
        prediction={restorationPrediction}
        isOutageActive={isPowerLost}
        retentionDays={retentionDays}
        onRecompute={onRecomputeRestoration}
      />

      {/* NEIGHBOUR-COUNT OVERRIDE COMMAND PANEL */}
      <div className="bg-[#1E293B] border-2 border-slate-700/80 rounded-3xl p-4 sm:p-5 space-y-3 shadow-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio className="w-5 h-5 text-amber-400" />
            <label className="text-base sm:text-lg font-extrabold text-white">
              Neighbour Count Override
            </label>
          </div>
          <span className="min-w-[42px] px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 font-mono font-black text-xl text-center text-amber-400">
            {dark !== null ? dark : '--'}
          </span>
        </div>

        <p className="text-xs font-mono text-slate-400">
          Publish <code className="text-amber-400 font-bold">"D:&lt;n&gt;"</code> to <code className="text-emerald-400 font-bold">pcc/blackoutai/cmd</code>:
        </p>

        {/* 4 preset buttons: 0, 3, 8, 15 */}
        <div className="grid grid-cols-4 gap-2 pt-1">
          {[0, 3, 8, 15].map((n) => {
            const isSelected = dark === n;
            return (
              <button
                key={n}
                onClick={() => sendDark && sendDark(n)}
                className={`py-2.5 px-1 text-sm font-mono font-black rounded-xl border transition active:scale-95 text-center flex flex-col items-center justify-center gap-0.5 ${
                  isSelected
                    ? 'bg-amber-500 text-black border-amber-400 shadow-lg shadow-amber-950/60 ring-2 ring-amber-400/50'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500 hover:text-white'
                }`}
                title={`Publish D:${n} to pcc/blackoutai/cmd`}
              >
                <span className="text-lg font-black">{n}</span>
                <span className="text-[10px] font-bold opacity-80">
                  {n === 0 ? 'MCB (0)' : n === 3 ? 'Few (3)' : n === 8 ? 'Grid (8)' : 'Wide (15)'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

    </div>
  );
}
