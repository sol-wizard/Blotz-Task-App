export const TOO_QUIET_HOLD_MS = 1500;

export type QuietLevelTracker = {
  /** Feed a live metering sample (dBFS) at `nowMs`; returns whether the take is currently too quiet. */
  sample: (levelDbfs: number, nowMs: number) => boolean;
  /** Reset state when a recording starts or stops. */
  reset: () => void;
};

/**
 * Tracks whether voice input stays in the "too quiet" band (`[minLevelDbfs, thresholdDbfs)`)
 * continuously for `holdMs`. Pure silence (`< minLevelDbfs`) and normal speech (`>= thresholdDbfs`)
 * both reset the timer.
 */
export function createQuietLevelTracker(
  thresholdDbfs: number,
  minLevelDbfs: number,
  holdMs = TOO_QUIET_HOLD_MS,
): QuietLevelTracker {
  let quietSinceMs: number | null = null;

  return {
    sample(levelDbfs: number, nowMs: number) {
      if (levelDbfs < minLevelDbfs || levelDbfs >= thresholdDbfs) {
        quietSinceMs = null;
        return false;
      }

      if (quietSinceMs === null) {
        quietSinceMs = nowMs;
      }

      return nowMs - quietSinceMs >= holdMs;
    },
    reset() {
      quietSinceMs = null;
    },
  };
}
