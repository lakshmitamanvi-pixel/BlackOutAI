import { useState, useEffect, useRef, useCallback } from 'react';
import {
  MIN_VALID_DURATION_MIN,
  RECOMPUTE_INTERVAL_MS,
  loadOutageLog,
  saveOutageLog,
  loadActiveOutage,
  saveActiveOutage,
  predictRestorationTime,
} from '../utils/restorationPredictor';

/**
 * React hook managing:
 * 1. Own outage event log (lossAt / restoreAt) with 3-day -> 30-day adaptive retention.
 * 2. Automatic < 1 min sensor noise filtering.
 * 3. Recomputing restoration range every 5 minutes while an outage is active.
 */
export function useRestorationPredictor({
  mainsStatus,
  faultType = 'UNKNOWN',
  areaCode = '560034',
  nodeId = 'meter-402',
  crowdReports = [],
}) {
  const [logState, setLogState] = useState(() => loadOutageLog());
  const [activeOutage, setActiveOutage] = useState(() => loadActiveOutage());
  const [prediction, setPrediction] = useState(() =>
    predictRestorationTime({
      ownLog: loadOutageLog().events,
      crowdReports,
      areaCode,
      outageStartMs: loadActiveOutage()?.lossAt ?? Date.now(),
    })
  );

  const prevMainsRef = useRef(mainsStatus);

  const recompute = useCallback(
    (currentEvents = logState.events, currentActive = activeOutage) => {
      const nowMs = Date.now();
      const result = predictRestorationTime({
        ownLog: currentEvents,
        crowdReports,
        areaCode,
        outageStartMs: currentActive ? currentActive.lossAt : nowMs,
        nowMs,
      });
      setPrediction(result);
      return result;
    },
    [logState.events, activeOutage, crowdReports, areaCode]
  );

  // Detect live mainsStatus transitions (OK <-> LOST) and persist event log
  useEffect(() => {
    const prev = prevMainsRef.current;
    prevMainsRef.current = mainsStatus;

    const nowMs = Date.now();

    if (mainsStatus === 'LOST' && prev !== 'LOST') {
      // Power loss started (if not already tracking an active outage)
      const nextActive = activeOutage ?? {
        id: `outage_${nowMs}`,
        nodeId,
        areaCode,
        lossAt: nowMs,
        faultType,
      };
      setActiveOutage(nextActive);
      saveActiveOutage(nextActive);
      recompute(logState.events, nextActive);
    } else if (mainsStatus === 'OK' && activeOutage) {
      // Power restored — compute duration and discard < 1 min sensor noise
      const durationMin = (nowMs - activeOutage.lossAt) / 60000;
      let nextLogState = logState;

      if (durationMin >= MIN_VALID_DURATION_MIN) {
        const lossDate = new Date(activeOutage.lossAt);
        const completedEvent = {
          id: activeOutage.id,
          nodeId: activeOutage.nodeId,
          areaCode: activeOutage.areaCode,
          lossAt: activeOutage.lossAt,
          restoreAt: nowMs,
          durationMin: Number(durationMin.toFixed(2)),
          hourOfDay: lossDate.getHours(),
          weekday: lossDate.getDay(),
          faultType: faultType !== 'UNKNOWN' ? faultType : activeOutage.faultType,
        };
        nextLogState = saveOutageLog([...logState.events, completedEvent], nowMs);
        setLogState(nextLogState);
      }

      setActiveOutage(null);
      saveActiveOutage(null);
      recompute(nextLogState.events, null);
    }
  }, [mainsStatus, faultType, areaCode, nodeId, activeOutage, logState, recompute]);

  // Recompute every 5 minutes while outage is active
  useEffect(() => {
    recompute();
    if (mainsStatus !== 'LOST') return undefined;

    const intervalId = setInterval(() => {
      recompute();
    }, RECOMPUTE_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [mainsStatus, recompute]);

  return {
    prediction,
    outageLog: logState.events,
    retentionDays: logState.retentionDays,
    activeOutage,
    recomputeNow: () => recompute(),
  };
}
