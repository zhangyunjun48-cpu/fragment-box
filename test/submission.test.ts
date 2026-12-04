import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { once } from 'node:events';
import { Store } from '../server/db.js';
import { createApp } from '../server/app.js';
import { extract } from '../server/extraction.js';
import { saveNotice, refreshCandidates, confirmNotice } from '../server/workflow.js';
import { makeBackup, restoreBackup } from '../server/backup.js';
import { emptyAudienceProfile } from '../shared/audience.js';
import { missingIdentity, identityComplete } from '../shared/identity.js';
import { statistics } from '../shared/statistics.js';
import { statisticsScope } from '../shared/statistics-scope.js';
import { getAudienceProfile } from '../server/audience.js';
import type { Extraction } from '../shared/types.js';
import { enhance } from '../server/ai.js';

const cleanups = new Map<string, () => void | Promise<void>>();
test('真实模型兼容：可空条件和推定年份数值规范化，依据仍须逐字验证', async (t) => {
  const db = new Store(root(t));
  cleanups.set(db.directory, () => db.close());
  const notice = saveNotice(db, {
    title: 'AI兼容仿真',
    content: '面向本科生。请于12月10日23:59前提交报名表。',
  });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: '请于12月10日前提交报名表。',
              tags: [],
              candidates: [
                {
                  kind: 'audience',
                  value: '本科生',
                  date: null,
                  time: null,
                  evidence: '面向本科生',
                  inferredYear: null,
                  condition: null,
                },
                {
                  kind: 'submission',
                  value: '12月10日23:59',
                  date: '2026-12-10',
                  time: '23:59',
                  evidence: '12月10日23:59前提交报名表',
                  inferredYear: 2026,
                  condition: null,
                },
              ],
            }),
          },
        },
      ],
    }),
  );
  await enhance(db, notice, 'test-key');
  const result = db.all<Extraction>('extractions').filter((c) => c.origin === 'ai');
  assert.equal(result.length, 1); // The already present audience value is deduplicated.
  assert.equal(result[0].condition, '');
  assert.equal(result.find((c) => c.date)?.inferredYear, true);
  assert.equal(db.all('tasks').length, 0);
});
test('AI 推定年份数字与日期不一致时拒绝整次结果，不静默改日期', async (t) => {
  const db = new Store(root(t));
  cleanups.set(db.directory, () => db.close());
  const notice = saveNotice(db, { title: 'AI年份校验', content: '12月10日提交报名表。' }),
    before = db.dump();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: '摘要',
              tags: [],
              candidates: [
                {
                  kind: 'submission',
                  value: '12月10日',
                  date: '2026-12-10',
                  time: null,
                  evidence: '12月10日',
                  inferredYear: 2030,
                  condition: null,
                },
              ],
            }),
          },
        },
      ],
    }),
  );
  await assert.rejects(() => enhance(db, notice, 'test-key'), /格式不符合/);
  assert.deepEqual(db.dump(), before);
});
function root(t: test.TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'fragment-submission-'));
  t.after(async () => {
    await cleanups.get(path)?.();
    cleanups.delete(path);
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(path.includes('fragment-submission-'));
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}
test('落款与真实截止分开，日期位置和依据准确，不依赖 AI', () => {
  const text = '篮球赛报名通知\n请于12月10日23:59前提交报名表。\n班级体育委员\n2026年12月5日';
  const dates = extract(text, '2026-12-05').filter((c) => c.date);
  assert.deepEqual(
    dates.map((c) => [c.date, c.time, c.temporalRole]),
    [
      ['2026-12-10', '23:59', 'actionable'],
      ['2026-12-05', null, 'signature'],
    ],
  );
  assert.equal(dates[1].actionLabel, '通知落款');
  for (const c of dates) assert.equal(text.slice(c.start, c.end), c.evidence);
});
test('落款规则不吞掉末尾的真实行动、分行时间标签或单日期内容', () => {
  for (const content of [
    '报名截止：2026年12月5日',
    '活动时间：\n2026年12月5日',
    '报名截止\n2026年12月5日',
    '请在以下日期完成提交：\n2026年12月5日',
    '2026年12月5日',
  ]) {
    assert.equal(extract(content, '2026-12-04')[0].temporalRole, 'actionable', content);
  }
  assert.equal(
    extract('发布日期：2026年12月5日\n请于12月10日报名。', '2026-12-05')[0].temporalRole,
    'signature',
  );
  assert.equal(
    extract('请于12月10日报名。\n班委会\n2026年12月5日。\n', '2026-12-05')
      .filter((c) => c.date)
      .at(-1)!.temporalRole,
    'signature',
  );
});
test('落款可备份恢复，旧身份仍可读取，未确认落款不生成任务', async (t) => {
  const db = new Store(root(t));
  cleanups.set(db.directory, () => db.close());
  const notice = saveNotice(db, {
    title: '落款备份',
    content: '请于12月10日23:59前提交报名表。\n班委会\n2026年12月5日',
    publishedAt: '2026-12-05',
  });
  const candidates = db.all<Extraction>('extractions');
  const activity = confirmNotice(
    db,
    notice.id,
    notice.version,
    candidates.filter((c) => !c.temporalRole || c.temporalRole === 'actionable').map((c) => c.id),
  );
  assert.equal(db.all('tasks').filter((t) => t.activityId === activity.id).length, 1);
  db.setSetting('audienceProfile', JSON.stringify({ ...emptyAudienceProfile, role: 'student' }));
  assert.equal(identityComplete(getAudienceProfile(db)), false);
  const bytes = await makeBackup(db),
    restored = new Store(root(t));
  cleanups.set(restored.directory, () => restored.close());
  await restoreBackup(restored, bytes);
  assert.equal(
    restored.all<Extraction>('extractions').find((c) => c.temporalRole === 'signature')?.date,
    '2026-12-05',
  );
  assert.equal(restored.all('tasks').length, 1);
  assert.equal(identityComplete(getAudienceProfile(restored)), false);
});
test('身份基础字段按角色校验，缺失配置不补造用户信息', () => {
  assert.deepEqual(missingIdentity(emptyAudienceProfile), ['身份类别']);
  assert.deepEqual(missingIdentity({ ...emptyAudienceProfile, role: 'student' }), [
    '学历层次',
    '学院',
    '入学年份',
  ]);
  assert.equal(
    identityComplete({
      ...emptyAudienceProfile,
      role: 'student',
      education: 'undergraduate',
      college: '软件学院',
      entryYear: 2026,
    }),
    true,
  );
  for (const role of ['staff', 'alumni', 'other'] as const)
    assert.equal(identityComplete({ ...emptyAudienceProfile, role }), true);
  assert.equal(
    identityComplete({
      ...emptyAudienceProfile,
      role: 'student',
      education: 'undergraduate',
      college: '  ',
      entryYear: 2026,
    }),
    false,
  );
});
test('API 拒绝不完整身份；落款人工改为行动后重新提取保留修改', async (t) => {
  const directory = root(t);
  const runtime = createApp(directory, { serveWeb: false });
  const server = runtime.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.set(directory, async () => {
    await new Promise<void>((r) => {
      server.close(() => r());
      server.closeAllConnections();
    });
    runtime.close();
  });
  const url = `http://127.0.0.1:${(server.address() as any).port}/api`;
  const hit = (method: string, path: string, body: unknown) =>
    fetch(url + path, {
      method,
      headers: { 'content-type': 'application/json', 'x-fragment-workspace': 'demo' },
      body: JSON.stringify(body),
    });
  assert.equal(
    (await hit('PUT', '/audience-profile', { ...emptyAudienceProfile, role: 'student' })).status,
    400,
  );
  assert.equal(getAudienceProfile(runtime.stores.demo).version, 0);
  assert.equal(
    (
      await hit('PUT', '/audience-profile', {
        ...emptyAudienceProfile,
        role: 'student',
        education: 'undergraduate',
        college: '软件学院',
        entryYear: 2026,
      })
    ).status,
    200,
  );
  assert.equal(getAudienceProfile(runtime.stores.real).version, 0);
  const db = runtime.stores.demo,
    n = saveNotice(db, { title: '可纠正的落款', content: '12月10日开会。\n班委会\n2026年12月5日' });
  const c = db.all<Extraction>('extractions').find((c) => c.temporalRole === 'signature')!;
  const response = await hit('PATCH', `/extractions/${c.id}`, {
    version: c.version,
    temporalRole: 'actionable',
  });
  assert.equal(response.status, 200);
  const edited = db.get<Extraction>('extractions', c.id);
  assert.equal(edited.origin, 'manual');
  refreshCandidates(db, n);
  assert.deepEqual(db.get('extractions', c.id), edited);
});
test('隐藏归档按独立状态过滤，任务材料同范围，原始统计和记录不变', (t) => {
  const db = new Store(root(t));
  cleanups.set(db.directory, () => db.close());
  const n1 = saveNotice(db, { title: '归档通知仍有活动', content: '具体安排另行通知。' });
  db.update('notices', n1.id, { readingStatus: 'archived' }, n1.version);
  const n2 = saveNotice(db, { title: '未归档通知有归档活动', content: '具体安排另行通知。' });
  const a1 = db.create('activities', { noticeId: n1.id, title: n1.title, stage: 'active' });
  const a2 = db.create('activities', { noticeId: n2.id, title: n2.title, stage: 'archived' });
  for (const a of [a1, a2]) {
    db.create('tasks', { activityId: a.id, title: a.title });
    db.create('requirements', { activityId: a.id, name: '报名表' });
  }
  const data = db.dump(),
    before = JSON.stringify(data),
    filtered = statisticsScope(data, false),
    s = statistics(filtered);
  assert.equal(s.total, 1);
  assert.equal(s.open, 1);
  assert.equal(s.missing, 1);
  assert.equal(filtered.activities[0].id, a1.id);
  assert.equal(filtered.notices[0].id, n2.id);
  assert.equal(statistics(data).open, 2);
  assert.equal(statistics(statisticsScope(data, true)).total, 2);
  assert.equal(JSON.stringify(data), before);
});
