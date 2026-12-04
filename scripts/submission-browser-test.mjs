import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../dist-server/server/app.js';
import { saveNotice } from '../dist-server/server/workflow.js';
import { statistics } from '../dist-server/shared/statistics.js';
import { statisticsScope } from '../dist-server/shared/statistics-scope.js';

const root = mkdtempSync(join(tmpdir(), 'fragment-submission-browser-'));
const runtime = createApp(root),
  db = runtime.stores.demo;
const content =
  '参与对象：软件学院2026级本科生。\n请于12月10日23:59前提交报名表。\n班级体育委员\n2026年12月5日';
const notice = saveNotice(db, { title: '篮球赛落款复测', content, publishedAt: '2026-12-05' });
const old = saveNotice(db, {
  title: '篮球赛历史归档',
  content: '仅作为归档记录，不应从搜索或备份消失。',
});
db.update('notices', old.id, { readingStatus: 'archived' }, old.version);
const archived = db.create('activities', { noticeId: old.id, title: old.title, stage: 'archived' });
db.create('tasks', { activityId: archived.id, title: '隐藏归档专属任务' });
db.create('requirements', { activityId: archived.id, name: '隐藏归档专属材料' });
const realBefore = JSON.stringify(runtime.stores.real.dump());
const oldBefore = JSON.stringify(db.get('notices', old.id));
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
let aiCalls = 0;
const server = createServer((req, res) => {
  if (basePath && !req.url.startsWith(basePath + '/')) return res.writeHead(404).end();
  req.url = req.url.slice(basePath.length);
  if (req.url.endsWith('/ai')) aiCalls++;
  runtime.app(req, res);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}${basePath}`;
const browser = await chromium.launch({
  headless: true,
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium'),
});
const checks = [],
  errors = [];
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
mkdirSync('.qa/submission', { recursive: true });
try {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 },
  });
  await context.addInitScript(() => {
    localStorage.setItem('fragment-workspace', 'demo');
    localStorage.setItem('fragment-tour-v1', 'completed');
    sessionStorage.setItem('fragment-intro', '1');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/');
  await page.getByRole('heading', { name: '先设置参与身份', exact: true }).waitFor();
  check(
    '已有浏览器完成旧引导但缺身份时仍先补齐',
    await page.getByRole('button', { name: '保存参与身份', exact: true }).isDisabled(),
  );
  await page.getByLabel('身份类别', { exact: true }).selectOption('student');
  await page.getByLabel('学历层次', { exact: true }).selectOption('undergraduate');
  await page.getByLabel('学院', { exact: true }).fill('软件学院');
  check(
    '学生缺入学年不能保存',
    await page.getByRole('button', { name: '保存参与身份', exact: true }).isDisabled(),
  );
  await page.getByLabel('入学年份', { exact: true }).fill('2026');
  await page.screenshot({ path: '.qa/submission/identity-1440.png', fullPage: true });
  await click(page, '保存参与身份');
  await page.getByRole('heading', { name: '今日行动', exact: true }).waitFor();
  check('基础身份保存后才进入主界面', JSON.parse(db.setting('audienceProfile')).entryYear === 2026);
  check('没有替真实空间填身份', !runtime.stores.real.setting('audienceProfile'));
  await click(page, '配置 AI 增强');
  const modal = page.getByRole('dialog', { name: '配置 AI 增强', exact: true });
  await modal.getByLabel('API Key', { exact: true }).fill('qa-placeholder-not-a-real-key');
  await modal.getByRole('button', { name: '保存 Key', exact: true }).click();
  await modal.waitFor({ state: 'hidden' });
  check(
    '快速配置后立即刷新状态，不自动调用 AI',
    (await page.getByRole('button', { name: '配置 AI 增强', exact: true }).count()) === 0 &&
      aiCalls === 0,
  );
  await page.goto(url + '/settings?tab=ai');
  await click(page, '清除服务端配置');
  await page.getByText('未配置', { exact: true }).waitFor();
  await page.goto(url + '/inbox?notice=' + notice.id);
  await page.locator('.audience-decision.matched').waitFor();
  check('补齐身份后对象初筛立刻有依据', true);
  const footer = page.locator('.candidate').filter({ hasText: '通知落款' });
  const action = page.locator('.candidate').filter({ hasText: '提交报名表' });
  check('落款默认不选中', !(await footer.getByRole('checkbox').isChecked()));
  check(
    '真正截止仍默认选中并保留23:59',
    (await action.getByRole('checkbox').isChecked()) &&
      (await action.getByText('2026年12月10日 23:59', { exact: true }).isVisible()),
  );
  await footer.getByRole('button', { name: '定位原文', exact: true }).click();
  check(
    '落款定位仍对应原文',
    (await page.locator('#evidence-highlight').textContent()).includes('2026年12月5日'),
  );
  await footer.locator('.candidate-value').click();
  await page.getByLabel('时间用途', { exact: true }).selectOption('actionable');
  await click(page, '保存修改');
  const edited = db.all('extractions').find((c) => c.date === '2026-12-05');
  check('可人工改为行动时间', edited.origin === 'manual' && edited.temporalRole === 'actionable');
  await click(page, '重新提取');
  await page.getByText('规则提取已完成，人工修改已保留', { exact: true }).waitFor();
  check(
    '重新提取不覆盖落款人工修正',
    db.get('extractions', edited.id).temporalRole === 'actionable',
  );
  await page
    .locator('.candidate')
    .filter({ hasText: '2026年12月5日' })
    .locator('.candidate-value')
    .click();
  await page.getByLabel('时间用途', { exact: true }).selectOption('signature');
  await click(page, '保存修改');
  await click(page, '确认并创建活动');
  await page.waitForURL(/\/activities\//);
  const created = db.all('activities').find((a) => a.noticeId === notice.id);
  check(
    '确认仅生成真正截止任务',
    db.all('tasks').filter((t) => t.activityId === created.id).length === 1,
  );

  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: '搜索通知正文、任务与材料', exact: true });
  check('Ctrl K 聚焦搜索', await search.evaluate((el) => document.activeElement === el));
  await search.fill('篮球赛');
  await page.getByRole('option', { name: /篮球赛历史归档/ }).waitFor();
  check(
    '输入即展示含归档通知的搜索建议',
    await page.getByRole('option', { name: /^篮球赛落款复测/ }).isVisible(),
  );
  await search.press('Escape');
  check('Escape 关闭建议', (await page.getByRole('listbox', { name: '搜索建议' }).count()) === 0);
  await search.fill('提交报名表');
  await page.getByRole('option').filter({ hasText: '任务' }).waitFor();
  check('实时建议覆盖任务', true);
  await search.fill('报名表');
  await page.getByRole('option', { name: /^报名表 材料$/ }).waitFor();
  check('实时建议覆盖材料', true);
  await search.fill('篮球赛');
  await page.getByRole('option', { name: /篮球赛历史归档/ }).waitFor();
  await search.press('ArrowDown');
  check('方向键设置活动建议', !!(await search.getAttribute('aria-activedescendant')));
  await search.press('Enter');
  await page.waitForURL(/notice=/);
  check('回车可打开选中建议', true);
  await search.fill('篮球赛');
  await search.press('Enter');
  await page.waitForURL(/status=all&q=/);
  check(
    '未选建议时回车查看各状态的全部匹配',
    await page.locator(`[data-notice-id="${old.id}"]`).isVisible(),
  );
  await search.fill('根本不存在的词');
  await page.getByText('没有匹配的通知、任务或材料', { exact: true }).waitFor();
  check('空结果有明确反馈', true);
  await search.press('Escape');

  await page.goto(url + '/inbox?status=all');
  const counts = db
    .all('notices')
    .reduce((m, n) => ({ ...m, [n.readingStatus]: (m[n.readingStatus] || 0) + 1 }), {});
  for (const [status, label] of [
    ['pending', '待核对'],
    ['processed', '已核对'],
    ['archived', '已归档'],
  ])
    check(
      label + '显示真实计数（含零）',
      await page
        .getByRole('button', { name: `${label} ${counts[status] || 0}`, exact: true })
        .isVisible(),
    );
  check(
    '全部标签显示总数',
    await page
      .getByRole('button', { name: `全部 ${db.all('notices').length}`, exact: true })
      .isVisible(),
  );
  await page.goto(url + '/statistics');
  const all = statistics(db.dump()),
    scoped = statistics(statisticsScope(db.dump(), false));
  check(
    '统计默认包含归档口径',
    (await page.locator('.stats-kpis button').nth(0).locator('strong').textContent()) ===
      String(all.total),
  );
  await page.getByLabel('隐藏已归档', { exact: true }).check();
  check(
    '隐藏归档后通知、任务、材料使用对应范围',
    await page
      .locator('.stats-kpis')
      .evaluate(
        (el, s) =>
          [...el.querySelectorAll('strong')].map((n) => n.textContent).join(',') ===
          [s.total, s.pending, s.open, s.missing].join(','),
        scoped,
      ),
  );
  check(
    '隐藏归档阶段行',
    (await page
      .locator('.stage-statistics')
      .getByRole('button', { name: /^已归档/ })
      .count()) === 0,
  );
  await page.locator('.stats-kpis button').nth(2).click();
  await page.waitForURL(/includeArchived=0/);
  check(
    '统计下钻保持归档过滤',
    (await page.getByText('隐藏归档专属任务', { exact: true }).count()) === 0,
  );
  await page.goto(url + '/statistics?includeArchived=0');
  await page.getByLabel('隐藏已归档', { exact: true }).uncheck();
  check(
    '取消过滤恢复全部口径',
    (await page.locator('.stats-kpis button').nth(0).locator('strong').textContent()) ===
      String(all.total),
  );
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(url + '/inbox?notice=' + notice.id);
    if (width === 390) await click(page, '提取核对');
    check(
      width + 'px 核对页无横向溢出',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/submission/inbox-${width}.png`, fullPage: true });
    await page.goto(url + '/statistics?includeArchived=0');
    check(
      width + 'px 统计过滤无横向溢出',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/submission/statistics-${width}.png`, fullPage: true });
  }
  await page.getByRole('button', { name: '演示数据', exact: false }).click();
  await page.getByRole('heading', { name: '先设置参与身份', exact: true }).waitFor();
  check('切换到未设身份空间会重新要求设置', true);
  check(
    '真实空间业务数据未被演示操作修改',
    JSON.stringify(runtime.stores.real.dump()) === realBefore,
  );
  check('已有归档通知保持原样', JSON.stringify(db.get('notices', old.id)) === oldBefore);
  check('没有发送任何付费 AI 请求', aiCalls === 0);
  check('浏览器无脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/submission-browser-verification.json',
    JSON.stringify(
      { at: new Date().toISOString(), passed: checks.length, checks, errors },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors }));
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  runtime.close();
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(root.includes('fragment-submission-browser-'));
  rmSync(root, { recursive: true, force: true });
}
