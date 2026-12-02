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

const EMPTY_CROWD_REPORTS = [];

const FALLBACK_PREDICTION = {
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
  crowdSamples: 0,
  crowdWeight: 0,
  ownGrouping: null,
  computedAt: 0,
};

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
  crowdReports = EMPTY_CROWD_REPORTS,
}) {
  const [logState, setLogState] = useState(() => {
    try {
      return loadOutageLog();
    } catch (err) {
      console.error('[BlackOutAI] Failed to load outage log:', err);
      return { events: [], retentionDays: 3 };
    }
  });
  const [activeOutage, setActiveOutage] = useState(() => {
    try {
      return loadActiveOutage();
    } catch (err) {
      console.error('[BlackOutAI] Failed to load active outage:', err);
      return null;
    }
  });
  const [prediction, setPrediction] = useState(() => {
    try {
      return predictRestorationTime({
        ownLog: logState.events,
        crowdReports,
        areaCode,
        outageStartMs: activeOutage?.lossAt ?? Date.now(),
      });
    } catch (err) {
      console.error('[BlackOutAI] Initial restoration prediction failed:', err);
      return FALLBACK_PREDICTION;
    }
  });

  const prevMainsRef = useRef(mainsStatus);
  const logStateRef = useRef(logState);
  const activeOutageRef = useRef(activeOutage);
  const crowdReportsRef = useRef(crowdReports);

  logStateRef.current = logState;
  activeOutageRef.current = activeOutage;
  crowdReportsRef.current = Array.isArray(crowdReports) ? crowdReports : EMPTY_CROWD_REPORTS;

  const recompute = useCallback(
    (currentEvents, currentActive) => {
      try {
        const events = currentEvents ?? logStateRef.current.events;
        const active = currentActive !== undefined ? currentActive : activeOutageRef.current;
        const nowMs = Date.now();
        const result = predictRestorationTime({
          ownLog: events,
          crowdReports: crowdReportsRef.current,
          areaCode,
          outageStartMs: active ? active.lossAt : nowMs,
          nowMs,
        });
        setPrediction(result);
        return result;
      } catch (err) {
        console.error('[BlackOutAI] Restoration prediction failed:', err);
        return null;
      }
    },
    [areaCode]
  );

  // Detect live mainsStatus transitions (OK <-> LOST) and persist event log
  useEffect(() => {
    const prev = prevMainsRef.current;
    prevMainsRef.current = mainsStatus;

    try {
      const nowMs = Date.now();
      const currentActive = activeOutageRef.current;
      const currentLog = logStateRef.current;

      if (mainsStatus === 'LOST' && prev !== 'LOST') {
        // Power loss started (if not already tracking an active outage)
        const nextActive = currentActive ?? {
          id: `outage_${nowMs}`,
          nodeId,
          areaCode,
          lossAt: nowMs,
          faultType,
        };
        activeOutageRef.current = nextActive;
        setActiveOutage(nextActive);
        saveActiveOutage(nextActive);
        recompute(currentLog.events, nextActive);
      } else if (mainsStatus === 'OK' && currentActive) {
        // Power restored — compute duration and discard < 1 min sensor noise
        const durationMin = (nowMs - currentActive.lossAt) / 60000;
        let nextLogState = currentLog;

        if (Number.isFinite(durationMin) && durationMin >= MIN_VALID_DURATION_MIN) {
          const lossDate = new Date(currentActive.lossAt);
          const completedEvent = {
            id: currentActive.id,
            nodeId: currentActive.nodeId,
            areaCode: currentActive.areaCode,
            lossAt: currentActive.lossAt,
            restoreAt: nowMs,
            durationMin: Number(durationMin.toFixed(2)),
            hourOfDay: lossDate.getHours(),
            weekday: lossDate.getDay(),
            faultType: faultType !== 'UNKNOWN' ? faultType : currentActive.faultType,
          };
          nextLogState = saveOutageLog([...currentLog.events, completedEvent], nowMs);
          logStateRef.current = nextLogState;
          setLogState(nextLogState);
        }

        activeOutageRef.current = null;
        setActiveOutage(null);
        saveActiveOutage(null);
        recompute(nextLogState.events, null);
      }
    } catch (err) {
      console.error('[BlackOutAI] Mains transition prediction error:', err);
    }
  }, [mainsStatus, faultType, areaCode, nodeId, recompute]);

  // Recompute non-blockingly on crowd/area changes and every 5 minutes while outage is active
  const crowdLen = Array.isArray(crowdReports) ? crowdReports.length : 0;
  useEffect(() => {
    const timerId = setTimeout(() => {
      recompute();
    }, 0);

    if (mainsStatus !== 'LOST') {
      return () => clearTimeout(timerId);
    }

    const intervalId = setInterval(() => {
      recompute();
    }, RECOMPUTE_INTERVAL_MS);

    return () => {
      clearTimeout(timerId);
      clearInterval(intervalId);
    };
  }, [mainsStatus, areaCode, crowdLen, recompute]);

  return {
    prediction,
    outageLog: logState.events,
    retentionDays: logState.retentionDays,
    activeOutage,
    recomputeNow: () => recompute(),
  };
}
