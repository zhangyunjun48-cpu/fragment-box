import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import { createApp } from '../server/app.js';
import type { AppData } from '../shared/types.js';
async function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'fragment-api-')),
    runtime = createApp(root, { serveWeb: false }),
    server = runtime.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  t.after(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    runtime.close();
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.includes('fragment-api-'));
    rmSync(root, { recursive: true, force: true });
  });
  const hit = (method: string, path: string, body?: any, workspace = 'demo') =>
    fetch(url + '/api' + path, {
      method,
      headers: {
        'x-fragment-workspace': workspace,
        'x-fragment-session': 'test-session',
        ...(body && !(body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    });
  const state = async (workspace = 'demo') =>
    (await hit('GET', '/state', undefined, workspace)).json() as Promise<AppData>;
  return { url, hit, state };
}
test('HTTP 全流程：录入、确认、上传、准备、提交、归档、备份到空空间', async (t) => {
  const { hit, state } = await fixture(t);
  assert.equal((await state('real')).notices.length, 0);
  let response = await hit('POST', '/capture', {
    title: 'API 竞赛',
    content:
      '报名截止：2026年11月18日\n作品提交：2026年11月25日 17:30\n提交材料：报名表、作品文件。',
  });
  assert.equal(response.status, 201);
  const notice = await response.json();
  let data = await state();
  const candidates = data.extractions.filter((c) => c.noticeId === notice.id);
  response = await hit('POST', `/notices/${notice.id}/confirm`, {
    version: notice.version,
    ids: candidates.map((c) => c.id),
    candidateVersions: Object.fromEntries(candidates.map((c) => [c.id, c.version])),
  });
  assert.equal(response.status, 200);
  const activity = await response.json();
  data = await state();
  assert.equal(data.activities.length, 1);
  assert.equal(data.tasks.length, 2);
  const requirement = data.requirements[0];
  const form = new FormData();
  form.set('activityId', activity.id);
  form.set('requirementId', requirement.id);
  form.set('file', new Blob(['已核对的测试材料'], { type: 'text/plain' }), '作品说明.txt');
  response = await hit('POST', '/files', form);
  assert.equal(response.status, 201);
  const evidence = await response.json();
  assert.equal(evidence.title, '作品说明.txt');
  assert.equal((await state()).requirements.find((r) => r.id === requirement.id)?.ready, false);
  response = await hit('GET', `/files/${evidence.id}`);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '已核对的测试材料');
  response = await hit('PATCH', `/requirements/${requirement.id}`, {
    version: requirement.version,
    ready: true,
  });
  assert.equal(response.status, 200);
  response = await hit('POST', '/evidence', {
    activityId: activity.id,
    title: '报名回执',
    kind: 'submission',
    note: '已在学校平台提交，编号 TEST-001',
  });
  assert.equal(response.status, 201);
  assert.equal((await state()).activities[0].stage, 'planned');
  data = await state();
  response = await hit('PATCH', `/notices/${notice.id}`, {
    version: data.notices[0].version,
    readingStatus: 'archived',
  });
  assert.equal(response.status, 200);
  assert.ok((await state()).tasks.every((t) => t.status === 'todo'));
  const calendar = await (await hit('GET', '/calendar.ics')).text();
  assert.ok(calendar.includes('BEGIN:VCALENDAR'));
  assert.ok(calendar.includes('VALUE=DATE:20261118'));
  const backup = await (await hit('GET', '/backup')).arrayBuffer();
  const inspect = new FormData();
  inspect.set('file', new Blob([backup]), 'backup.zip');
  response = await hit('POST', '/backup/inspect', inspect, 'real');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).counts.evidence, 2);
  const restore = new FormData();
  restore.set('file', new Blob([backup]), 'backup.zip');
  restore.set('confirm', 'replace');
  response = await hit('POST', '/backup/restore', restore, 'real');
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.ok(result.snapshot.startsWith('before-restore-'));
  const restored = await state('real');
  assert.equal(restored.notices.length, 1);
  assert.equal(restored.tasks.length, 2);
  assert.equal(restored.evidence.length, 2);
  assert.equal(
    await (await hit('GET', `/files/${evidence.id}`, undefined, 'real')).text(),
    '已核对的测试材料',
  );
});
test('HTTP 重复链接、过期版本、无 Key、内网抓取及文件格式均可恢复', async (t) => {
  const { hit, state } = await fixture(t);
  let response = await hit('POST', '/capture', {
    title: '测试通知',
    content: '报名截止：2026年11月18日',
    url: 'https://example.edu/notice',
  });
  const notice = await response.json();
  response = await hit('POST', '/capture', { content: '更新正文', url: notice.url });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).details.existing.id, notice.id);
  response = await hit('PATCH', `/notices/${notice.id}`, {
    version: notice.version,
    title: '第一次修改',
  });
  assert.equal(response.status, 200);
  response = await hit('PATCH', `/notices/${notice.id}`, {
    version: notice.version,
    title: '过期修改',
  });
  assert.equal(response.status, 409);
  response = await hit('POST', `/notices/${notice.id}/ai`, { consent: true });
  assert.equal(response.status, 422);
  assert.equal((await state()).notices.length, 1);
  response = await hit('POST', '/capture', { url: 'http://127.0.0.1/private' });
  assert.equal(response.status, 422);
  assert.equal((await state()).notices.length, 1);
  const badBackup = new FormData();
  badBackup.set('file', new Blob(['broken']), 'bad.zip');
  response = await hit('POST', '/backup/inspect', badBackup);
  assert.equal(response.status, 400);
  assert.equal((await state()).notices.length, 1);
  response = await hit('POST', '/demo/import', {}, 'real');
  assert.equal(response.status, 400);
  assert.equal((await state('real')).notices.length, 0);
});
test('HTTP 公共证据关联材料保持准备状态，拒绝跨活动与过期版本', async (t) => {
  const { hit, state } = await fixture(t);
  const activities = [];
  for (const title of ['材料活动甲', '材料活动乙']) {
    const notice = await (
      await hit('POST', '/capture', { title, content: '提交材料：报名表。' })
    ).json();
    const candidates = (await state()).extractions.filter((c) => c.noticeId === notice.id);
    const response = await hit('POST', `/notices/${notice.id}/confirm`, {
      version: notice.version,
      ids: candidates.map((c) => c.id),
      candidateVersions: Object.fromEntries(candidates.map((c) => [c.id, c.version])),
    });
    assert.equal(response.status, 200);
    activities.push(await response.json());
  }
  const requirements = (await state()).requirements;
  const own = requirements.find((r) => r.activityId === activities[0].id)!;
  const other = requirements.find((r) => r.activityId === activities[1].id)!;
  const evidence = await (
    await hit('POST', '/evidence', {
      activityId: activities[0].id,
      title: '公共附件链接',
      url: 'https://example.edu/material.pdf',
    })
  ).json();
  assert.equal(
    (
      await hit('POST', `/evidence/${evidence.id}/associate`, {
        version: evidence.version,
        requirementId: other.id,
      })
    ).status,
    400,
  );
  const associated = await hit('POST', `/evidence/${evidence.id}/associate`, {
    version: evidence.version,
    requirementId: own.id,
  });
  assert.equal(associated.status, 200);
  const updated = await associated.json();
  assert.equal(updated.requirementId, own.id);
  assert.equal((await state()).requirements.find((r) => r.id === own.id)?.ready, false);
  assert.equal(
    (
      await hit('POST', `/evidence/${evidence.id}/associate`, {
        version: evidence.version,
        requirementId: own.id,
      })
    ).status,
    409,
  );
  assert.equal(
    (await hit('DELETE', `/evidence/${evidence.id}`, { version: updated.version })).status,
    200,
  );
  assert.equal((await state()).evidence.length, 0);
});

