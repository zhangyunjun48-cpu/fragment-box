import JSZip from 'jszip';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { z } from 'zod';
import type { WorkspaceData, Evidence, AudienceProfile } from '../shared/types.js';
import { Store, importOrder } from './db.js';
import { AppError, schemas, entities, audienceProfileSchema } from './schema.js';
import { audienceProfileKey, getAudienceProfile } from './audience.js';
const MAX = 150 * 1024 * 1024;
const base = z.object({
  id: z.string().uuid(),
  version: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export async function makeBackup(store: Store): Promise<Buffer> {
  const zip = new JSZip(),
    data = store.dump();
  const hashes: Record<string, string> = {};
  let totalSize = 0;
  for (const evidence of data.evidence.filter((e) => e.storageName)) {
    const path = join(store.directory, 'files', evidence.storageName);
    totalSize += statSync(path).size;
    if (totalSize > MAX)
      throw new AppError(400, '附件合计超过 150 MB，请将较大视频改为外部链接后备份');
    const bytes = readFileSync(path);
    hashes[evidence.storageName] = createHash('sha256').update(bytes).digest('hex');
    zip.file('files/' + evidence.storageName, bytes);
  }
  const manifest = JSON.stringify(
    {
      format: 'fragment-box',
      version: 1,
      exportedAt: new Date().toISOString(),
      data,
      hashes,
      preferences: { audienceProfile: getAudienceProfile(store) },
    },
    null,
    2,
  );
  if (totalSize + Buffer.byteLength(manifest) > MAX)
    throw new AppError(400, '备份解压后超过 150 MB，请减少大附件后重试');
  zip.file('manifest.json', manifest);
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  if (buffer.length > MAX) throw new AppError(400, '备份超过 150 MB，请减少大附件后重试');
  return buffer;
}
export async function inspectBackup(
  buffer: Buffer,
): Promise<{
  data: WorkspaceData;
  files: Map<string, Buffer>;
  counts: Record<string, number>;
  audienceProfile?: AudienceProfile;
}> {
  if (buffer.length > MAX) throw new AppError(400, '备份文件超过 150 MB');
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new AppError(400, '备份损坏或不是有效 ZIP 文件');
  }
  const entries = Object.values(zip.files);
  let declared = 0;
  for (const entry of entries) {
    declared += (entry as any)._data?.uncompressedSize || 0;
    if (
      entry.name.includes('..') ||
      entry.unsafeOriginalName?.includes('..') ||
      entry.name.startsWith('/') ||
      declared > MAX
    )
      throw new AppError(400, '备份路径或解压后大小无效');
  }
  // Check declared sizes before JSZip performs CRC decompression.
  try {
    zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  } catch {
    throw new AppError(400, '备份损坏，文件校验失败');
  }
  const manifest = zip.file('manifest.json');
  if (!manifest) throw new AppError(400, '缺少备份清单');
  let body: any;
  try {
    body = JSON.parse(await manifest.async('string'));
  } catch {
    throw new AppError(400, '备份清单无法读取');
  }
  if (body.format !== 'fragment-box' || body.version !== 1 || !body.data || !body.hashes)
    throw new AppError(400, '不支持此备份格式或版本');
  const audienceProfile =
    body.preferences?.audienceProfile === undefined
      ? undefined
      : audienceProfileSchema.parse(body.preferences.audienceProfile);
  const data = {} as WorkspaceData;
  for (const entity of entities) {
    if (!Array.isArray(body.data[entity]) || body.data[entity].length > 100000)
      throw new AppError(400, '备份记录结构无效');
    (data as any)[entity] = body.data[entity].map((record: any) => ({
      ...schemas[entity].parse(record),
      ...base.parse(record),
    }));
    if (new Set(data[entity].map((x) => x.id)).size !== data[entity].length)
      throw new AppError(400, '备份含重复记录');
  }
  const has = (entity: keyof WorkspaceData, id: string | null) =>
    id === null || data[entity].some((x) => x.id === id);
  if (
    data.notices.some((x) => !has('sources', x.sourceId)) ||
    data.extractions.some((x) => !has('notices', x.noticeId)) ||
    data.activities.some((x) => !has('notices', x.noticeId)) ||
    data.tasks.some(
      (x) => !has('activities', x.activityId) || !has('extractions', x.extractionId),
    ) ||
    data.requirements.some(
      (x) => !has('activities', x.activityId) || !has('extractions', x.extractionId),
    ) ||
    data.evidence.some(
      (x) => !has('activities', x.activityId) || !has('requirements', x.requirementId),
    )
  )
    throw new AppError(400, '备份含断开的记录关联');
  if (data.activities.some((a) => data.notices.find((n) => n.id === a.noticeId)?.deletedAt))
    throw new AppError(400, '回收站通知不能关联活动');
  for (const e of data.evidence)
    if (
      e.requirementId &&
      data.requirements.find((r) => r.id === e.requirementId)?.activityId !== e.activityId
    )
      throw new AppError(400, '材料与证据的活动关联不一致');
  const files = new Map<string, Buffer>();
  let size = 0;
  for (const evidence of data.evidence.filter((e) => e.storageName)) {
    const entry = zip.file('files/' + evidence.storageName);
    if (!entry) throw new AppError(400, `备份缺少附件：${evidence.title}`);
    const bytes = await entry.async('nodebuffer');
    size += bytes.length;
    if (
      size > MAX ||
      createHash('sha256').update(bytes).digest('hex') !== body.hashes[evidence.storageName] ||
      bytes.length !== evidence.size
    )
      throw new AppError(400, '附件大小或校验值不匹配');
    files.set(evidence.storageName, bytes);
  }
  // Validate unique constraints and all foreign keys in an independent in-memory SQLite database.
  const unique = (values: (string | null)[]) =>
    values.filter(Boolean).length === new Set(values.filter(Boolean)).size;
  if (
    !unique(data.activities.map((a) => a.noticeId)) ||
    !unique(data.tasks.map((t) => t.extractionId)) ||
    !unique(data.requirements.map((r) => r.extractionId))
  )
    throw new AppError(400, '备份中存在重复的活动或候选关联');
  for (const e of data.extractions) {
    const notice = data.notices.find((n) => n.id === e.noticeId)!;
    const content =
      e.noticeRevision === notice.contentRevision
        ? notice.content
        : notice.snapshots.find((s) => s.revision === e.noticeRevision)?.content;
    if (e.evidence && content?.slice(e.start, e.end) !== e.evidence && e.origin !== 'manual')
      throw new AppError(400, '提取依据与通知正文不一致');
  }
  return {
    audienceProfile,
    data,
    files,
    counts: Object.fromEntries(entities.map((entity) => [entity, data[entity].length])),
  };
}
export async function restoreBackup(
  store: Store,
  buffer: Buffer,
): Promise<{ snapshot: string; counts: Record<string, number> }> {
  const checked = await inspectBackup(buffer);
  const snapshot = `before-restore-${Date.now()}-${randomUUID().slice(0, 8)}.zip`;
  writeFileSync(join(store.directory, 'snapshots', snapshot), await makeBackup(store));
  const created: string[] = [];
  try {
    const names = new Map<string, string>();
    for (const [old, bytes] of checked.files) {
      const name = randomUUID() + extname(old);
      writeFileSync(join(store.directory, 'files', name), bytes, { flag: 'wx' });
      names.set(old, name);
      created.push(name);
    }
    checked.data.evidence = checked.data.evidence.map((e: Evidence) => ({
      ...e,
      storageName: names.get(e.storageName) || e.storageName,
    }));
    const preferences: Record<string, string> =
      checked.audienceProfile === undefined
        ? {}
        : {
            [audienceProfileKey]: JSON.stringify({
              ...checked.audienceProfile,
              version: getAudienceProfile(store).version + 1,
            }),
          };
    store.replace(checked.data, preferences);
  } catch (e) {
    for (const name of created)
      try {
        unlinkSync(join(store.directory, 'files', name));
      } catch {}
    throw e;
  }
  return { snapshot, counts: checked.counts };
}
