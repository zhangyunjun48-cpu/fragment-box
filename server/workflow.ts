import type { Activity, Extraction, Notice, Requirement, Task } from '../shared/types.js';
import { kindLabels } from '../shared/types.js';
import { today } from '../shared/dates.js';
import { Store } from './db.js';
import { extract, classify } from './extraction.js';
import { AppError } from './schema.js';
import { normalizeUrl } from './capture.js';
import { localSummary } from '../shared/summary.js';
import { assessAudience } from '../shared/audience.js';
import { getAudienceProfile } from './audience.js';
import { activeNotice } from './notice-management.js';
export function saveNotice(
  store: Store,
  input: any,
  mode: 'reject' | 'update' = 'reject',
  expectedVersion?: number,
): Notice {
  const url = input.url ? normalizeUrl(input.url) : '';
  const existing = url ? store.all<Notice>('notices').find((n) => n.url === url) : undefined;
  if (existing?.deletedAt)
    throw new AppError(409, '这条链接已在回收站，请先恢复后再收集或更新', { existing });
  if (existing && mode !== 'update')
    throw new AppError(409, '这条链接已收集。可打开已有通知，或明确选择更新。', { existing });
  if (existing && expectedVersion === undefined)
    throw new AppError(400, '更新已有通知需要记录版本');
  return store.transaction(() => {
    const notice = existing
      ? store.update<Notice>(
          'notices',
          existing.id,
          {
            title: input.title || existing.title,
            content: input.content,
            publishedAt: input.publishedAt || existing.publishedAt,
            ...(input.content !== existing.content
              ? {
                  contentRevision: existing.contentRevision + 1,
                  summary: localSummary(input.content),
                  summaryOrigin: 'local',
                  snapshots: [
                    ...existing.snapshots,
                    {
                      revision: existing.contentRevision,
                      content: existing.content,
                      capturedAt: existing.updatedAt,
                    },
                  ],
                }
              : {}),
          },
          expectedVersion!,
        )
      : store.create<Notice>('notices', {
          ...input,
          deletedAt: null,
          audienceOverride: null,
          url,
          capturedAt: new Date().toISOString(),
          title:
            input.title ||
            input.content
              ?.split('\n')
              .find((x: string) => x.trim())
              ?.slice(0, 80) ||
            '未命名通知',
          category: input.category || classify(input.title || '', input.content),
          summary: localSummary(input.content),
          summaryOrigin: 'local',
        });
    refreshCandidates(store, notice);
    return notice;
  });
}
export function refreshCandidates(store: Store, notice: Notice): void {
  activeNotice(store, notice.id);
  const current = store.all<Extraction>('extractions').filter((c) => c.noticeId === notice.id);
  const linked = new Set(
    [...store.all<Task>('tasks'), ...store.all<Requirement>('requirements')]
      .map((row) => row.extractionId)
      .filter(Boolean),
  );
  // Replace only unreviewed rule results for this revision. Preserve confirmed,
  // manual, edited, excluded, and old-revision candidates and their task links.
  const disposable = current.filter(
    (c) =>
      c.origin === 'rule' &&
      c.status === 'pending' &&
      c.version === 1 &&
      c.noticeRevision === notice.contentRevision &&
      !linked.has(c.id),
  );
  for (const c of disposable) store.remove('extractions', c.id, c.version);
  const retained = current.filter((c) => !disposable.includes(c));
  for (const candidate of extract(
    notice.content,
    notice.publishedAt || today(new Date(notice.capturedAt)),
  )) {
    if (
      retained.some(
        (c) =>
          c.kind === candidate.kind &&
          c.value === candidate.value &&
          c.noticeRevision === notice.contentRevision,
      )
    )
      continue;
    store.create('extractions', {
      ...candidate,
      noticeId: notice.id,
      noticeRevision: notice.contentRevision,
    });
  }
}
export function confirmNotice(
  store: Store,
  noticeId: string,
  version: number,
  ids: string[],
  participation: 'solo' | 'team' = 'solo',
  candidateVersions?: Record<string, number>,
  profileVersion?: number,
): Activity {
  return store.transaction(() => {
    const notice = activeNotice(store, noticeId);
    if (notice.version !== version) throw new AppError(409, '通知已变化，请刷新后重新核对');
    const candidates = store
      .all<Extraction>('extractions')
      .filter((c) => c.noticeId === noticeId && ids.includes(c.id) && c.status !== 'excluded');
    if (candidates.length !== new Set(ids).size)
      throw new AppError(400, '所选候选结果无效，请刷新后重试');
    if (candidateVersions && candidates.some((c) => candidateVersions[c.id] !== c.version))
      throw new AppError(409, '候选结果已在其他页面修改，请刷新并重新核对');
    let activity = store.all<Activity>('activities').find((a) => a.noticeId === noticeId);
    if (!activity) {
      const profile = getAudienceProfile(store);
      if (profileVersion !== undefined && profileVersion !== profile.version)
        throw new AppError(409, '身份配置已变化，请刷新后重新核对参与对象');
      const assessment = assessAudience(notice, profile);
      if (assessment.status === 'unmatched')
        throw new AppError(
          422,
          '此通知不符合当前参与身份。请核对对象，确需参与时先人工指定“仍需参与”',
          assessment,
        );
    }
    if (!activity)
      activity = store.create<Activity>('activities', {
        noticeId,
        title: notice.title,
        participation,
      });
    const tasks = store.all<Task>('tasks'),
      requirements = store.all<Requirement>('requirements');
    for (const candidate of candidates) {
      if (candidate.date && !tasks.some((t) => t.extractionId === candidate.id))
        store.create('tasks', {
          activityId: activity.id,
          extractionId: candidate.id,
          title: `${candidate.actionLabel || (candidate.kind === 'submission' ? '提交材料' : kindLabels[candidate.kind])}：${notice.title}`,
          dueDate: candidate.date,
          dueTime: candidate.time,
          origin: 'required',
        });
      if (
        candidate.kind === 'material' &&
        !requirements.some((r) => r.extractionId === candidate.id)
      )
        store.create('requirements', {
          activityId: activity.id,
          extractionId: candidate.id,
          name: candidate.value,
          kind: /团队/.test(candidate.condition)
            ? 'conditional'
            : /可选/.test(candidate.condition)
              ? 'optional'
              : 'required',
          condition: candidate.condition,
          applicable: !candidate.condition.includes('团队') || participation === 'team',
        });
      if (candidate.status !== 'confirmed')
        store.update('extractions', candidate.id, { status: 'confirmed' }, candidate.version);
    }
    // Reading completion is explicit and does not change activity, task or material state.
    store.update(
      'notices',
      noticeId,
      { readingStatus: 'processed', processedAt: new Date().toISOString() },
      notice.version,
    );
    return activity;
  });
}
