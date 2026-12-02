import React, { useState, useEffect } from 'react';
import VerdictTab from './components/VerdictTab';
import FridgeTab from './components/FridgeTab';
import MapTab from './components/MapTab';
import TabBar from './components/TabBar';
import SafeStepsModal from './components/SafeStepsModal';
import TorchOverlay from './components/TorchOverlay';
import { useMqtt } from './hooks/useMqtt';
import { useRestorationPredictor } from './hooks/useRestorationPredictor';
import { Flashlight, Radio } from 'lucide-react';

const EMPTY_CROWD_REPORTS = [];

export default function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState('verdict'); // 'verdict' | 'fridge' | 'map'

  // Live MQTT Hook
  const {
    isConnected,
    brokerStatus,
    espStatus,
    isStale,
    errorMessage: mqttError,
    lastPacket,
    connect: connectESP32,
    disconnect: disconnectESP32,
    sendDark,
  } = useMqtt();

  // Modals & Overlays
  const [isSafeStepsOpen, setIsSafeStepsOpen] = useState(false);
  const [isTorchOpen, setIsTorchOpen] = useState(false);

  // Requirements 4 & 5: Before first message, all fields show null / "--"
  // Mains status is "Waiting for data". Mains = LOST only if d.mains === "LOST"; OK only if d.mains === "OK".
  const mainsStatus = !lastPacket 
    ? 'Waiting for data' 
    : lastPacket.mains === 'LOST' 
    ? 'LOST' 
    : lastPacket.mains === 'OK' 
    ? 'OK' 
    : 'Waiting for data';

  const neighboursDark = lastPacket && lastPacket.dark !== undefined && lastPacket.dark !== null
    ? Number(lastPacket.dark)
    : null;

  const crowdVerdict = lastPacket && typeof lastPacket.crowd === 'string'
    ? lastPacket.crowd
    : null;

  const supercapSeconds = lastPacket && lastPacket.cap !== undefined && lastPacket.cap !== null
    ? Number(lastPacket.cap)
    : null;

  const fridgeTemp = lastPacket && lastPacket.temp !== undefined && lastPacket.temp !== null
    ? Number(lastPacket.temp)
    : null;

  const minsAbove5C = lastPacket && lastPacket.mins !== undefined && lastPacket.mins !== null
    ? Number(lastPacket.mins)
    : null;

  const foodVerdict = lastPacket && typeof lastPacket.food === 'string'
    ? lastPacket.food
    : null;

  const inferredFaultType =
    mainsStatus !== 'LOST'
      ? 'UNKNOWN'
      : crowdVerdict === 'HOUSE FAULT' || (crowdVerdict !== 'GRID FAULT' && neighboursDark === 0)
      ? 'HOUSE'
      : 'GRID';

  const {
    prediction: restorationPrediction,
    retentionDays,
    recomputeNow: recomputeRestoration,
  } = useRestorationPredictor({
    mainsStatus,
    faultType: inferredFaultType,
    areaCode: lastPacket?.area || '560034',
    crowdReports: Array.isArray(lastPacket?.crowdReports) ? lastPacket.crowdReports : EMPTY_CROWD_REPORTS,
  });

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === '1') setActiveTab('verdict');
      if (e.key === '2') setActiveTab('fridge');
      if (e.key === '3') setActiveTab('map');
      if (e.key.toLowerCase() === 't') setIsTorchOpen((prev) => !prev);
      if (e.key.toLowerCase() === 'm') setIsSafeStepsOpen((prev) => !prev);
      if (e.key === 'Escape') {
        setIsSafeStepsOpen(false);
        setIsTorchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col justify-between overflow-x-hidden selection:bg-amber-500 selection:text-black">
      
      {/* 11 PM PANIC HEADER */}
      <header className="w-full max-w-md mx-auto px-4 pt-3 pb-2 flex items-center justify-between border-b border-slate-800 select-none">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400 font-black">
            ⚡
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-lg font-black tracking-tight text-white leading-none">
                BlackOut<span className="text-amber-400">AI</span>
              </span>
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                11 PM MODE
              </span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 tracking-wide mt-0.5">
              Pitch-Black Panic Assistant
            </p>
          </div>
        </div>

        {/* Quick Screen Torch Button */}
        <button
          onClick={() => setIsTorchOpen(true)}
          className="min-h-[46px] px-3.5 py-2 bg-slate-800 hover:bg-slate-700 active:scale-95 text-amber-400 font-mono font-bold text-xs uppercase tracking-wider rounded-xl border border-slate-700 flex items-center gap-1.5 transition shadow-sm"
          title="Turn on high-beam white screen"
        >
          <Flashlight className="w-4 h-4 fill-amber-400" />
          <span>Torch</span>
        </button>
      </header>

      {/* MQTT ESP32 CONNECTION STRIP (Requirements 2 & 3) */}
      <div className="w-full max-w-md mx-auto px-4 py-2.5 bg-[#1E293B]/95 border-b border-slate-800 flex items-center justify-between gap-2 select-none">
        <div className="flex flex-col min-w-0 gap-0.5">
          {/* Requirement 2: Broker status ONLY from real events */}
          <div className="flex items-center gap-2">
            <span 
              className={`w-2.5 h-2.5 rounded-full shrink-0 transition-colors ${
                brokerStatus === 'Broker connected'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                  : 'bg-slate-500'
              }`} 
            />
            <span className="text-xs font-mono font-bold tracking-wider text-slate-200">
              {brokerStatus}
            </span>
          </div>

          {/* Requirement 3: Separate ESP status */}
          <div className="flex items-center gap-2">
            <span 
              className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                espStatus === 'ESP live'
                  ? 'bg-emerald-400 animate-pulse'
                  : isStale
                  ? 'bg-amber-400'
                  : 'bg-slate-500'
              }`} 
            />
            <span className={`text-[11px] font-mono tracking-wide ${
              espStatus === 'ESP live' ? 'text-emerald-400 font-semibold' : 'text-slate-400'
            }`}>
              {espStatus}
            </span>
            {isStale && (
              <span className="text-[10px] font-mono font-black px-1.5 py-0.2 rounded bg-amber-950 text-amber-400 border border-amber-500/40 animate-pulse">
                STALE
              </span>
            )}
          </div>

          {mqttError && (
            <span className="text-[10px] font-mono text-red-400 truncate max-w-[200px]" title={mqttError}>
              {mqttError}
            </span>
          )}
        </div>

        {/* Connect / Disconnect Action Button (Requirement 2) */}
        <div className="shrink-0">
          {brokerStatus !== 'Broker connected' ? (
            <button
              onClick={connectESP32}
              className="min-h-[40px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-mono font-black text-xs uppercase tracking-wider rounded-xl transition shadow flex items-center gap-1.5"
              title="Connect to HiveMQ MQTT Broker over WSS"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>Connect</span>
            </button>
          ) : (
            <button
              onClick={disconnectESP32}
              className="min-h-[40px] px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white font-mono font-bold text-xs uppercase tracking-wider rounded-xl border border-slate-700 transition"
              title="Disconnect MQTT Broker"
            >
              Disconnect
            </button>
          )}
        </div>
      </div>

      {/* MAIN SCREEN AREA */}
      <main className="flex-1 w-full max-w-md mx-auto p-4 flex flex-col min-h-0">
        {activeTab === 'verdict' && (
          <VerdictTab
            isStale={isStale}
            mainsStatus={mainsStatus}
            dark={neighboursDark}
            crowd={crowdVerdict}
            cap={supercapSeconds}
            sendDark={sendDark}
            restorationPrediction={restorationPrediction}
            retentionDays={retentionDays}
            onRecomputeRestoration={recomputeRestoration}
            onOpenSafeSteps={() => setIsSafeStepsOpen(true)}
            onOpenTorch={() => setIsTorchOpen(true)}
          />
        )}

        {activeTab === 'fridge' && (
          <FridgeTab 
            isStale={isStale}
            liveTemp={fridgeTemp}
            liveMins={minsAbove5C}
            liveFood={foodVerdict}
          />
        )}

        {activeTab === 'map' && (
          <MapTab
            isStale={isStale}
            mainsStatus={mainsStatus}
            dark={neighboursDark}
            sendDark={sendDark}
          />
        )}
      </main>

      {/* BOTTOM NAVIGATION */}
      <footer className="w-full shrink-0">
        <TabBar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          mainsStatus={mainsStatus}
          crowdVerdict={crowdVerdict}
        />
      </footer>

      {/* 1-TAP SAFE STEPS MODAL */}
      <SafeStepsModal
        isOpen={isSafeStepsOpen}
        onClose={() => setIsSafeStepsOpen(false)}
        onOpenTorch={() => {
          setIsSafeStepsOpen(false);
          setIsTorchOpen(true);
        }}
      />

      {/* FULL-SCREEN MAX TORCH OVERLAY */}
      <TorchOverlay
        isOpen={isTorchOpen}
        onClose={() => setIsTorchOpen(false)}
      />

    </div>
  );
}
