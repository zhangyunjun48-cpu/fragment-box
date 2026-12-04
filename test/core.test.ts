import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import JSZip from 'jszip';
import ICAL from 'ical.js';
import { Store as DatabaseStore } from '../server/db.js';
import { extract, classify } from '../server/extraction.js';
import { saveNotice, confirmNotice, refreshCandidates } from '../server/workflow.js';
import { makeBackup, inspectBackup, restoreBackup } from '../server/backup.js';
import { seedDemo, seedSources, defaultSources } from '../server/demo.js';
import { calendar } from '../server/calendar.js';
import { today, overdue, sortTasks } from '../shared/dates.js';
import { statistics } from '../shared/statistics.js';
import {
  cleanArticle,
  publicIp,
  normalizeUrl,
  fetchPublic,
  listArticles,
} from '../server/capture.js';
import { enhance } from '../server/ai.js';
import type { Activity, Extraction, Notice, Requirement, Task, Source } from '../shared/types.js';
const openStores = new Set<DatabaseStore>();
class Store extends DatabaseStore {
  constructor(path: string) {
    super(path);
    openStores.add(this);
  }
  override close() {
    super.close();
    openStores.delete(this);
  }
}
const sample =
  '参与对象：全体在校本科生。\n报名截止：2026年11月18日\n作品提交：11月25日 17:30\n活动开始：11月28日\n提交材料：报名表、作品文件、演示视频。\n若为团队参赛，需提交成员参与排名。\n地点：另行通知。';
