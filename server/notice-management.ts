import type { Activity, Notice } from '../shared/types.js';
import { z } from 'zod';
import { Store } from './db.js';
import { AppError } from './schema.js';

export function activeNotice(store: Store, id: string): Notice {
  const notice = store.get<Notice>('notices', id);
  if (notice.deletedAt) throw new AppError(409, '通知已在回收站，请先恢复再处理');
  return notice;
}
export function moveNotices(store: Store, input: unknown, restore = false): Notice[] {
  const { items } = z
    .object({
      items: z
        .array(z.object({ id: z.string().min(1), version: z.number().int().min(1) }))
        .min(1)
        .max(100),
    })
    .parse(input);
  if (new Set(items.map((i) => i.id)).size !== items.length)
    throw new AppError(400, '请勿重复选择同一通知');
  return store.transaction(() => {
    const linked = new Set(store.all<Activity>('activities').map((a) => a.noticeId));
    const notices = items.map((item) => {
      const notice = store.get<Notice>('notices', item.id);
      if (notice.version !== item.version)
        throw new AppError(409, `“${notice.title}”已变化，请刷新后重试`);
      if (!restore && linked.has(notice.id))
        throw new AppError(
          409,
          `“${notice.title}”已建立活动，不能删除；可归档通知或前往活动工作台`,
          { blockedIds: [notice.id] },
        );
      if (Boolean(notice.deletedAt) !== restore)
        throw new AppError(
          409,
          restore ? '所选通知已不在回收站，请刷新' : '所选通知已在回收站，请刷新',
        );
      return notice;
    });
    const timestamp = new Date().toISOString();
    return notices.map((notice) =>
      store.update<Notice>(
        'notices',
        notice.id,
        { deletedAt: restore ? null : timestamp },
        notice.version,
      ),
    );
  });
}
