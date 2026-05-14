// schedulerUtils.js — Core scheduling logic, fully decoupled from UI

/**
 * Expands recurring events defined with an rrule-like config into concrete instances
 * within a given date range.
 *
 * @param {Array} events - Raw event list (may include { recurrence: { freq, interval, count } })
 * @param {Date} rangeStart
 * @param {Date} rangeEnd
 * @returns {Array} Flat list of concrete event instances with { start, end, id, title, bufferMinutes, ... }
 */
export function expandRecurringEvents(events, rangeStart, rangeEnd) {
  const expanded = [];

  for (const evt of events) {
    if (!evt.recurrence) {
      // Non-recurring: include only if overlaps range
      const s = new Date(evt.start);
      const e = new Date(evt.end);
      if (s < rangeEnd && e > rangeStart) {
        expanded.push({ ...evt, start: s, end: e });
      }
      continue;
    }

    // Simple recurrence expansion (daily / weekly / custom interval in days)
    const { freq = "daily", interval = 1, count = 52 } = evt.recurrence;
    const intervalDays =
      freq === "weekly" ? interval * 7 : freq === "daily" ? interval : interval;

    let cursor = new Date(evt.start);
    const baseEnd = new Date(evt.end);
    const durationMs = baseEnd - cursor;
    let iterations = 0;

    while (cursor < rangeEnd && iterations < count) {
      const instanceStart = new Date(cursor);
      const instanceEnd = new Date(cursor.getTime() + durationMs);
      if (instanceEnd > rangeStart) {
        expanded.push({
          ...evt,
          id: `${evt.id}_r${iterations}`,
          start: instanceStart,
          end: instanceEnd,
          recurrenceInstance: true,
        });
      }
      cursor = new Date(cursor.getTime() + intervalDays * 24 * 60 * 60 * 1000);
      iterations++;
    }
  }

  return expanded;
}

/**
 * Builds a sorted list of "busy" intervals from concrete events,
 * extending each event's end by its bufferMinutes.
 *
 * @param {Array} concreteEvents
 * @returns {Array} [{ start: Date, end: Date }] sorted ascending
 */
export function buildBusyIntervals(concreteEvents) {
  return concreteEvents
    .map((evt) => ({
      start: new Date(evt.start),
      end: new Date(
        new Date(evt.end).getTime() + (evt.bufferMinutes || 0) * 60 * 1000
      ),
    }))
    .sort((a, b) => a.start - b.start);
}

/**
 * Merges overlapping / adjacent busy intervals into a minimal set.
 */
