import { TaskDetailDTO } from "@/shared/models/task-detail-dto";
import { TaskFilterGroup } from "../models/task-filter-group";

export function filterSelectedTask({
  selectedDayTasks,
  now,
}: {
  selectedDayTasks: TaskDetailDTO[];
  now: number;
}): TaskFilterGroup[] {
  const allTasks = selectedDayTasks;

  const todoTasks: TaskDetailDTO[] = [];
  const inProgressTasks: TaskDetailDTO[] = [];
  const doneTasks: TaskDetailDTO[] = [];
  const overdueTasks: TaskDetailDTO[] = [];

  for (const task of selectedDayTasks) {
    if (task.isDone) {
      doneTasks.push(task);
    } else if (isTaskOverdue(task, now)) {
      overdueTasks.push(task);
    } else {
      todoTasks.push(task);
      if (task.startTime && task.endTime && Date.parse(task.startTime) <= now && now < Date.parse(task.endTime)) {
        inProgressTasks.push(task);
      }
    }
  }

  return [
    {
      status: "All",
      count: allTasks.length,
      tasks: allTasks,
    },
    {
      status: "To Do",
      count: todoTasks.length,
      tasks: todoTasks,
    },
    {
      status: "In Progress",
      count: inProgressTasks.length,
      tasks: inProgressTasks,
    },
    {
      status: "Done",
      count: doneTasks.length,
      tasks: doneTasks,
    },
    {
      status: "Overdue",
      count: overdueTasks.length,
      tasks: overdueTasks,
    },
  ];
}

export function isTaskOverdue(task: TaskDetailDTO, now: number): boolean {
  return !task.isDone && Boolean(task.endTime) && Date.parse(task.endTime) <= now;
}
