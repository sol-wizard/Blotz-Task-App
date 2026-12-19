import { useTaskStatusTimestamp } from "@/shared/hooks/useTaskStatusTimestamp";
import { FlatList, Pressable, View } from "react-native";
import { TaskStatusRow } from "../../../shared/components/task-status-row";
import { TaskListPlaceholder } from "./tasklist-placeholder";
import { TaskDetailDTO } from "@/shared/models/task-detail-dto";
import useTaskMutations from "@/shared/hooks/useTaskMutations";
import { useEffect, useRef, useState } from "react";
import { isToday } from "date-fns";
import { analytics } from "@/shared/services/analytics";
import { TaskStatusType } from "../models/task-status-type";
import { filterSelectedTask } from "../util/task-counts";
import useSelectedDayTasks from "@/shared/hooks/useSelectedDayTasks";
import LoadingScreen from "@/shared/components/loading-screen";
import Animated from "react-native-reanimated";
import { MotionAnimations } from "@/shared/constants/animations/motion";
import TaskCard from "./task-card";
import { getRecurringOccurrenceIdentity } from "@/shared/util/task-occurrence-identity";
import { useSwipeableManager } from "@/feature/notes/hooks/useSwipeableManager";

// Module scope: `today_tasks_shown` is once per process, not once per mount of this list.
let hasTrackedTodayTasksShown = false;
export const FilteredTaskList = ({
  selectedDay,
  onOpenMode,
  onListAreaLayout,
}: {
  selectedDay: Date;
  onOpenMode: () => void;
  // Called with the area below the status tabs whenever its size changes (e.g. the week calendar
  // opening or closing), so the screen can keep the floating + inside it.
  onListAreaLayout?: (listArea: View) => void;
}) => {
  const [selectedStatus, setSelectedStatus] = useState<TaskStatusType>("To Do");
  const listAreaRef = useRef<View>(null);

  const { deleteTask, isDeleting } = useTaskMutations();

  const { selectedDayTasks, isLoading, isSuccess } = useSelectedDayTasks({ selectedDay });

  const now = useTaskStatusTimestamp(selectedDayTasks);

  useEffect(() => {
    if (hasTrackedTodayTasksShown || !isSuccess || !isToday(selectedDay)) return;
    hasTrackedTodayTasksShown = true;
    analytics.trackTodayTasksShown({ msSinceLaunch: analytics.msSinceLaunch() });
  }, [isSuccess, selectedDay]);

  const { onRowOpen, closeAllRows } = useSwipeableManager();

  const filteredSelectedDayTasks = filterSelectedTask({
    now,
    selectedDayTasks: selectedDayTasks ?? [],
  });
  const safeFilteredTasks = Array.isArray(filteredSelectedDayTasks) ? filteredSelectedDayTasks : [];
  const tasksOfSelectedStatus = safeFilteredTasks.find(
    (item) => item.status === selectedStatus,
  )?.tasks;
  const findStatusCount = (status: TaskStatusType) => {
    return filteredSelectedDayTasks.find((g) => g.status === status)?.count ?? 0;
  };

  const renderTask = ({ item }: { item: TaskDetailDTO }) => (
    <Animated.View
      entering={MotionAnimations.upEntering}
      exiting={MotionAnimations.leftExiting}
      layout={MotionAnimations.layout}
      className="shadow shadow-gray-200"
    >
      <TaskCard
        now={now}
        task={item}
        deleteTask={deleteTask}
        isDeleting={isDeleting}
        selectedDay={selectedDay}
        onOpenMode={onOpenMode}
        onRowOpen={onRowOpen}
      />
    </Animated.View>
  );

  return (
    <Animated.View className="flex-1" layout={MotionAnimations.layout}>
      <Animated.View layout={MotionAnimations.layout}>
        <TaskStatusRow
          allTaskCount={findStatusCount("All")}
          todoTaskCount={findStatusCount("To Do")}
          inProgressTaskCount={findStatusCount("In Progress")}
          overdueTaskCount={findStatusCount("Overdue")}
          doneTaskCount={findStatusCount("Done")}
          selectedStatus={selectedStatus}
          onChange={setSelectedStatus}
          selectedDay={selectedDay}
        />
      </Animated.View>

      <View
        ref={listAreaRef}
        className="flex-1"
        onLayout={() => {
          if (listAreaRef.current) onListAreaLayout?.(listAreaRef.current);
        }}
      >
        {isLoading ? (
          <LoadingScreen />
        ) : tasksOfSelectedStatus && tasksOfSelectedStatus.length > 0 ? (
          <FlatList
            className="flex-1"
            data={tasksOfSelectedStatus}
            // paddingBottom lets the last task scroll up from under the floating + on Home.
            contentContainerStyle={{
              paddingHorizontal: 22,
              paddingTop: 8,
              paddingBottom: 88,
              gap: 12,
              flexGrow: 1,
            }}
            renderItem={renderTask}
            keyExtractor={(task, index) => {
              const recurringOccurrence = getRecurringOccurrenceIdentity(task);
              if (recurringOccurrence) {
                return `virtual-${recurringOccurrence.recurringTaskId}-${recurringOccurrence.occurrenceDate}`;
              }
              if (task.id != null) return `task-${task.id}`;
              return `task-fallback-${index}`;
            }}
            onScrollBeginDrag={closeAllRows}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={<Pressable className="flex-1 min-h-96" onPress={closeAllRows} />}
          />
        ) : (
          <TaskListPlaceholder selectedStatus={selectedStatus} />
        )}
      </View>
    </Animated.View>
  );
};