test('设计赛属于竞赛科创，无法判断的通知保留其他分类', () => {
  assert.equal(classify('校园创新设计赛通知'), '竞赛科创');
  assert.equal(classify('学生社团活动说明'), '其他');
});
function directory(t: test.TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'fragment-test-'));
  t.after(() => {
    assert.equal(dirname(resolve(path)), resolve(tmpdir()));
    assert.ok(path.includes('fragment-test-'));
    for (const store of openStores)
      if (
        resolve(store.directory) === resolve(path) ||
        resolve(store.directory).startsWith(resolve(path) + sep)
      )
        store.close();
    rmSync(path, { recursive: true, force: true });
  });
  return path;
}
function fixture(t: test.TestContext) {
  const path = directory(t),
    store = new Store(path);
  t.after(() => store.close());
  return store;
}
function flow(store: Store) {
  const notice = saveNotice(store, { title: '校园设计赛', content: sample });
  const candidates = store.all<Extraction>('extractions').filter((c) => c.noticeId === notice.id);
  const activity = confirmNotice(
    store,
    notice.id,
    notice.version,
    candidates.map((c) => c.id),
  );
  return { notice: store.get<Notice>('notices', notice.id), activity, candidates };
}
test('多日期分别保留用途、时刻与原文依据', () => {
  const candidates = extract(sample, '2026-11-16'),
    dates = candidates.filter((c) => c.date);
  assert.deepEqual(
    dates.map((c) => [c.kind, c.date, c.time]),
    [
      ['registration', '2026-11-18', null],
      ['submission', '2026-11-25', '17:30'],
      ['start', '2026-11-28', null],
    ],
  );
  for (const c of candidates) assert.equal(sample.slice(c.start, c.end), c.evidence);
  const headed = extract(
    '一、参与对象\n参与对象：在校本科生\n三、提交材料\n提交材料：报名表、作品文件。',
    '2026-11-16',
  );
  assert.deepEqual(
    headed.filter((c) => c.kind === 'material').map((c) => c.value),
    ['报名表', '作品文件'],
  );
  assert.equal(headed.find((c) => c.kind === 'audience')?.value, '在校本科生');
});
test('缺失年份以通知参考日期推断，并保留推断标记', () => {
  const c = extract('报名截止：2月15日', '2027-01-04')[0];
  assert.equal(c.date, '2027-02-15');
  assert.equal(c.inferredYear, true);
});
test('跨年范围区分活动开始与结束', () => {
  const c = extract('活动时间：2026年12月28日至次年1月5日', '2026-11-16');
  assert.deepEqual(
    c.map((x) => [x.kind, x.date]),
    [
      ['start', '2026-12-28'],
      ['end', '2027-01-05'],
    ],
  );
});
test('报名窗口不会将开始日标成报名截止', () => {
  const c = extract('报名时间：2026年11月1日至11月18日', '2026-11-01');
  assert.deepEqual(
    c.map((x) => x.kind),
    ['other', 'registration'],
  );
});
test('无截止的活动仅生成活动时间候选', () => {
  assert.equal(extract('活动时间：2026年11月20日 14:30')[0].kind, 'start');
});
test('无具体时刻保留日期，非法日期拒绝', () => {
  assert.equal(extract('报名截止：2026年11月18日')[0].time, null);
  assert.equal(extract('报名截止：2026年2月30日').length, 0);
});
test('条件材料与地点另行通知可以人工处理', () => {
  const c = extract(sample);
  assert.ok(
    c.some(
      (x) => x.kind === 'material' && x.value === '成员参与排名' && x.condition.includes('团队'),
    ),
  );
  assert.equal(c.find((x) => x.kind === 'location')?.value, '另行通知');
});
test('无可提取内容返回空候选', () => {
  assert.deepEqual(extract('具体安排稍后发布，欢迎同学们关注。'), []);
});
test('日期型任务在北京时间次日才逾期，时刻型按时刻判断', () => {
  assert.equal(
    overdue(
      { dueDate: '2026-11-16', dueTime: null, status: 'todo' },
      new Date('2026-11-16T15:59:00Z'),
    ),
    false,
  );
  assert.equal(
    overdue(
      { dueDate: '2026-11-16', dueTime: null, status: 'todo' },
      new Date('2026-11-16T16:00:00Z'),
    ),
    true,
  );
  assert.equal(
    overdue(
      { dueDate: '2026-11-16', dueTime: '14:00', status: 'todo' },
      new Date('2026-11-16T07:00:00Z'),
    ),
    true,
  );
});
test('SQLite 首次迁移及重启后数据完整', (t) => {
  const path = directory(t);
  const first = new Store(path);
  const n = saveNotice(first, { title: '持久通知', content: sample });
  first.close();
  const second = new Store(path);
  t.after(() => second.close());
  assert.equal(second.get<Notice>('notices', n.id).content, sample);
  assert.equal(second.db.prepare('SELECT COUNT(*) AS n FROM migrations').get()?.n, 1);
});
test('一篇通知创建多任务与材料；个人模式不要求团队材料', (t) => {
  const store = fixture(t),
    { activity } = flow(store);
  assert.equal(store.all('tasks').length, 3);
  assert.equal(store.all('requirements').length, 4);
  assert.equal(
    store.all<Requirement>('requirements').find((r) => r.kind === 'conditional')?.applicable,
    false,
  );
  assert.equal(activity.stage, 'planned');
});
test('重复确认幂等，不重复创建活动、任务或材料', (t) => {
  const store = fixture(t),
    { notice, candidates } = flow(store);
  const before = store.dump();
  confirmNotice(
    store,
    notice.id,
    notice.version,
    candidates.map((c) => c.id),
  );
  assert.equal(store.all('activities').length, 1);
  assert.equal(store.all('tasks').length, before.tasks.length);
  assert.equal(store.all('requirements').length, before.requirements.length);
});
test('阅读归档、任务完成、活动阶段和材料状态相互独立', (t) => {
  const store = fixture(t),
    { notice, activity } = flow(store);
  store.update('notices', notice.id, { readingStatus: 'archived' }, notice.version);
  const task = store.all<Task>('tasks')[0];
  store.update(
    'tasks',
    task.id,
    { status: 'done', completedAt: new Date().toISOString() },
    task.version,
  );
  assert.equal(store.get<Activity>('activities', activity.id).stage, 'planned');
  assert.equal(store.all<Task>('tasks').filter((t) => t.status === 'todo').length, 2);
  assert.ok(store.all<Requirement>('requirements').every((r) => !r.ready));
});
test('人工任务日期在重新提取与确认后保留', (t) => {
  const store = fixture(t),
    { notice, candidates } = flow(store);
  const task = store.all<Task>('tasks')[0];
  store.update('tasks', task.id, { dueDate: '2026-12-01', manualDate: true }, task.version);
  refreshCandidates(store, notice);
  confirmNotice(
    store,
    notice.id,
    notice.version,
    candidates.map((c) => c.id),
  );
  assert.equal(store.get<Task>('tasks', task.id).dueDate, '2026-12-01');
});
test('乐观版本检查阻止多页面静默覆盖', (t) => {
  const store = fixture(t),
    { notice } = flow(store);
  store.update('notices', notice.id, { title: '第一页修改' }, notice.version);
  assert.throws(
    () => store.update('notices', notice.id, { title: '过期页面修改' }, notice.version),
    /其他页面修改/,
  );
  assert.equal(store.get<Notice>('notices', notice.id).title, '第一页修改');
});
test('候选发生并发修改时不能确认未审阅的新值', (t) => {
  const store = fixture(t),
    n = saveNotice(store, { title: '测试', content: sample }),
    c = store.all<Extraction>('extractions')[0];
  store.update('extractions', c.id, { value: '修改后的结果' }, c.version);
  assert.throws(
    () => confirmNotice(store, n.id, n.version, [c.id], 'solo', { [c.id]: c.version }),
    /候选结果已在其他页面修改/,
  );
  assert.equal(store.all('activities').length, 0);
});
test('确认无效候选事务回滚', (t) => {
  const store = fixture(t),
    n = saveNotice(store, { title: '测试', content: sample });
  assert.throws(() => confirmNotice(store, n.id, n.version, ['不存在的候选']), /无效/);
  assert.equal(store.all('activities').length, 0);
  assert.equal(store.get<Notice>('notices', n.id).readingStatus, 'pending');
});
test('全文检索支持中文两字、较长正文与标签', (t) => {
  const store = fixture(t),
    n = saveNotice(store, { title: '测试', content: sample, tags: ['独立标签'] });
  assert.deepEqual(store.search('本科生'), [n.id]);
  assert.deepEqual(store.search('作品'), [n.id]);
  assert.deepEqual(store.search('独立标签'), [n.id]);
  assert.deepEqual(store.search('不存在的词语'), []);
});
test('链接标准化与重复导入需要显式确认', (t) => {
  const store = fixture(t),
    n = saveNotice(store, {
      title: '原通知',
      content: sample,
      url: 'https://example.edu/notice?utm_source=chat&id=1#top',
    });
  assert.equal(n.url, 'https://example.edu/notice?id=1');
  assert.throws(() => saveNotice(store, { content: '新正文', url: n.url }), /已收集/);
  const updated = saveNotice(
    store,
    { content: '新正文：报名截止：2026年12月6日', url: n.url },
    'update',
    n.version,
  );
  assert.equal(updated.contentRevision, 2);
  assert.equal(updated.snapshots[0].content, sample);
});
test('完整备份恢复通知、任务、材料与实际附件字节', async (t) => {
  const store = fixture(t),
    { activity } = flow(store),
    r = store.all<Requirement>('requirements')[0],
    bytes = Buffer.from('真实的测试附件内容'),
    storageName = randomUUID() + '.txt';
  writeFileSync(join(store.directory, 'files', storageName), bytes);
  writeFileSync(
    join(store.directory, 'ai-secret.json'),
    JSON.stringify({ key: 'test-secret-not-for-export' }),
  );
  store.setSetting('private-setting', 'test-secret-not-for-export');
  store.create('evidence', {
    activityId: activity.id,
    requirementId: r.id,
    kind: 'file',
    title: '证明.txt',
    storageName,
    mime: 'text/plain',
    size: bytes.length,
  });
  const backup = await makeBackup(store),
    target = new Store(join(directory(t), 'restore'));
  const entries = await JSZip.loadAsync(backup);
  assert.ok(!entries.file('ai-secret.json'));
  assert.ok(
    !(await entries.file('manifest.json')!.async('string')).includes('test-secret-not-for-export'),
  );
  t.after(() => target.close());
  const result = await restoreBackup(target, backup);
  assert.equal(target.all('notices').length, 1);
  assert.equal(target.all('tasks').length, 3);
  assert.equal(target.all('evidence').length, 1);
  const e = target.all('evidence')[0];
  assert.deepEqual(readFileSync(join(target.directory, 'files', e.storageName)), bytes);
  assert.ok(existsSync(join(target.directory, 'snapshots', result.snapshot)));
});
test('损坏备份和关联缺失不会破坏现有记录', async (t) => {
  const store = fixture(t);
  flow(store);
  const before = store.dump();
  await assert.rejects(() => restoreBackup(store, Buffer.from('broken')), /损坏/);
  assert.deepEqual(store.dump(), before);
  const zip = await JSZip.loadAsync(await makeBackup(store)),
    manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  manifest.data.activities = [];
  zip.file('manifest.json', JSON.stringify(manifest));
  const bad = await zip.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(() => restoreBackup(store, bad), /关联/);
  assert.deepEqual(store.dump(), before);
});
test('附件校验不匹配时拒绝恢复', async (t) => {
  const store = fixture(t),
    { activity } = flow(store),
    name = randomUUID() + '.txt';
  writeFileSync(join(store.directory, 'files', name), '原附件');
  store.create('evidence', {
    activityId: activity.id,
    title: '附件.txt',
    storageName: name,
    size: Buffer.byteLength('原附件'),
    kind: 'file',
  });
  const zip = await JSZip.loadAsync(await makeBackup(store));
  zip.file('files/' + name, '替换内容');
  const bad = await zip.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(() => inspectBackup(bad), /校验值/);
});
test('旧正文快照的提取依据可完整备份恢复', async (t) => {
  const store = fixture(t),
    { notice } = flow(store);
  saveNotice(
    store,
    { content: '更新通知：报名截止：2026年12月6日', url: 'https://example.edu/notice' },
    'reject',
  );
  store.update(
    'notices',
    notice.id,
    {
      content: '新正文',
      contentRevision: notice.contentRevision + 1,
      snapshots: [
        {
          revision: notice.contentRevision,
          content: notice.content,
          capturedAt: notice.capturedAt,
        },
      ],
    },
    notice.version,
  );
  assert.equal((await inspectBackup(await makeBackup(store))).counts.notices, 2);
});
test('ICS 日期精度、UTC 时刻、UID、中文折行与 CRLF 正确', (t) => {
  const store = fixture(t);
  flow(store);
  const text = calendar(store.all('tasks'), store.all('activities'));
  assert.ok(text.includes('DTSTART;VALUE=DATE:20261118\r\n'));
  assert.ok(text.includes('DTEND;VALUE=DATE:20261119\r\n'));
  assert.ok(text.includes('DTSTART:20261125T093000Z\r\n'));
  assert.ok(text.includes('@fragment-box.local'));
  assert.ok(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75));
  assert.ok(!text.includes('235900'));
  const component = new ICAL.Component(ICAL.parse(text));
  const events = component.getAllSubcomponents('vevent').map((c) => new ICAL.Event(c));
  assert.equal(events.length, 3);
  const dateOnly = events.find(
    (e) => e.startDate.isDate && e.startDate.toString() === '2026-11-18',
  )!;
  assert.equal(dateOnly.startDate.toString(), '2026-11-18');
  assert.equal(dateOnly.endDate.toString(), '2026-11-19');
  const timed = events.find((e) => !e.startDate.isDate)!;
  assert.equal(timed.startDate.toString(), '2026-11-25T09:30:00Z');
  assert.equal(timed.summary, '作品提交：校园设计赛');
});
test('统计来自记录及 processedAt；演示导入可重复且恰为10条', (t) => {
  const store = fixture(t);
  assert.equal(seedDemo(store), true);
  assert.equal(seedDemo(store), false);
  const stats = statistics(store.dump());
  assert.equal(stats.total, 10);
  assert.equal(stats.pending, 6);
  assert.equal(stats.required, 5);
  assert.equal(stats.ready, 3);
  assert.equal(stats.missing, 2);
  assert.equal(stats.processedThisWeek, 4);
});
test('HTML 清理保留段落，权限页失败可解释', () => {
  const article = cleanArticle(
    '<html><title>公开通知-山东大学</title><nav>导航</nav><div class="v_news_content"><p>这是公开通知的第一段，包含活动的实际要求与参与说明。</p><p>报名截止：2026年11月18日，请同学们及时完成材料准备。</p><script>alert(1)</script></div></html>',
    'https://example.edu/a',
  );
  assert.ok(article.content.includes('\n'));
  assert.ok(!article.content.includes('alert'));
  assert.ok(!article.content.includes('导航'));
  assert.throws(
    () => cleanArticle('<body>抱歉，您没有访问当前栏目的权限。</body>', 'https://example.edu/a'),
    /权限/,
  );
});

