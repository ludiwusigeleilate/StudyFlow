export function taskRemainingMinutes(task) {
  const explicit = task?.remainingMinutes;
  if (Number.isInteger(explicit) && explicit >= 0) return explicit;
  return Math.max(0, Number(task?.minutes || 0) - Number(task?.actual || 0));
}

export function taskProgressMinutes(task, sessionMinutes) {
  if (!Number.isInteger(sessionMinutes) || sessionMinutes < 0) throw new RangeError('sessionMinutes');
  return Math.min(taskRemainingMinutes(task), sessionMinutes);
}

export function applyTaskFocusMinutes(task, sessionMinutes) {
  if (!Number.isInteger(sessionMinutes) || sessionMinutes < 0) throw new RangeError('sessionMinutes');
  const before = taskRemainingMinutes(task);
  const remainingMinutes = Math.max(0, before - sessionMinutes);
  const open = !task?.done && !['done', 'paused', 'skipped'].includes(task?.status);
  const exhausted = open && before > 0 && remainingMinutes === 0;
  return {
    ...task,
    actual: Number(task?.actual || 0) + sessionMinutes,
    remainingMinutes,
    ...(exhausted ? { done: true, status: 'done', autoCompletedByFocus: true } : {}),
  };
}

export function removeTaskFocusMinutes(task, session) {
  const sessionMinutes = Number.isInteger(session?.minutes) && session.minutes >= 0 ? session.minutes : 0;
  const actual = Math.max(0, Number(task?.actual || 0) - sessionMinutes);
  const currentRemaining = taskRemainingMinutes(task);
  const credited = Number.isInteger(session?.taskProgressMinutes) && session.taskProgressMinutes >= 0
    ? session.taskProgressMinutes
    : sessionMinutes;
  const remainingMinutes = Math.min(
    Math.max(0, currentRemaining + credited),
    Math.max(0, Number(task?.minutes || 0) - actual),
  );
  const reopened = task?.autoCompletedByFocus === true && remainingMinutes > 0;
  const next = { ...task, actual, remainingMinutes };
  if (reopened) {
    next.done = false;
    next.status = 'pending';
    delete next.autoCompletedByFocus;
  }
  return next;
}
