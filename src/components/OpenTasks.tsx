import { useMemo } from "preact/hooks";
import { todayRef } from "../state/dates";
import { PALETTE, onColor } from "../state/palette";
import type { TaskGroup, TaskItem } from "../state/store";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateBadge(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const t = todayRef();
  const targetMs = new Date(y, mo, d, 12, 0, 0).getTime();
  const todayMs = new Date(t.y, t.m, t.d, 12, 0, 0).getTime();
  const diffDays = Math.round((todayMs - targetMs) / 86_400_000);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1) {
    if (diffDays < 7) return `${diffDays}d ago`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
    if (diffDays < 365) return `${Math.floor(diffDays / 30)}mon ago`;
    return `${Math.floor(diffDays / 365)}y ago`;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    ...(y !== t.y ? { year: "numeric" } : null),
  }).format(new Date(y, mo, d));
}

export function OpenTasks(props: {
  year: number;
  month: number;
  day: number;
  tasks: TaskItem[];
  taskGroups: TaskGroup[];
  locked?: boolean;
  onToggleTask: (id: string) => void;
  onOpenTasks: () => void;
}) {
  const today = todayRef();
  const selectedKey = `${props.year}-${pad2(props.month + 1)}-${pad2(props.day)}`;
  const isToday =
    props.year === today.y && props.month === today.m && props.day === today.d;

  const groupMap = useMemo(() => {
    const map = new Map<number, TaskGroup>();
    for (const g of props.taskGroups) {
      map.set(g.id, g);
    }
    return map;
  }, [props.taskGroups]);

  const { dayTasks, allOpenTasks } = useMemo(() => {
    const open = props.tasks.filter((t) => !t.done);
    const forDay = open.filter((t) => t.date === selectedKey);
    const rest = open.filter((t) => t.date !== selectedKey);
    return { dayTasks: forDay, allOpenTasks: rest };
  }, [props.tasks, selectedKey]);

  const dayHeading = isToday
    ? "Today's tasks"
    : `Tasks — ${new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
      }).format(new Date(props.year, props.month, props.day))}`;

  const renderRow = (task: TaskItem, keyPrefix: string) => {
    const g = task.groupId !== null ? groupMap.get(task.groupId) : undefined;
    const groupColor = g ? PALETTE[g.color] : "var(--muted)";
    const checkColor = g ? onColor(groupColor) : "var(--bg)";
    const badge = task.date ? formatDateBadge(task.date) : null;
    const todayKey = `${today.y}-${pad2(today.m + 1)}-${pad2(today.d)}`;
    const isOverdue = Boolean(task.date && !task.done && task.date < todayKey);

    return (
      <div key={`${keyPrefix}-${task.id}`} class="open-task-row">
        <button
          type="button"
          class={`task-chk${task.done ? " checked" : ""}`}
          style={
            task.done
              ? {
                  background: groupColor,
                  borderColor: groupColor,
                  color: checkColor,
                }
              : { borderColor: groupColor }
          }
          disabled={props.locked}
          aria-label={
            props.locked
              ? "Tasks locked"
              : task.done
                ? "Mark as incomplete"
                : "Mark as complete"
          }
          onClick={() => {
            if (props.locked) return;
            props.onToggleTask(task.id);
          }}
        />
        <span class="open-task-text">{task.text}</span>
        {badge && (
          <span
            class={`task-date-badge${badge === "Today" ? " is-today" : isOverdue ? " is-overdue" : ""}`}
            title={task.date}
          >
            {badge}
          </span>
        )}
      </div>
    );
  };

  return (
    <section class="open-tasks-sec" aria-label="Open tasks">
      <div class="open-tasks-head">
        <span class="open-tasks-title">{dayHeading}</span>
        <div class="open-tasks-head-actions">
          {props.locked && (
            <span class="open-tasks-locked-badge" title="Calendar is locked">
              Locked
            </span>
          )}
          <button
            type="button"
            class="open-tasks-manage-btn"
            onClick={props.onOpenTasks}
          >
            Manage
          </button>
        </div>
      </div>

      {dayTasks.length === 0 ? (
        <div class="open-tasks-empty">
          {isToday ? "No tasks scheduled for today." : "No tasks for this day."}
        </div>
      ) : (
        <div class="open-tasks-list">
          {dayTasks.map((t) => renderRow(t, "day"))}
        </div>
      )}

      <div class="open-tasks-subhead">
        <span>All tasks ({allOpenTasks.length})</span>
      </div>

      {allOpenTasks.length === 0 ? (
        <div class="open-tasks-empty">No open tasks.</div>
      ) : (
        <div class="open-tasks-list">
          {allOpenTasks.map((t) => renderRow(t, "all"))}
        </div>
      )}
    </section>
  );
}
