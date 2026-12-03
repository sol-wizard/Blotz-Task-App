import { useEffect, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import { getNextTaskStatusChange } from "@/feature/calendar/util/task-counts";
import type { TaskDetailDTO } from "@/shared/models/task-detail-dto";

/**
 * Updates the timestamp when a task is due to change status
 * or when the app returns to the foreground.
 */
export function useTaskStatusTimestamp(tasks: TaskDetailDTO[]) {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (tasks.length === 0) return;

    let timer: ReturnType<typeof setTimeout> | undefined;

    function refreshAndSchedule() {
      clearTimeout(timer);

      const currentTime = Date.now();
      setNow(currentTime);

      const nextChange = getNextTaskStatusChange(tasks, currentTime);
      if (nextChange === null) return;

      // Native timers accept delays up to a signed 32-bit integer.
      const delay = Math.min(nextChange - currentTime, 2_147_483_647);
      timer = setTimeout(refreshAndSchedule, delay);
    }

    function sync(status: AppStateStatus | null) {
      if (status === "active" || status === null) {
        refreshAndSchedule();
      } else {
        clearTimeout(timer);
      }
    }

    const subscription = AppState.addEventListener("change", sync);
    sync(AppState.currentState);

    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [tasks]);

  return now;
}