import type { AudioRecorder } from "expo-audio";
import { useEffect, useRef, useState } from "react";

import { createQuietLevelTracker } from "./quietLevelTracker";

const POLL_MS = 100;

/** Loudest and current metering value (dBFS) during a take, plus whether the mic has stayed too quiet. */
export function usePeakLevelMeter(recorder: AudioRecorder, thresholdDbfs = -45, minLevelDbfs = -50) {
  const peakRef = useRef(Number.NEGATIVE_INFINITY);
  const currentRef = useRef(Number.NEGATIVE_INFINITY);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const trackerRef = useRef(createQuietLevelTracker(thresholdDbfs, minLevelDbfs));
  const [isTooQuiet, setIsTooQuiet] = useState(false);

  const stop = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    currentRef.current = Number.NEGATIVE_INFINITY;
    trackerRef.current.reset();
    setIsTooQuiet(false);
  };

  const start = () => {
    stop();
    peakRef.current = Number.NEGATIVE_INFINITY;
    trackerRef.current = createQuietLevelTracker(thresholdDbfs, minLevelDbfs);
    intervalRef.current = setInterval(() => {
      const status = recorder.getStatus();
      // iOS meters 0 dB while idle; only trust a live take.
      if (!status.isRecording || status.metering === undefined) return;
      currentRef.current = status.metering;
      peakRef.current = Math.max(peakRef.current, status.metering);
      const nextTooQuiet = trackerRef.current.sample(status.metering, Date.now());
      setIsTooQuiet((prev) => (prev === nextTooQuiet ? prev : nextTooQuiet));
    }, POLL_MS);
  };

  useEffect(() => stop, []);

  return {
    start,
    stop,
    peakDbfs: () => peakRef.current,
    currentDbfs: () => currentRef.current,
    isTooQuiet,
  };
}
