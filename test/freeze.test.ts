import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { Store } from '../server/db.js';
import { extract, classify } from '../server/extraction.js';
import { saveNotice, refreshCandidates, confirmNotice } from '../server/workflow.js';
import { makeBackup, inspectBackup, restoreBackup } from '../server/backup.js';
import { createApp } from '../server/app.js';
import { materialActivities, materialProgress } from '../shared/materials.js';
import { localSummary } from '../shared/summary.js';
import type { Activity, Extraction, Requirement, Source, Notice } from '../shared/types.js';
const cleanups = new Map<string, () => void>();
function directory(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'fragment-freeze-'));
  t.after(() => {
    cleanups.get(root)?.();
    cleanups.delete(root);
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    assert.ok(root.includes('fragment-freeze-'));
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
function store(t: test.TestContext) {
  const root = directory(t);
  const db = new Store(root);
  cleanups.set(root, () => db.close());
  t.after(() => db.close());
  return db;
}

test('验收 T2/T8：中文数字时刻、阿拉伯数字点钟和次日零时', () => {
  for (const [clock, expected, date] of [
    ['中午12点', '12:00', '2026-11-27'],
    ['晚上9点', '21:00', '2026-11-27'],
    ['晚上九点', '21:00', '2026-11-27'],
    ['凌晨十二点', '00:00', '2026-11-27'],
    ['24:00', '00:00', '2026-11-28'],
    ['下午2时30分', '14:30', '2026-11-27'],
    ['24:01', null, '2026-11-27'],
    ['25:00', null, '2026-11-27'],
  ]) {
    const c = extract(`提交截止：2026年11月27日${clock}。`, '2026-11-18')[0];
    assert.equal(c.time, expected, clock!);
    assert.equal(c.date, date, clock!);
    if (clock === '24:00') assert.match(c.inferenceNote!, /次日/);
  }
  assert.equal(extract('提交截止：2026年12月31日24:00。')[0].date, '2027-01-01');
});
test('验收 T3/T7：按通知锚点计算相对日期，已核实课节按作息换算', () => {
  const c = extract(
    '本周五前交作文；下周一第二节课开会；明天交报名表；下个月5日领取发票。',
    '2026-11-18',
  ).filter((c) => c.date);
  assert.deepEqual(
    c.map((c) => c.date),
    ['2026-11-20', '2026-11-23', '2026-11-19', '2026-12-05'],
  );
  assert.deepEqual(
    c.map((c) => c.time),
    [null, '09:00', null, null],
  );
  assert.ok(c.every((c) => c.inferenceNote?.includes('2026-11-18')));
  assert.deepEqual(extract('每周三晚上，具体安排另行通知。'), []);
  assert.equal(extract('下个月5日提交作品。', '2026-12-30')[0].date, '2027-01-05');
});
test('验收 T6：历史叙述与真实逾期截止分开，动作不跨分句串联', () => {
  const text =
    '11月10日已发报销说明，请于11月27日前提交发票。11月28日公布名单；11月29日评审会开始。';
  const c = extract(text, '2026-11-26').filter((c) => c.date);
  assert.deepEqual(
    c.map((c) => c.temporalRole),
    ['historical', 'actionable', 'actionable', 'actionable'],
  );
  assert.equal(c[0].kind, 'other');
  assert.match(c[1].actionLabel!, /提交发票/);
  assert.equal(c[2].actionLabel, '公布名单');
  assert.equal(c[3].kind, 'start');
  assert.equal(extract('报名截止：11月10日', '2026-11-26')[0].temporalRole, 'actionable');
  for (const candidate of extract(text, '2026-11-26'))
    assert.equal(text.slice(candidate.start, candidate.end), candidate.evidence);
});
test('验收 T1/T4/T6：材料名词与句式联合识别，不把修饰语和交齐日期当材料', () => {
  const names = (text: string) =>
    extract(text, '2026-11-18')
      .filter((c) => c.kind === 'material')
      .map((c) => c.value);
  assert.deepEqual(names('请在截止前交报名表、发票，缺一不可。'), ['报名表', '发票']);
  assert.deepEqual(
    names('提交材料：报名表、项目计划书、演示视频、缺一不可、11月30日17:00前交齐。'),
    ['报名表', '项目计划书', '演示视频'],
  );
  assert.deepEqual(names('材料提交时间另行通知。'), []);
});
test('验收 T2/T5：自然语言地点与标签地点保留原文依据', () => {
  for (const place of ['软件园校区报告厅', '5区咖啡厅', '中心校区图书馆报告厅']) {
    const text = `会议将于11月27日在${place}举行，请提前15分钟入场。`;
    const found = extract(text, '2026-11-18').filter((c) => c.kind === 'location');
    assert.equal(found.length, 1);
    assert.equal(found[0].value, place);
    assert.equal(text.slice(found[0].start, found[0].end), found[0].evidence);
  }
  assert.equal(extract('地点：另行通知。')[0].value, '另行通知');
});
test('首页选择有材料的未归档活动，已提交活动不被归档零材料活动遮住', (t) => {
  const db = store(t);
  const n = saveNotice(db, { title: '材料验收', content: '提交材料：报名表、作品说明。' });
  const submitted = db.create<Activity>('activities', {
    noticeId: n.id,
    title: '有材料的已提交活动',
    stage: 'submitted',
  });
  const n2 = saveNotice(db, { title: '无材料测试', content: '无材料要求，稍后发布安排。' });
  db.create('activities', { noticeId: n2.id, title: '最新归档活动', stage: 'archived' });
  db.create('requirements', { activityId: submitted.id, name: '报名表', ready: true });
  const missing = db.create<Requirement>('requirements', {
    activityId: submitted.id,
    name: '作品说明',
  });
  assert.equal(materialActivities(db.dump())[0].id, submitted.id);
  assert.equal(materialProgress(db.all('requirements')).ready, 1);
  db.update('requirements', missing.id, { ready: true }, missing.version);
  assert.equal(materialProgress(db.all('requirements')).ready, 2);
  const latest = db.get<Activity>('activities', submitted.id);
  db.update('activities', latest.id, { stage: 'archived' }, latest.version);
  assert.deepEqual(materialActivities(db.dump()), []);
});
test('重新提取更新未确认规则结果，人工、确认结果及其任务保持不变', (t) => {
  const db = store(t);
  const n = saveNotice(db, { title: '时刻验收', content: '提交截止：2026年11月27日晚上9点。' });
  const initial = db.all<Extraction>('extractions')[0];
  // Simulate an old engine's untouched pending result.
  db.db
    .prepare("UPDATE extractions SET data=json_set(data,'$.time',NULL) WHERE id=?")
    .run(initial.id);
  refreshCandidates(db, n);
  const revised = db.all<Extraction>('extractions')[0];
  assert.equal(revised.time, '21:00');
  const edited = db.update<Extraction>(
    'extractions',
    revised.id,
    { time: '20:30' },
    revised.version,
  );
  refreshCandidates(db, n);
  assert.deepEqual(db.get('extractions', edited.id), edited);
  const activity = confirmNotice(db, n.id, n.version, [edited.id]);
  const task = db.all('tasks').find((t) => t.activityId === activity.id);
  refreshCandidates(db, db.get('notices', n.id));
  assert.deepEqual(db.get('tasks', task.id), task);
  assert.equal(db.all('tasks').length, 1);
});
test('本地要点来自原文，无 Key 可用，正文更新不保留旧摘要', (t) => {
  const db = store(t),
    text = '请于11月27日前提交报名表。地点：软件园校区报告厅。';
  const n = saveNotice(db, {
    title: '本地摘要',
    content: text,
    url: 'https://example.edu/info/1/1.htm',
  });
  assert.equal(n.summaryOrigin, 'local');
  assert.equal(n.summary, localSummary(text));
  const ai = db.update<Notice>(
    'notices',
    n.id,
    { summary: '旧 AI 摘要', summaryOrigin: 'ai' },
    n.version,
  );
  const updated = saveNotice(
    db,
    { title: n.title, content: '请于明天提交发票。', url: n.url },
    'update',
    ai.version,
  );
  assert.equal(updated.summaryOrigin, 'local');
  assert.ok(!updated.summary.includes('旧 AI'));
});
test('旧格式备份缺少新元数据仍可校验和恢复', async (t) => {
  const db = store(t);
  const n = saveNotice(db, { title: '旧格式', content: '报名截止：2026年11月27日。' });
  db.db.prepare("UPDATE notices SET data=json_remove(data,'$.summaryOrigin') WHERE id=?").run(n.id);
  db.db.exec(
    "UPDATE extractions SET data=json_remove(data,'$.actionLabel','$.temporalRole','$.inferenceNote')",
  );
  const bytes = await makeBackup(db),
    checked = await inspectBackup(bytes);
  assert.equal(checked.data.notices[0].summaryOrigin, null);
  assert.equal(checked.data.extractions[0].temporalRole, 'actionable');
  await restoreBackup(db, bytes);
  assert.equal(db.all('notices').length, 1);
});
test('自动抓取引擎：关闭跳过，240 分钟到期执行，失败后按间隔重试', async (t) => {
  let now = Date.parse('2026-11-26T00:00:00Z'),
    reads = 0,
    fail = false;
  const root = directory(t);
  const runtime = createApp(root, {
    serveWeb: false,
    now: () => now,
    fetchPage: async (url) => {
      reads++;
      if (fail) throw new Error('模拟来源故障');
      return {
        url,
        html: url.includes('/info/')
          ? '<h1>校园公开通知</h1><article>请于2026年11月30日提交报名表，欢迎同学参加校园创新交流活动并认真核对时间安排。</article>'
          : '<a href="/info/1/1.htm">校园公开通知及报名要求</a>',
      };
    },
  });
  cleanups.set(root, () => runtime.close());
  t.after(() => runtime.close());
  const db = runtime.stores.demo;
  const source = db.create<Source>('sources', {
    name: '模拟自动来源',
    url: 'https://example.edu/list.htm',
    autoUpdate: false,
  });
  await runtime.updateDueSources();
  assert.equal(reads, 0);
  db.update(
    'sources',
    source.id,
    { autoUpdate: true, lastRunAt: new Date(now).toISOString() },
    source.version,
  );
  now += 239 * 60000;
  await runtime.updateDueSources();
  assert.equal(reads, 0);
  now += 60000;
  await runtime.updateDueSources();
  assert.equal(reads, 2);
  assert.equal(db.all('notices').length, 1);
  now += 240 * 60000;
  fail = true;
  await runtime.updateDueSources();
  assert.match(db.get<Source>('sources', source.id).lastError, /模拟来源故障/);
  const failedReads = reads;
  now += 239 * 60000;
  await runtime.updateDueSources();
  assert.equal(reads, failedReads);
  now += 60000;
  fail = false;
  await runtime.updateDueSources();
  assert.ok(reads > failedReads);
  assert.equal(db.all('notices').length, 1);
});
test('分类标题优先，招聘不被正文的考试说明带偏', () => {
  assert.equal(
    classify('山东大学教师外其他专业技术岗位招聘公告', '考试成绩与面试安排'),
    '实习就业',
  );
});
