import { useEffect, useMemo, useRef } from "preact/hooks";
import { currentWeekDays } from "../state/dates";
import type { WeekStart } from "../state/dates";
import type { Group } from "../state/hash";
import {
  PALETTE,
  onColor,
  getHeatColor,
  getHeatTextColor,
} from "../state/palette";
import { weekdayLong, weekdayShort } from "../ui/i18n";

export function SimplerView(props: {
  groups: Group[];
  today: { y: number; m: number; d: number; idx: number };
  weekStart: WeekStart;
  skipWeekends: boolean;
  highlightToday: boolean;
  weekendsRed: boolean;
  locked?: boolean;
  selectedDate?: { y: number; m: number; d: number };
  onSelectDate?: (y: number, m: number, d: number) => void;
  hasMark: (groupIndex: number, y: number, idx: number) => boolean;
  getDayValue: (groupIndex: number, y: number, idx: number) => number;
  getMaxDayValue: (groupIndex: number, y: number) => number;
  onToggle: (groupIndex: number, y: number, idx: number) => void;
  onIncrement: (
    groupIndex: number,
    y: number,
    idx: number,
    openToast?: boolean,
  ) => void;
  onResetMark: (groupIndex: number, y: number, idx: number) => void;
  onSetMark: (
    groupIndex: number,
    y: number,
    idx: number,
    val: boolean,
    pushHash?: boolean,
  ) => void;
  onCommitMarks: () => void;
  onEditGroups: () => void;
}) {
  const tableRef = useRef<HTMLDivElement>(null);
  const isPointerDragging = useRef(false);
  const dragGroupIndex = useRef<number | null>(null);
  const dragTargetValue = useRef<boolean>(true);
  const dragStartedCell = useRef<{
    groupIndex: number;
    y: number;
    idx: number;
  } | null>(null);
  const hasDragMoved = useRef(false);
  const longPressTimer = useRef<number | null>(null);
  const isLongPressed = useRef(false);
  const dragStartPos = useRef<{ x: number; y: number } | null>(null);
  const visitedFreqCells = useRef<Set<string>>(new Set());

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  useEffect(() => {
    const handleGlobalUp = () => {
      clearLongPress();
      if (isPointerDragging.current) {
        isPointerDragging.current = false;
        if (hasDragMoved.current) {
          props.onCommitMarks();
        }
      }
      dragGroupIndex.current = null;
      dragStartedCell.current = null;
      hasDragMoved.current = false;
      dragStartPos.current = null;
      visitedFreqCells.current.clear();
    };

    window.addEventListener("pointerup", handleGlobalUp);
    window.addEventListener("pointercancel", handleGlobalUp);
    return () => {
      window.removeEventListener("pointerup", handleGlobalUp);
      window.removeEventListener("pointercancel", handleGlobalUp);
    };
  }, [props.onCommitMarks]);

  const weekDays = useMemo(
    () =>
      currentWeekDays(props.today, props.weekStart, props.skipWeekends),
    [props.today.y, props.today.idx, props.weekStart, props.skipWeekends],
  );
  const head = useMemo(() => weekdayShort(), []);
  const long = useMemo(() => weekdayLong(), []);
  const cols = weekDays.length;

  const onKeyDown = (e: KeyboardEvent, flatIdx: number, totalCells: number) => {
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = flatIdx > 0 ? flatIdx - 1 : null;
    else if (e.key === "ArrowRight")
      next = flatIdx < totalCells - 1 ? flatIdx + 1 : null;
    else if (e.key === "ArrowUp")
      next = flatIdx - cols >= 0 ? flatIdx - cols : null;
    else if (e.key === "ArrowDown")
      next = flatIdx + cols < totalCells ? flatIdx + cols : null;
    if (next !== null) {
      e.preventDefault();
      const buttons =
        tableRef.current?.querySelectorAll<HTMLButtonElement>(".sv-cell");
      buttons?.[next]?.focus();
    }
  };

  const totalCells = props.groups.length * cols;
  const gridStyle = { "--sv-cols": String(cols) } as Record<string, string>;

  return (
    <section class="sv-wrap" aria-label="Weekly habits table">
      <div class="sv-table" ref={tableRef} style={gridStyle}>
        <div class="sv-row sv-head">
          <button
            type="button"
            class="sv-col-head"
            onClick={props.onEditGroups}
            title="Manage groups"
          >
            Groups
          </button>
          {weekDays.map((cell) => {
            const isWk = cell.wd === 0 || cell.wd === 6;
            const isToday =
              props.highlightToday &&
              cell.y === props.today.y &&
              cell.idx === props.today.idx;
            return (
              <span
                key={`wd-${cell.y}-${cell.idx}`}
                class={
                  "mg-wd" +
                  (props.weekendsRed && isWk ? " wk" : "") +
                  (isToday ? " sv-wd-today" : "")
                }
              >
                {head[cell.wd]}
              </span>
            );
          })}
        </div>

        {props.groups.length === 0 ? (
          <div class="sv-empty">
            <button
              type="button"
              class="sv-empty-btn"
              onClick={props.onEditGroups}
            >
              + Create a group
            </button>
          </div>
        ) : (
          props.groups.map((g, gi) => {
            const groupHex: string = PALETTE[g.color] ?? "var(--cell)";
            const isFreqGroup = g.variant === "frequency";
            const on = onColor(groupHex);

            return (
              <div key={g.id} class="sv-row">
                <button
                  type="button"
                  class="sv-group-btn"
                  onClick={props.onEditGroups}
                  title={`Edit ${g.name}`}
                >
                  <span class="dot" style={{ background: groupHex }} />
                  <span class="sv-group-name">{g.name}</span>
                </button>

                {weekDays.map((cell, ci) => {
                  const flatIdx = gi * cols + ci;
                  const val = isFreqGroup
                    ? props.getDayValue(gi, cell.y, cell.idx)
                    : props.hasMark(gi, cell.y, cell.idx)
                      ? 1
                      : 0;
                  const marked = val > 0;

                  let bg = groupHex;
                  let cellTextColor = on;
                  if (isFreqGroup && marked) {
                    const max = Math.max(
                      1,
                      props.getMaxDayValue(gi, cell.y),
                    );
                    let level = 1;
                    if (max > 1) {
                      const ratio = val / max;
                      if (ratio > 0.75) level = 4;
                      else if (ratio > 0.5) level = 3;
                      else if (ratio > 0.25) level = 2;
                      else level = 1;
                    } else {
                      level = 4;
                    }
                    bg = getHeatColor(groupHex, level);
                    cellTextColor = getHeatTextColor(groupHex, level);
                  }

                  const isWk = cell.wd === 0 || cell.wd === 6;
                  const isToday =
                    props.highlightToday &&
                    cell.y === props.today.y &&
                    cell.idx === props.today.idx;
                  const isSelected =
                    props.selectedDate &&
                    props.selectedDate.y === cell.y &&
                    props.selectedDate.m === cell.m &&
                    props.selectedDate.d === cell.d;

                  const cls =
                    "mg-d sv-cell" +
                    (props.weekendsRed && isWk ? " wk" : "") +
                    (marked ? " mk" : "") +
                    (isToday ? " t" : "") +
                    (isSelected ? " sel" : "");

                  const ariaLabel =
                    isFreqGroup && marked
                      ? `${g.name}, ${cell.d} ${long[cell.wd]}: ${val}`
                      : `${g.name}, ${cell.d} ${long[cell.wd]}`;

                  return (
                    <button
                      key={`${g.id}-${cell.y}-${cell.idx}`}
                      type="button"
                      class={cls}
                      style={
                        marked
                          ? {
                              background: bg,
                              color: cellTextColor,
                            }
                          : undefined
                      }
                      aria-pressed={marked}
                      aria-label={ariaLabel}
                      onContextMenu={(e) => {
                        e.preventDefault();
                      }}
                      onPointerDown={(e) => {
                        if (props.locked) return;
                        if (e.pointerType === "mouse" && e.button !== 0) return;
                        isLongPressed.current = false;
                        hasDragMoved.current = false;
                        dragStartPos.current = { x: e.clientX, y: e.clientY };

                        clearLongPress();
                        longPressTimer.current = window.setTimeout(() => {
                          isLongPressed.current = true;
                          props.onResetMark(gi, cell.y, cell.idx);
                        }, 500);

                        if (isFreqGroup) {
                          isPointerDragging.current = true;
                          dragGroupIndex.current = gi;
                          visitedFreqCells.current = new Set([
                            `${gi}-${cell.y}-${cell.idx}`,
                          ]);
                        } else if (e.pointerType === "mouse") {
                          const currentlyMarked = props.hasMark(
                            gi,
                            cell.y,
                            cell.idx,
                          );
                          isPointerDragging.current = true;
                          dragGroupIndex.current = gi;
                          dragTargetValue.current = !currentlyMarked;
                          dragStartedCell.current = {
                            groupIndex: gi,
                            y: cell.y,
                            idx: cell.idx,
                          };
                        }
                      }}
                      onPointerMove={(e) => {
                        if (dragStartPos.current) {
                          const dx = Math.abs(
                            e.clientX - dragStartPos.current.x,
                          );
                          const dy = Math.abs(
                            e.clientY - dragStartPos.current.y,
                          );
                          if (dx > 8 || dy > 8) {
                            clearLongPress();
                          }
                        }
                      }}
                      onPointerEnter={(e) => {
                        if (
                          props.locked ||
                          !isPointerDragging.current ||
                          dragGroupIndex.current !== gi
                        ) {
                          return;
                        }
                        clearLongPress();
                        hasDragMoved.current = true;

                        if (isFreqGroup) {
                          const key = `${gi}-${cell.y}-${cell.idx}`;
                          if (!visitedFreqCells.current.has(key)) {
                            visitedFreqCells.current.add(key);
                            props.onIncrement(gi, cell.y, cell.idx, false);
                          }
                        } else if (e.pointerType === "mouse") {
                          if (dragStartedCell.current) {
                            props.onSetMark(
                              dragStartedCell.current.groupIndex,
                              dragStartedCell.current.y,
                              dragStartedCell.current.idx,
                              dragTargetValue.current,
                              false,
                            );
                            dragStartedCell.current = null;
                          }
                          props.onSetMark(
                            gi,
                            cell.y,
                            cell.idx,
                            dragTargetValue.current,
                            false,
                          );
                        }
                      }}
                      onPointerUp={() => {
                        clearLongPress();
                      }}
                      onPointerCancel={() => {
                        clearLongPress();
                        isLongPressed.current = false;
                      }}
                      onClick={(e) => {
                        clearLongPress();
                        if (isLongPressed.current) {
                          isLongPressed.current = false;
                          e.preventDefault();
                          return;
                        }
                        if (hasDragMoved.current) {
                          e.preventDefault();
                          return;
                        }
                        props.onSelectDate?.(cell.y, cell.m, cell.d);
                        if (!props.locked) {
                          if (isFreqGroup) {
                            props.onIncrement(gi, cell.y, cell.idx, true);
                          } else {
                            props.onToggle(gi, cell.y, cell.idx);
                          }
                        }
                      }}
                      onKeyDown={(e) => onKeyDown(e, flatIdx, totalCells)}
                    >
                      {cell.d}
                      {isFreqGroup && marked && (
                        <span class="mg-badge">{val}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
