import type { AudienceProfile, WorkspaceData } from '../shared/types.js';
import { emptyAudienceProfile } from '../shared/audience.js';
import { audienceProfileSchema, AppError } from './schema.js';
import { Store } from './db.js';
import { missingIdentity } from '../shared/identity.js';

export const audienceProfileKey = 'audienceProfile';
export function getAudienceProfile(store: Store): AudienceProfile {
  const saved = store.setting(audienceProfileKey);
  return saved
    ? audienceProfileSchema.parse(JSON.parse(saved))
    : { ...emptyAudienceProfile, tags: [] };
}
export function saveAudienceProfile(store: Store, input: unknown): AudienceProfile {
  const values = audienceProfileSchema.parse(input);
  const missing = missingIdentity(values);
  if (missing.length) throw new AppError(400, `请填写${missing.join('、')}后保存参与身份`);
  return store.transaction(() => {
    const current = getAudienceProfile(store);
    if (current.version !== values.version)
      throw new AppError(409, '身份配置已在其他页面修改，请刷新后重试');
    const next = { ...values, version: current.version + 1 };
    store.setSetting(audienceProfileKey, JSON.stringify(next));
    return next;
  });
}
export function activeWorkspace(data: WorkspaceData): WorkspaceData {
  const notices = data.notices.filter((n) => !n.deletedAt),
    ids = new Set(notices.map((n) => n.id));
  return { ...data, notices, extractions: data.extractions.filter((c) => ids.has(c.noticeId)) };
}
