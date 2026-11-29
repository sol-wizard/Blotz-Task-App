import { useEffect, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";

export function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => setNow(Date.now());
    const sync = (status: AppStateStatus | null) => {
      clearInterval(timer);
      if (status === "active" || status === null) {
        refresh();
        timer = setInterval(refresh, intervalMs);
      }
    };

    const subscription = AppState.addEventListener("change", sync);
    sync(AppState.currentState);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [intervalMs]);

  return now;
}
