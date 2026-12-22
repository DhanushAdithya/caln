import { useState, useMemo } from "preact/hooks";
import { todayRef } from "../state/dates";
import { PALETTE, onColor } from "../state/palette";
import type { TaskItem, TaskGroup } from "../state/store";

function formatTaskDateBadge(dateKey: string): string {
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

export function TaskSheet(props: {
  open: boolean;
  tasks: TaskItem[];
  taskGroups: TaskGroup[];
  onClose: () => void;
  onAddTask: (text: string, groupId?: number | null, date?: string) => void;
  onToggleTask: (id: string) => void;
  onUpdateTask: (
    id: string,
    text: string,
    groupId?: number | null,
    date?: string | null,
  ) => void;
  onDeleteTask: (id: string) => void;
  onCreateTaskGroup: (name: string, color: number) => number;
  onUpdateTaskGroup: (
    id: number,
    patch: { name?: string; color?: number },
  ) => void;
  onDeleteTaskGroup: (id: number) => void;
}) {
  if (!props.open) return null;

  const [selectedGroupId, setSelectedGroupId] = useState<
    number | "untagged" | null
  >(null);
  const [managingGroups, setManagingGroups] = useState(false);
  const [newText, setNewText] = useState("");
  const [newDate, setNewDate] = useState("");
  const [newGroupId, setNewGroupId] = useState<number | null>(null);
  const [showCompleted, setShowCompleted] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editGroupId, setEditGroupId] = useState<number | null>(null);
  const [editDate, setEditDate] = useState("");

  // Group creation state
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupColor, setNewGroupColor] = useState(0);
  const [editingColorGroupId, setEditingColorGroupId] = useState<number | null>(
    null,
  );

  const groupMap = useMemo(() => {
    const map = new Map<number, TaskGroup>();
    for (const g of props.taskGroups) {
      map.set(g.id, g);
    }
    return map;
  }, [props.taskGroups]);

  // Fallback to null (All) if selected group is deleted
  const currentGroupId =
    typeof selectedGroupId === "number" && !groupMap.has(selectedGroupId)
      ? null
      : selectedGroupId;

  const filteredTasks = useMemo(() => {
    if (currentGroupId === null) return props.tasks;
    if (currentGroupId === "untagged") {
      return props.tasks.filter(
        (t) => t.groupId === null || !groupMap.has(t.groupId),
      );
    }
    return props.tasks.filter((t) => t.groupId === currentGroupId);
  }, [props.tasks, currentGroupId, groupMap]);

  const { activeTasks, completedTasks } = useMemo(() => {
    const active: TaskItem[] = [];
    const completed: TaskItem[] = [];
    for (const t of filteredTasks) {
      if (t.done) {
        completed.push(t);
      } else {
        active.push(t);
      }
    }
    return { activeTasks: active, completedTasks: completed };
  }, [filteredTasks]);

  const handleAdd = (e?: Event) => {
    if (e) e.preventDefault();
    const val = newText.trim();
    if (!val) return;
    const validGroupId =
      newGroupId !== null && groupMap.has(newGroupId) ? newGroupId : null;
    props.onAddTask(val, validGroupId, newDate || undefined);
    setNewText("");
    setNewDate("");
  };

  const handleCreateGroup = (e?: Event) => {
    e?.preventDefault();
    const trimmed = newGroupName.trim();
    if (!trimmed) return;
    const newId = props.onCreateTaskGroup(trimmed, newGroupColor);
    setNewGroupName("");
    setNewGroupColor((newGroupColor + 1) % PALETTE.length);
    setSelectedGroupId(newId);
  };

  const startEdit = (task: TaskItem) => {
    setEditingId(task.id);
    setEditText(task.text);
    setEditGroupId(
      task.groupId !== null && groupMap.has(task.groupId) ? task.groupId : null,
    );
    setEditDate(task.date ?? "");
  };

  const saveEdit = (id: string) => {
    const val = editText.trim();
    if (val) {
      props.onUpdateTask(id, val, editGroupId, editDate || null);
    }
    setEditingId(null);
  };

  const activeGroup =
    typeof currentGroupId === "number" ? groupMap.get(currentGroupId) : null;

  const selectedAddGroup =
    newGroupId !== null ? groupMap.get(newGroupId) : null;

  const untaggedCount = props.tasks.filter(
    (t) => !t.done && (t.groupId === null || !groupMap.has(t.groupId)),
  ).length;

  const renderTaskRow = (task: TaskItem) => {
    const isEditing = editingId === task.id;
    const g = task.groupId !== null ? groupMap.get(task.groupId) : undefined;
    const groupColor = g ? PALETTE[g.color] : "var(--muted)";
    const checkIconColor = g ? onColor(groupColor) : "var(--bg)";

    return (
      <div key={task.id} class="task-row">
        <button
          type="button"
          class={`task-chk${task.done ? " checked" : ""}`}
          style={
            task.done
              ? {
                  background: groupColor,
                  borderColor: groupColor,
                  color: checkIconColor,
                }
              : {
                  borderColor: groupColor,
                }
          }
          onClick={() => props.onToggleTask(task.id)}
          aria-label={task.done ? "Mark as incomplete" : "Mark as complete"}
        >
          {task.done && (
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </button>

        {isEditing ? (
          <div
            class="task-edit-wrap"
            onFocusOut={(e) => {
              const next = e.relatedTarget as Node | null;
              if (!next || !e.currentTarget.contains(next)) {
                saveEdit(task.id);
              }
            }}
          >
            <input
              type="text"
              class="sh-input task-edit-input"
              value={editText}
              autoFocus
              onInput={(e) => setEditText((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  saveEdit(task.id);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditingId(null);
                }
              }}
            />
            <div class="task-edit-meta">
              <input
                type="date"
                class="task-date-input"
                aria-label="Task date"
                value={editDate}
                onInput={(e) =>
                  setEditDate((e.target as HTMLInputElement).value)
                }
              />
              {editDate && (
                <button
                  type="button"
                  class="task-date-clear"
                  aria-label="Clear date"
                  title="Clear date"
                  onClick={() => setEditDate("")}
                >
                  ×
                </button>
              )}
              <select
                class="task-group-select"
                aria-label="Task group"
                value={editGroupId === null ? "" : String(editGroupId)}
                onChange={(e) => {
                  const raw = (e.target as HTMLSelectElement).value;
                  setEditGroupId(raw ? parseInt(raw, 10) : null);
                }}
              >
                <option value="">Untagged</option>
                {props.taskGroups.map((tg) => (
                  <option key={tg.id} value={String(tg.id)}>
                    {tg.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div
            class="task-text-wrap"
            title="Click to edit"
            onClick={() => startEdit(task)}
          >
            <span
              class={`task-text${task.done ? " task-done" : ""}`}
              style={
                task.done
                  ? {
                      textDecorationColor: groupColor,
                    }
                  : undefined
              }
            >
              {task.text}
            </span>
            {task.date &&
              (() => {
                const t = todayRef();
                const todayKey = `${t.y}-${String(t.m + 1).padStart(2, "0")}-${String(t.d).padStart(2, "0")}`;
                const label = formatTaskDateBadge(task.date);
                const isOverdue = !task.done && task.date < todayKey;
                return (
                  <span
                    class={`task-date-badge${label === "Today" ? " is-today" : isOverdue ? " is-overdue" : ""}`}
                    title={task.date}
                  >
                    {label}
                  </span>
                );
              })()}
          </div>
        )}

        <button
          type="button"
          class="sh-icon-act sh-del"
          title="Delete task"
          aria-label={`Delete task ${task.text}`}
          onClick={() => props.onDeleteTask(task.id)}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
      </div>
    );
  };

  return (
    <>
      <div class="ovl" onClick={props.onClose} />
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Tasks">
        <div class="sh-head">
          <b>
            {managingGroups
              ? "Manage Task Groups"
              : `Tasks (${activeTasks.length})`}
          </b>
          <button
            type="button"
            class="icon-btn"
            aria-label="Close"
            onClick={props.onClose}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div class="sh-body">
          {managingGroups ? (
            <div class="task-manage-view">
              <div class="task-manage-bar">
                <button
                  type="button"
                  class="sh-install-btn task-back-btn"
                  onClick={() => setManagingGroups(false)}
                >
                  ← Back to tasks
                </button>
              </div>

              <form class="sh-new-form" onSubmit={handleCreateGroup}>
                <div class="sh-new-row">
                  <span
                    class="dot-preview"
                    style={{ background: PALETTE[newGroupColor] }}
                  />
                  <input
                    type="text"
                    class="sh-input"
                    placeholder="New group name..."
                    maxLength={24}
                    value={newGroupName}
                    onInput={(e) =>
                      setNewGroupName((e.target as HTMLInputElement).value)
                    }
                  />
                  <button
                    type="submit"
                    class="sh-btn-add"
                    disabled={!newGroupName.trim()}
                  >
                    Add
                  </button>
                </div>
                <div class="palette-swatches">
                  {PALETTE.map((hex, idx) => (
                    <button
                      key={hex}
                      type="button"
                      class={`swatch-btn${idx === newGroupColor ? " sel" : ""}`}
                      style={{ background: hex }}
                      aria-label={`Color ${idx + 1}`}
                      onClick={() => setNewGroupColor(idx)}
                    />
                  ))}
                </div>
              </form>

              <div class="sh-groups-list">
                {props.taskGroups.map((g) => {
                  const isColorPicking = editingColorGroupId === g.id;
                  const isOnly = props.taskGroups.length <= 1;
                  return (
                    <div key={g.id} class="sh-group-card">
                      <div class="sh-group-row">
                        <button
                          type="button"
                          class="sh-color-pill"
                          style={{ background: PALETTE[g.color] }}
                          title="Change color"
                          onClick={() =>
                            setEditingColorGroupId(isColorPicking ? null : g.id)
                          }
                        />
                        <input
                          type="text"
                          class="sh-input-name"
                          maxLength={24}
                          value={g.name}
                          onInput={(e) =>
                            props.onUpdateTaskGroup(g.id, {
                              name: (e.target as HTMLInputElement).value,
                            })
                          }
                        />
                        <div class="sh-item-actions">
                          <button
                            type="button"
                            class="sh-icon-act sh-del"
                            title={
                              isOnly
                                ? "At least one group must remain"
                                : "Delete group"
                            }
                            disabled={isOnly}
                            onClick={() => props.onDeleteTaskGroup(g.id)}
                          >
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            >
                              <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                          </button>
                        </div>
                      </div>
                      {isColorPicking && (
                        <div class="palette-swatches compact">
                          {PALETTE.map((hex, colorIdx) => (
                            <button
                              key={hex}
                              type="button"
                              class={`swatch-btn${colorIdx === g.color ? " sel" : ""}`}
                              style={{ background: hex }}
                              onClick={() => {
                                props.onUpdateTaskGroup(g.id, {
                                  color: colorIdx,
                                });
                                setEditingColorGroupId(null);
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* Group filter tabs */}
              <div class="task-tabs-bar">
                <div class="task-tabs-scroll">
                  <button
                    type="button"
                    class={`task-tab${currentGroupId === null ? " on" : ""}`}
                    onClick={() => setSelectedGroupId(null)}
                  >
                    All{" "}
                    <span class="task-tab-count">
                      {props.tasks.filter((t) => !t.done).length}
                    </span>
                  </button>
                  <button
                    type="button"
                    class={`task-tab${currentGroupId === "untagged" ? " on" : ""}`}
                    onClick={() => {
                      setSelectedGroupId("untagged");
                      setNewGroupId(null);
                    }}
                  >
                    Untagged <span class="task-tab-count">{untaggedCount}</span>
                  </button>
                  {props.taskGroups.map((g) => {
                    const count = props.tasks.filter(
                      (t) => t.groupId === g.id && !t.done,
                    ).length;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        class={`task-tab${currentGroupId === g.id ? " on" : ""}`}
                        onClick={() => {
                          setSelectedGroupId(g.id);
                          setNewGroupId(g.id);
                        }}
                      >
                        <span
                          class="task-tab-dot"
                          style={{ background: PALETTE[g.color] }}
                        />
                        <span>{g.name}</span>
                        <span class="task-tab-count">{count}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  class="task-tab-manage-btn"
                  title="Manage groups"
                  onClick={() => setManagingGroups(true)}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                  <span>Groups</span>
                </button>
              </div>

              {/* Task add input */}
              <form class="task-add-form" onSubmit={handleAdd}>
                <div class="task-add-input-wrap">
                  {selectedAddGroup && (
                    <span
                      class="task-add-group-dot"
                      style={{ background: PALETTE[selectedAddGroup.color] }}
                      title={`Adding to ${selectedAddGroup.name}`}
                    />
                  )}
                  <input
                    type="text"
                    class="sh-input task-add-input"
                    placeholder={
                      selectedAddGroup
                        ? `Add a task to ${selectedAddGroup.name}...`
                        : "Add an untagged task..."
                    }
                    value={newText}
                    onInput={(e) =>
                      setNewText((e.target as HTMLInputElement).value)
                    }
                  />
                  <button
                    type="submit"
                    class="task-add-btn"
                    title="Add task"
                    aria-label="Add task"
                    disabled={!newText.trim()}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round"
                      aria-hidden="true"
                    >
                      <line x1="12" y1="5" x2="12" y2="19" />
                      <line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                  </button>
                </div>
                <div class="task-add-meta">
                  <div class="task-date-wrap">
                    <input
                      type="date"
                      class="task-date-input"
                      aria-label="Task date (optional)"
                      title="Task date (optional)"
                      value={newDate}
                      onInput={(e) =>
                        setNewDate((e.target as HTMLInputElement).value)
                      }
                    />
                    {newDate && (
                      <button
                        type="button"
                        class="task-date-clear"
                        aria-label="Clear date"
                        title="Clear date"
                        onClick={() => setNewDate("")}
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <select
                    class="task-group-select task-add-group-select"
                    aria-label="Task group"
                    value={
                      newGroupId !== null && groupMap.has(newGroupId)
                        ? String(newGroupId)
                        : ""
                    }
                    onChange={(e) => {
                      const raw = (e.target as HTMLSelectElement).value;
                      setNewGroupId(raw ? parseInt(raw, 10) : null);
                    }}
                  >
                    <option value="">Untagged</option>
                    {props.taskGroups.map((tg) => (
                      <option key={tg.id} value={String(tg.id)}>
                        {tg.name}
                      </option>
                    ))}
                  </select>
                </div>
              </form>

              <div class="task-list">
                {activeTasks.length === 0 && completedTasks.length === 0 && (
                  <div class="sh-empty">
                    {currentGroupId === null
                      ? "No tasks yet"
                      : currentGroupId === "untagged"
                        ? "No untagged tasks"
                        : `No tasks in ${activeGroup?.name || "this group"}`}
                  </div>
                )}
                {activeTasks.map(renderTaskRow)}
              </div>

              {completedTasks.length > 0 && (
                <div class="task-completed-sec">
                  <button
                    type="button"
                    class="task-completed-toggle"
                    onClick={() => setShowCompleted(!showCompleted)}
                    aria-expanded={showCompleted}
                  >
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2.2"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      style={{
                        transform: showCompleted
                          ? "rotate(90deg)"
                          : "rotate(0deg)",
                        transition: "transform 0.15s ease",
                      }}
                      aria-hidden="true"
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                    <span>Completed ({completedTasks.length})</span>
                  </button>
                  {showCompleted && (
                    <div class="task-list task-list-completed">
                      {completedTasks.map(renderTaskRow)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