test('HTTP 拒绝跨来源写入和不属于活动的附件关联', async (t) => {
  const { url, hit, state } = await fixture(t);
  const blocked = await fetch(url + '/api/capture', {
    method: 'POST',
    headers: { origin: 'https://untrusted.example', 'content-type': 'application/json' },
    body: JSON.stringify({ content: '内容' }),
  });
  assert.equal(blocked.status, 403);
  const badHost = await new Promise<number>((resolve, reject) => {
    http
      .get(url + '/api/state', { headers: { host: 'untrusted.example' } }, (response) => {
        response.resume();
        resolve(response.statusCode!);
      })
      .on('error', reject);
  });
  assert.equal(badHost, 403);
  await hit('POST', '/demo/import');
  const data = await state();
  assert.equal(data.notices.length, 10);
  const n = await (
    await hit('POST', '/capture', {
      title: '第二个活动',
      content: '仅作手动参与，无明确截止日期。',
    })
  ).json();
  const a = await (
    await hit('POST', `/notices/${n.id}/confirm`, {
      version: n.version,
      ids: [],
      candidateVersions: {},
    })
  ).json();
  const result = await hit('POST', '/evidence', {
    activityId: a.id,
    requirementId: data.requirements[0].id,
    title: '错误关联',
    url: 'https://example.edu/file',
  });
  assert.equal(result.status, 400);
});