test('高校正文在 form 内仍可读取，搜索控件和脚本不进入正文', () => {
  const content =
    '各位同学：报名截止为2026年11月20日，请提交报名表与作品说明，按时参加校园创新交流活动。';
  const article = cleanArticle(
    `<h1>校园创新交流通知</h1><form><input value="搜索"><div class="v_news_content"><p>${content}</p><script>tracking()</script></div><button>提交搜索</button></form>`,
    'https://example.edu/info/1001/1.htm',
  );
  assert.equal(article.title, '校园创新交流通知');
  assert.equal(article.content, content);
  assert.throws(
    () =>
      cleanArticle(
        '<h1>图片通知</h1><div>这是很长的导航文字，不能作为图片通知的正文录入收件箱。</div><div class="v_news_content"><img src="notice.png"></div>',
        'https://example.edu/info/1/2.htm',
      ),
    /未发现正文/,
  );
});

test('通知列表支持就业 JSP 并规范化去重，不收录其他站点和附件', () => {
  const base = 'https://job.sdu.edu.cn/xwgg/tzgg1.htm';
  const links = listArticles(
    '<a href="../nry.jsp?wbnewsid=34021&wbtreeid=1018&urltype=news.NewsContentUrl">职业规划大赛报名通知</a>' +
      '<a href="../nry.jsp?urltype=news.NewsContentUrl&wbtreeid=1018&wbnewsid=34021#top">职业规划大赛重复链接</a>' +
      '<a href="https://other.edu/info/1/2.htm">其他站点公开通知</a>' +
      '<a href="../system/download.jsp?file=1">报名材料附件下载</a>',
    base,
  );
  assert.equal(links.length, 1);
  assert.equal(
    links[0].url,
    normalizeUrl(
      new URL('../nry.jsp?wbnewsid=34021&wbtreeid=1018&urltype=news.NewsContentUrl', base).href,
    ),
  );
});

