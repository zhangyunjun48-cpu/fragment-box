import { prepareBrowserIdentities } from './browser-fixtures.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../dist-server/server/app.js';
import { seedDemo } from '../dist-server/server/demo.js';
import { saveNotice } from '../dist-server/server/workflow.js';

const root = mkdtempSync(join(tmpdir(), 'fragment-third-round-'));
const runtime = createApp(root),
  db = runtime.stores.demo;
seedDemo(db);
prepareBrowserIdentities(runtime);
const main = db.all('activities')[0];
const original = [];
for (let i = 1; i <= 3; i++) {
  const n = saveNotice(db, {
    title: `原有归档复测${i}`,
    content: '原有已归档内容，不应被本轮复测改动。',
  });
  original.push(['notices', db.update('notices', n.id, { readingStatus: 'archived' }, n.version)]);
  original.push([
    'activities',
    db.create('activities', { noticeId: n.id, title: n.title, stage: 'archived' }),
  ]);
}
const textB =
  '英语课终身学习作文本周五前交，下周一第二节课上台讲，请提前15分钟到中心校区图书馆报告厅入场。';
const notice = saveNotice(db, { title: '第三轮复测B', content: textB, publishedAt: '2026-12-03' });
const dated = saveNotice(db, {
  title: '有锚点的年份复测',
  content: '报名截止：12月4日。',
  publishedAt: '2026-12-03',
});
const realBefore = JSON.stringify(runtime.stores.real.dump());
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
const server = createServer((req, res) => {
  if (basePath && !req.url.startsWith(basePath + '/')) return res.writeHead(404).end();
  req.url = req.url.slice(basePath.length);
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
mkdirSync('.qa/third-round', { recursive: true });
try {
  const context = await browser.newContext({
    reducedMotion: 'no-preference',
    viewport: { width: 1440, height: 1000 },
  });
  await context.addInitScript(() => {
    localStorage.setItem('fragment-workspace', 'demo');
    localStorage.setItem('fragment-tour-v1', 'completed');
    sessionStorage.setItem('fragment-intro', '1');
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(`${url}/inbox?notice=${notice.id}`);
    if (width === 390) await page.getByRole('button', { name: '提取核对', exact: true }).click();
    await page.locator('.candidate').filter({ hasText: '上台讲' }).waitFor();
    const candidates = page.locator('.candidate-list');
    check(
      `${width}px 地点无动作前缀`,
      await candidates.getByText('中心校区图书馆报告厅', { exact: true }).isVisible(),
    );
    check(
      `${width}px 作文提交与上台讲保留动作`,
      (await candidates.getByText('作文提交', { exact: true }).isVisible()) &&
        (await candidates.getByText('上台讲', { exact: true }).isVisible()),
    );
    check(
      `${width}px 小节和提前入场时刻`,
      (await candidates.getByText('2026年12月7日 09:00', { exact: true }).isVisible()) &&
        (await candidates.getByText('2026年12月7日 08:45', { exact: true }).isVisible()),
    );
    check(
      `${width}px 日期显示年份`,
      (await candidates.getByText('2026年12月4日', { exact: true }).isVisible()) &&
        !(await candidates.textContent()).includes('年份待核对'),
    );
    check(
      `${width}px 核对页无横向溢出`,
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/third-round/verify-${width}.png`, fullPage: true });

    await page.goto(`${url}/activities/${main.id}`);
    const ring = (count) =>
      page.getByRole('img', { name: `材料已准备 ${count} 项，共 5 项`, exact: true });
    await ring(3).waitFor();
    const initialUrl = page.url();
    const started = Date.now();
    await page.getByRole('button', { name: '标记已准备：作品说明', exact: true }).click();
    await ring(4).waitFor();
    check(
      `${width}px 标记后详情页立即变4/5，无需刷新`,
      page.url() === initialUrl && Date.now() - started < 5000,
    );
    await page.getByRole('button', { name: '标记未准备：作品说明', exact: true }).click();
    await ring(3).waitFor();
    check(`${width}px 取消标记后详情页立即恢复3/5`, page.url() === initialUrl);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${url}/inbox?notice=${dated.id}`);
  await page.locator('.candidate-list').getByText('2026年12月4日', { exact: true }).waitFor();
  check(
    '缺年份但有通知锚点时展示推定年份和依据',
    (await page.getByText('年份按通知日期推定', { exact: true }).isVisible()) &&
      (await page
        .getByText('年份按通知参考日期 2026-12-03 推定为 2026年', { exact: true })
        .isVisible()),
  );
  await page.locator('.help-shortcut').click();
  await page.getByRole('heading', { name: '使用说明', exact: true }).waitFor();
  const routeAnimation = await page.locator('.route-view').evaluate((el) => ({
    name: getComputedStyle(el).animationName,
    duration: getComputedStyle(el).animationDuration,
  }));
  check(
    '页面切换启用淡入过渡',
    routeAnimation.name === 'surface-reveal' && parseFloat(routeAnimation.duration) > 0,
  );
  const item = page.locator('.help-disclosure').first();
  const summary = item.locator('summary');
  const closed = await item.evaluate((el) => el.getBoundingClientRect().height);
  await summary.click();
  const opening = await item.evaluate(async (el) => {
    const heights = [],
      start = performance.now();
    while (performance.now() - start < 350) {
      await new Promise(requestAnimationFrame);
      heights.push(el.getBoundingClientRect().height);
    }
    return heights;
  });
  const opened = await item.evaluate((el) => el.getBoundingClientRect().height);
  check(
    '问答展开高度经过中间状态',
    opening.some((height) => height > closed + 1 && height < opened - 1),
  );
  await summary.click();
  const closing = await item.evaluate(async (el) => {
    const heights = [],
      start = performance.now();
    while (performance.now() - start < 350) {
      await new Promise(requestAnimationFrame);
      heights.push(el.getBoundingClientRect().height);
    }
    return heights;
  });
  check(
    '问答收起也有高度过渡',
    closing.some((height) => height > closed + 1 && height < opened - 1),
  );
  await page.screenshot({ path: '.qa/third-round/help-1440.png', fullPage: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  check(
    '减少动态效果设置受尊重',
    await page
      .locator('.route-view')
      .evaluate((el) => getComputedStyle(el).animationName === 'none'),
  );
  await page.goto(`${url}/inbox?notice=${notice.id}`);
  await page.getByRole('button', { name: '确认并创建活动', exact: true }).click();
  await page.waitForURL(/\/activities\//);
  const activity = db.all('activities').find((a) => a.noticeId === notice.id);
  check(
    '复测B确认后生成三个带原文动作的任务',
    ['作文提交', '上台讲', '提前入场'].every((name) =>
      db.all('tasks').some((t) => t.activityId === activity.id && t.title.startsWith(name + '：')),
    ),
  );
  for (const [table, record] of original) assert.deepEqual(db.get(table, record.id), record);
  check('原有三条归档通知及活动未变', true);
  check('真实空间未被演示复测改动', JSON.stringify(runtime.stores.real.dump()) === realBefore);
  check('无浏览器脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/third-round-browser-verification.json',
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
  assert.ok(root.includes('fragment-third-round-'));
  rmSync(root, { recursive: true, force: true });
}