export function mergeBusyIntervals(busyList) {
  if (!busyList.length) return [];
  const merged = [{ ...busyList[0] }];
  for (let i = 1; i < busyList.length; i++) {
    const last = merged[merged.length - 1];
    const curr = busyList[i];
    if (curr.start <= last.end) {
      last.end = curr.end > last.end ? curr.end : last.end;
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Finds free gaps between busy intervals within a daily working window.
 *
 * @param {Date} dayStart - Start of the working window (e.g. 09:00)
 * @param {Date} dayEnd   - End of the working window   (e.g. 18:00)
 * @param {Array} mergedBusy - Merged busy intervals
 * @returns {Array} [{ start: Date, end: Date, durationMinutes: number }]
 */
export function findFreeGaps(dayStart, dayEnd, mergedBusy) {
  const gaps = [];
  let cursor = new Date(dayStart);

  for (const busy of mergedBusy) {
    if (busy.start >= dayEnd) break;
    if (busy.end <= cursor) continue;

    const gapEnd = busy.start < dayEnd ? busy.start : dayEnd;
    if (gapEnd > cursor) {
      const durationMinutes = (gapEnd - cursor) / 60000;
      gaps.push({ start: new Date(cursor), end: new Date(gapEnd), durationMinutes });
    }
    if (busy.end > cursor) cursor = new Date(busy.end);
  }

  // Trailing gap after last busy block
  if (cursor < dayEnd) {
    const durationMinutes = (dayEnd - cursor) / 60000;
    gaps.push({ start: new Date(cursor), end: new Date(dayEnd), durationMinutes });
  }

  return gaps;
}

/**
 * Main auto-scheduling function.
 *
 * @param {Object} project
 *   @param {string}  project.id
 *   @param {string}  project.title
 *   @param {string}  project.color
 *   @param {number}  project.totalHours        - Total hours to allocate
 *   @param {number}  project.minSessionMinutes - Minimum session length in minutes
 *   @param {number}  project.maxSessionMinutes - Maximum session length in minutes
 *   @param {number}  [project.workdayStartHour=9]
 *   @param {number}  [project.workdayEndHour=18]
 *
 * @param {Array}  existingEvents  - All existing calendar events (raw, may include recurrence)
 * @param {Date}   scheduleFrom    - Start scanning from this date
 * @param {Date}   scheduleTo      - Stop scanning at this date
 * @param {Array}  existingProjectBlocks - Previously allocated blocks for THIS project (to avoid double-count)
 *
 * @returns {Array} New event objects to add to the calendar
 */
export function autoScheduleProject(
  project,
  existingEvents,
  scheduleFrom,
  scheduleTo,
  existingProjectBlocks = []
) {
  const {
    id: projectId,
    title,
    color,
    totalHours,
    minSessionMinutes,
    maxSessionMinutes,
    workdayStartHour = 9,
    workdayEndHour = 18,
  } = project;

  let remainingMinutes = totalHours * 60;
  const newBlocks = [];

  // Expand all existing events (excluding previously scheduled blocks for this project)
  const baseEvents = existingEvents.filter(
    (e) => !e.projectId || e.projectId !== projectId
  );
  const concreteEvents = expandRecurringEvents(baseEvents, scheduleFrom, scheduleTo);
  const busyIntervals = buildBusyIntervals(concreteEvents);
  const mergedBusy = mergeBusyIntervals(busyIntervals);

  // Iterate day by day
  let day = new Date(scheduleFrom);
  day.setHours(0, 0, 0, 0);

  while (day < scheduleTo && remainingMinutes > 0) {
    const dayStart = new Date(day);
    dayStart.setHours(workdayStartHour, 0, 0, 0);
    const dayEnd = new Date(day);
    dayEnd.setHours(workdayEndHour, 0, 0, 0);

    // Filter busy intervals relevant to this day
    const dayBusy = mergedBusy.filter(
      (b) => b.end > dayStart && b.start < dayEnd
    );

    const gaps = findFreeGaps(dayStart, dayEnd, dayBusy);

    for (const gap of gaps) {
      if (remainingMinutes <= 0) break;
      if (gap.durationMinutes < minSessionMinutes) continue;

      // Clamp session to maxSessionMinutes and remaining budget
      const sessionMinutes = Math.min(
        gap.durationMinutes,
        maxSessionMinutes,
        remainingMinutes
      );

      if (sessionMinutes < minSessionMinutes) continue;

      const sessionStart = new Date(gap.start);
      const sessionEnd = new Date(gap.start.getTime() + sessionMinutes * 60000);

      newBlocks.push({
        id: `proj_${projectId}_${Date.now()}_${newBlocks.length}`,
        title: `📌 ${title}`,
        start: sessionStart,
        end: sessionEnd,
        projectId,
        color,
        bufferMinutes: 0,
        isProjectBlock: true,
        editable: true,
      });

      remainingMinutes -= sessionMinutes;
    }

    // Advance to next day
    day.setDate(day.getDate() + 1);
  }

  return newBlocks;
}

/**
 * Given updated totalHours for an existing project, removes all future blocks
 * and re-runs scheduling for the delta or the full new amount.
 *
 * @param {Object} project         - Updated project definition
 * @param {Array}  allEvents       - Full event list (includes existing project blocks)
 * @param {Date}   now             - Current datetime (past blocks before this are kept)
 * @param {Date}   scheduleTo      - Horizon
 * @returns {{ toRemove: string[], toAdd: Array }}
 */
export function recalculateProject(project, allEvents, now, scheduleTo) {
  // Keep blocks that have already started (in the past)
  const pastBlocks = allEvents.filter(
    (e) =>
      e.projectId === project.id &&
      e.isProjectBlock &&
      new Date(e.start) < now
  );

  const pastMinutes = pastBlocks.reduce(
    (acc, b) => acc + (new Date(b.end) - new Date(b.start)) / 60000,
    0
  );

  const futureBlockIds = allEvents
    .filter(
      (e) =>
        e.projectId === project.id &&
        e.isProjectBlock &&
        new Date(e.start) >= now
    )
    .map((e) => e.id);

  const baseEvents = allEvents.filter(
    (e) => !e.isProjectBlock || e.projectId !== project.id
  );

  const updatedProject = {
    ...project,
    totalHours: Math.max(0, project.totalHours - pastMinutes / 60),
  };

  const newBlocks = autoScheduleProject(
    updatedProject,
    baseEvents,
    now,
    scheduleTo
  );

  return { toRemove: futureBlockIds, toAdd: newBlocks };
}
