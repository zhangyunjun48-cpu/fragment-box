import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { once } from 'node:events';
import JSZip from 'jszip';
import { createApp } from '../server/app.js';
import { Store } from '../server/db.js';
import { makeBackup, restoreBackup, inspectBackup } from '../server/backup.js';
import { emptyAudienceProfile } from '../shared/audience.js';
import { getAudienceProfile, saveAudienceProfile } from '../server/audience.js';
import { moveNotices } from '../server/notice-management.js';
import type { AppData } from '../shared/types.js';

async function fixture(t: test.TestContext, options: Parameters<typeof createApp>[1] = {}) {
  const root = mkdtempSync(join(tmpdir(), 'fragment-notice-management-'));
  const runtime = createApp(root, { serveWeb: false, ...options }),
    server = runtime.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as any).port}/api`;
  const stores: Store[] = [];
  t.after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    for (const store of stores) store.close();
    runtime.close();
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.includes('fragment-notice-management-'));
    rmSync(root, { recursive: true, force: true });
  });
  const hit = (method: string, path: string, body?: any, space = 'demo') =>
    fetch(url + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-fragment-workspace': space },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const state = async (space = 'demo'): Promise<AppData> =>
    (await hit('GET', '/state', undefined, space)).json();
  const capture = async (title: string, content = '这是一则没有确定行动的通知。', extra = {}) => {
    const response = await hit('POST', '/capture', { title, content, ...extra });
    assert.equal(response.status, 201);
    return response.json();
  };
  const openStore = (name: string) => {
    const store = new Store(join(root, name));
    stores.push(store);
    return store;
  };
  return { hit, state, capture, db: runtime.stores.demo, openStore, root };
}
test('对象确认服务端门禁、人工覆盖、配置冲突与空间隔离', async (t) => {
  const { hit, state, capture, db } = await fixture(t);
  const p = {
    ...emptyAudienceProfile,
    role: 'student',
    education: 'undergraduate',
    college: '软件学院',
    entryYear: 2024,
  };
  let response = await hit('PUT', '/audience-profile', p);
  assert.equal(response.status, 200);
  assert.equal((await state('real')).audienceProfile.version, 0);
  assert.equal((await hit('PUT', '/audience-profile', p)).status, 409);
  const n = await capture('研究生项目', '面向硕士研究生。\n报名截止：2026年12月20日。');
  let d = await state();
  assert.equal(d.audienceAssessments[n.id].status, 'unmatched');
  const body = { version: n.version, ids: [], candidateVersions: {}, profileVersion: 1 };
  assert.equal((await hit('POST', `/notices/${n.id}/confirm`, body)).status, 422);
  assert.equal(db.all('activities').length, 0);
  assert.equal(db.get('notices', n.id).readingStatus, 'pending');
  await hit('PUT', '/audience-profile', { ...p, version: 1 });
  assert.equal((await hit('POST', `/notices/${n.id}/confirm`, body)).status, 409);
  assert.equal(
    (
      await hit('PATCH', `/notices/${n.id}`, {
        version: n.version,
        audienceOverride: { decision: 'include', contentRevision: 2 },
      })
    ).status,
    409,
  );
  response = await hit('PATCH', `/notices/${n.id}`, {
    version: n.version,
    audienceOverride: { decision: 'include', contentRevision: 1 },
  });
  assert.equal(response.status, 200);
  const updated = await response.json();
  response = await hit('POST', `/notices/${n.id}/confirm`, {
    ...body,
    version: updated.version,
    profileVersion: 2,
  });
  assert.equal(response.status, 200);
  d = await state();
  const linked = d.notices.find((x) => x.id === n.id)!;
  assert.equal(
    (await hit('POST', '/notices/trash', { items: [{ id: n.id, version: linked.version }] }))
      .status,
    409,
  );
  const activities = JSON.stringify(db.all('activities'));
  await hit('PUT', '/audience-profile', { ...p, version: 2, role: 'staff' });
  assert.equal(JSON.stringify(db.all('activities')), activities);
});
test('回收站隐藏搜索/统计/候选，禁止编辑与确认，恢复保留原始状态并防止链接重抓', async (t) => {
  const { hit, state, capture, db } = await fixture(t);
  // Store directly to avoid a network fetch for this public source URL.
  const n = await capture('独立清理关键词', '面向本科生。报名截止：2026年12月20日。');
  const withUrl = db.update(
    'notices',
    n.id,
    { url: 'https://example.edu/notice/clean' },
    n.version,
  );
  const candidates = db.all('extractions').filter((c) => c.noticeId === n.id);
  const before = await state('real');
  const response = await hit('POST', '/notices/trash', {
    items: [{ id: n.id, version: withUrl.version }],
  });
  assert.equal(response.status, 200);
  const moved = (await response.json()).notices[0];
  const d = await state();
  assert.equal(d.notices.length, 0);
  assert.equal(d.trashedNotices.length, 1);
  assert.equal(d.extractions.length, 0);
  assert.equal(d.trashedNotices[0].readingStatus, 'pending');
  assert.equal((await (await hit('GET', '/statistics')).json()).total, 0);
  for (const q of ['', '独立', '独立清理关键词'])
    assert.deepEqual(
      await (await hit('GET', '/notices/search?q=' + encodeURIComponent(q))).json(),
      { ids: [] },
    );
  for (const [method, path, body] of [
    [
      'POST',
      `/notices/${n.id}/confirm`,
      { version: moved.version, ids: [], candidateVersions: {} },
    ],
    ['POST', `/notices/${n.id}/extract`, {}],
    ['POST', `/notices/${n.id}/ai`, { consent: true }],
    ['POST', '/extractions', { noticeId: n.id, kind: 'other', value: '测试', evidence: '' }],
    ['PATCH', `/notices/${n.id}`, { version: moved.version, title: '不得编辑' }],
    [
      'PATCH',
      `/extractions/${candidates[0].id}`,
      { version: candidates[0].version, value: '不得编辑' },
    ],
  ] as const)
    assert.equal((await hit(method, path, body)).status, 409, path);
  // URL deduplication uses all stored notices, including trash.
  const duplicateCapture = await hit('POST', '/capture', { url: withUrl.url });
  assert.equal(duplicateCapture.status, 409);
  assert.equal((await duplicateCapture.json()).details.existing.id, n.id);
  const { saveNotice } = await import('../server/workflow.js');
  assert.throws(() => saveNotice(db, { url: withUrl.url, content: n.content }), /回收站/);
  assert.throws(
    () => saveNotice(db, { url: withUrl.url, content: n.content }, 'update', moved.version),
    /回收站/,
  );
  assert.equal(
    (await hit('POST', '/notices/restore', { items: [{ id: n.id, version: withUrl.version }] }))
      .status,
    409,
  );
  assert.equal(
    (await hit('POST', '/notices/restore', { items: [{ id: n.id, version: moved.version }] }))
      .status,
    200,
  );
  const restored = (await state()).notices[0];
  assert.equal(restored.content, n.content);
  assert.equal(restored.readingStatus, 'pending');
  assert.equal(restored.deletedAt, null);
  assert.equal(db.all('activities').length, 0);
  assert.equal((await state()).extractions.length, candidates.length);
  assert.deepEqual((await state('real')).notices, before.notices);
});

test('来源更新识别回收站链接为重复，不重复下载正文或重新导入', async (t) => {
  const reads: string[] = [];
  const { db, hit } = await fixture(t, {
    fetchPage: async (url) => {
      reads.push(url);
      return { url, html: '<a href="/info/1001/2222.htm">回收站去重验证通知内容</a>' };
    },
  });
  const { saveNotice } = await import('../server/workflow.js');
  const notice = saveNotice(db, {
    title: '回收站去重验证通知内容',
    content: '一篇已经删除的通知。',
    url: 'https://example.edu/info/1001/2222.htm',
  });
  moveNotices(db, { items: [{ id: notice.id, version: notice.version }] });
  const source = db.create('sources', {
    name: '去重验证来源',
    url: 'https://example.edu/tzgg.htm',
  });
  const response = await hit('POST', `/sources/${source.id}/run`, {});
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.added, 0);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(reads, [source.url]);
  assert.equal(db.all('notices').length, 1);
  assert.ok(db.get('notices', notice.id).deletedAt);
});
test('批量操作原子回滚，限制数量，保护并发新建的活动与过期版本', async (t) => {
  const { hit, state, capture } = await fixture(t);
  const a = await capture('普通通知A'),
    b = await capture('普通通知B');
  const items = [a, b].map((n) => ({ id: n.id, version: n.version }));
  assert.equal(
    (await hit('POST', '/notices/trash', { items: [items[0], { ...items[1], version: 999 }] }))
      .status,
    409,
  );
  assert.equal((await state()).trashedNotices.length, 0);
  assert.equal((await hit('POST', '/notices/trash', { items: [items[0], items[0]] })).status, 400);
  assert.equal(
    (await hit('POST', '/notices/trash', { items: Array.from({ length: 101 }, () => items[0]) }))
      .status,
    400,
  );
  await hit('POST', `/notices/${b.id}/confirm`, {
    version: b.version,
    ids: [],
    candidateVersions: {},
  });
  const linked = (await state()).notices.find((n) => n.id === b.id)!;
  assert.equal(
    (
      await hit('POST', '/notices/trash', {
        items: [items[0], { id: b.id, version: linked.version }],
      })
    ).status,
    409,
  );
  assert.equal((await state()).trashedNotices.length, 0);
  assert.equal((await state()).activities.length, 1);
  const c = await capture('普通通知C');
  const moved = await (
    await hit('POST', '/notices/trash', { items: [items[0], { id: c.id, version: c.version }] })
  ).json();
  assert.equal(moved.count, 2);
  assert.equal(
    (
      await hit('POST', '/notices/restore', {
        items: moved.notices.map((n: any) => ({ id: n.id, version: n.version })),
      })
    ).status,
    200,
  );
});
test('身份、人工决定与回收站可备份恢复；旧 ZIP 保留当前身份配置', async (t) => {
  const { db, capture, openStore } = await fixture(t);
  const n = await capture('备份对象通知', '面向本科生。');
  saveAudienceProfile(db, {
    ...emptyAudienceProfile,
    role: 'student',
    education: 'undergraduate',
    college: '软件学院',
    entryYear: 2024,
  });
  const manual = db.update(
    'notices',
    n.id,
    { audienceOverride: { decision: 'exclude', contentRevision: 1 } },
    n.version,
  );
  moveNotices(db, { items: [{ id: n.id, version: manual.version }] });
  const bytes = await makeBackup(db),
    checked = await inspectBackup(bytes);
  assert.equal(checked.audienceProfile?.education, 'undergraduate');
  assert.ok(checked.data.notices[0].deletedAt);
  const destination = openStore('restored');
  await restoreBackup(destination, bytes);
  assert.equal(getAudienceProfile(destination).education, 'undergraduate');
  assert.ok(destination.all('notices')[0].deletedAt);
  assert.equal(destination.all('notices')[0].audienceOverride.decision, 'exclude');
  const previousProfile = getAudienceProfile(destination);
  const zip = await JSZip.loadAsync(bytes),
    manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  delete manifest.preferences;
  for (const notice of manifest.data.notices) {
    delete notice.deletedAt;
    delete notice.audienceOverride;
  }
  zip.file('manifest.json', JSON.stringify(manifest));
  await restoreBackup(destination, await zip.generateAsync({ type: 'nodebuffer' }));
  assert.deepEqual(getAudienceProfile(destination), previousProfile);
  assert.equal(destination.all('notices')[0].deletedAt, null);
});
