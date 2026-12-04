import { addDays, overdue, today } from './dates.js';
import type { WorkspaceData } from './types.js';
export function statistics(data: WorkspaceData, now = new Date()) {
  const notices = data.notices.filter((n) => !n.deletedAt);
  const day = today(now),
    weekday = new Date(day + 'T12:00:00+08:00').getUTCDay(),
    monday = addDays(day, -((weekday + 6) % 7));
  const open = data.tasks.filter((t) => t.status === 'todo');
  const required = data.requirements.filter((r) => r.applicable && r.kind !== 'optional');
  return {
    total: notices.length,
    pending: notices.filter((n) => n.readingStatus === 'pending').length,
    processedThisWeek: notices.filter(
      (n) =>
        n.processedAt &&
        today(new Date(n.processedAt)) >= monday &&
        today(new Date(n.processedAt)) <= day,
    ).length,
    open: open.length,
    today: open.filter((t) => t.dueDate === day).length,
    overdue: open.filter((t) => overdue(t, now)).length,
    upcoming: open.filter((t) => t.dueDate && t.dueDate >= day && t.dueDate <= addDays(day, 7))
      .length,
    missing: required.filter((r) => !r.ready).length,
    ready: required.filter((r) => r.ready).length,
    required: required.length,
    categories: Object.fromEntries(
      [...new Set(notices.map((n) => n.category))].map((c) => [
        c,
        notices.filter((n) => n.category === c).length,
      ]),
    ),
    stages: Object.fromEntries(
      ['planned', 'active', 'submitted', 'completed', 'archived'].map((s) => [
        s,
        data.activities.filter((a) => a.stage === s).length,
      ]),
    ),
    week: Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return {
        date,
        count: notices.filter((n) => n.processedAt && today(new Date(n.processedAt)) === date)
          .length,
      };
    }),
  };
}
