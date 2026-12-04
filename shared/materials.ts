import type { Activity, Requirement, WorkspaceData } from './types.js';

export function materialProgress(requirements: Requirement[]) {
  const required = requirements.filter((r) => r.applicable && r.kind !== 'optional');
  return { required, ready: required.filter((r) => r.ready).length, total: required.length };
}

export function materialActivities(
  data: Pick<WorkspaceData, 'activities' | 'requirements'>,
): Activity[] {
  const priority = { active: 0, planned: 1, submitted: 2, completed: 3, archived: 4 };
  return data.activities
    .filter(
      (a) =>
        a.stage !== 'archived' &&
        materialProgress(data.requirements.filter((r) => r.activityId === a.id)).total > 0,
    )
    .sort(
      (a, b) =>
        priority[a.stage] - priority[b.stage] ||
        b.updatedAt.localeCompare(a.updatedAt) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id),
    );
}
