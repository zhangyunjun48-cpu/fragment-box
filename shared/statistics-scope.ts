import type { WorkspaceData } from './types.js';

// A view of independent notification/activity states, never a persistence payload.
export function statisticsScope<T extends WorkspaceData>(data: T, includeArchived = true): T {
  if (includeArchived) return data;
  const activities = data.activities.filter((a) => a.stage !== 'archived');
  const ids = new Set(activities.map((a) => a.id));
  return {
    ...data,
    notices: data.notices.filter((n) => n.readingStatus !== 'archived'),
    activities,
    tasks: data.tasks.filter((t) => ids.has(t.activityId)),
    requirements: data.requirements.filter((r) => ids.has(r.activityId)),
    evidence: data.evidence.filter((e) => ids.has(e.activityId)),
  };
}