test('图书馆片段链接指向真实详情，正文不带弹窗日期和页面控件', () => {
  const base = 'https://library.sdu.edu.cn/article/index.html';
  const links = listArticles(
    '<a href="/article/index.html#https://library.sdu.edu.cn/article/view/id-5245.html">创新信息能力微学堂通知</a>' +
      '<a href="/article/view/id-5245.html">同一微学堂详情重复链接</a>' +
      '<a href="/article/index.html#https://other.edu/article/view/id-5246.html">站外文章不应被收录</a>',
    base,
  );
  assert.deepEqual(links, [
    {
      title: '创新信息能力微学堂通知',
      url: 'https://library.sdu.edu.cn/article/view/id-5245.html',
    },
  ]);
  const content =
    '全校师生：秋季信息能力微学堂将于11月18日开始，欢迎同学们参加文献检索与论文写作培训。';
  const article = cleanArticle(
    `<h3 class="poptitle"><span class="title">秋季微学堂开课通知</span><span>日期：2026-11-10</span></h3><div class="edittext"><p>${content}</p></div>`,
    links[0].url,
  );
  assert.equal(article.title, '秋季微学堂开课通知');
  assert.equal(article.content, content);
  assert.equal(article.publishedAt, '2026-11-10');
});

test('新空间预置全部来源，重启不重复添加或恢复已删除的来源', (t) => {
  const store = fixture(t);
  seedSources(store);
  const sources = store.all<Source>('sources');
  assert.equal(sources.length, defaultSources.length);
  assert.ok(sources.every((source) => source.enabled && !source.autoUpdate));
  store.remove('sources', sources[0].id, sources[0].version);
  seedSources(store);
  assert.equal(store.all('sources').length, defaultSources.length - 1);
});

test('旧空间增补来源，保留自定义设置、已删除旧来源及已手动添加的新来源', (t) => {
  const store = fixture(t);
  const existing = store.create<Source>('sources', {
    ...defaultSources[0],
    name: '自定义时空视点',
    enabled: false,
    autoUpdate: true,
    intervalMinutes: 60,
  });
  const manual = store.create<Source>('sources', {
    ...defaultSources[3],
    name: '我的学生在线',
    url: defaultSources[3].url + '#top',
    enabled: false,
  });
  store.setSetting('sourcesInitialized', '1');
  seedSources(store);
  assert.equal(store.all('sources').length, defaultSources.length - 1);
  assert.deepEqual(store.get('sources', existing.id), existing);
  assert.deepEqual(store.get('sources', manual.id), manual);
  assert.ok(!store.all<Source>('sources').some((source) => source.url === defaultSources[1].url));
  seedSources(store);
  assert.equal(store.all('sources').length, defaultSources.length - 1);
});
test('抓取拒绝内网、IPv6 回环和危险协议', async () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
  ])
    assert.equal(publicIp(ip), false, ip);
  assert.equal(publicIp('1.1.1.1'), true);
  await assert.rejects(() => fetchPublic('http://127.0.0.1/'), /本机或内网/);
  await assert.rejects(() => fetchPublic('file:///etc/passwd'), /仅支持/);
});
test('无 AI Key 时明确降级且保留全部本地结果', async (t) => {
  const store = fixture(t),
    { notice } = flow(store),
    before = store.dump();
  await assert.rejects(() => enhance(store, notice, ''), /规则提取与人工核对/);
  assert.deepEqual(store.dump(), before);
});
test('AI 网络失败保留本地结果', async (t) => {
  const store = fixture(t),
    { notice } = flow(store),
    before = store.dump();
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('timeout');
  });
  await assert.rejects(() => enhance(store, notice, 'test-key'), /超时或网络/);
  assert.deepEqual(store.dump(), before);
});
test('AI 额度不足与无依据候选均不写入正式任务', async (t) => {
  const store = fixture(t),
    { notice } = flow(store),
    before = store.dump();
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 402 }));
  await assert.rejects(() => enhance(store, notice, 'test-key'), /余额不足/);
  mock.mock.mockImplementation(async () =>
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
                  value: '2026-12-06',
                  date: '2026-12-06',
                  time: null,
                  evidence: '原文不存在的依据',
                  inferredYear: false,
                  condition: '',
                },
              ],
            }),
          },
        },
      ],
    }),
  );
  await assert.rejects(() => enhance(store, notice, 'test-key'), /无法在原文找到/);
  assert.deepEqual(store.dump(), before);
});
test('AI 合规输出只保存待确认候选及摘要标签', async (t) => {
  const store = fixture(t),
    notice = saveNotice(store, {
      title: '手工样例',
      content: '请将活动地点填写为软件学院报告厅。',
    });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              summary: '活动地点为软件学院报告厅。',
              tags: ['讲座'],
              candidates: [
                {
                  kind: 'location',
                  value: '软件学院报告厅',
                  date: null,
                  time: null,
                  evidence: '软件学院报告厅',
                  inferredYear: false,
                  condition: '',
                },
              ],
            }),
          },
        },
      ],
    }),
  );
  await enhance(store, notice, 'test-key');
  assert.equal(store.all('tasks').length, 0);
  assert.equal(
    store.all<Extraction>('extractions').find((c) => c.origin === 'ai')?.status,
    'pending',
  );
  assert.ok(store.get<Notice>('notices', notice.id).tags.includes('讲座'));
});
