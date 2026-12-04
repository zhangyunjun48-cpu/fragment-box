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

const root = mkdtempSync(join(tmpdir(), 'fragment-inbox-browser-'));
const runtime = createApp(root),
  db = runtime.stores.demo;
seedDemo(db);
const matched = saveNotice(db, {
  title: '本院参与对象通知',
  content: '参与对象：软件学院2024级本科生。\n报名截止：2026年12月20日。',
});
const mismatch = saveNotice(db, {
  title: '硕士研究生专属通知',
  content: '面向：硕士研究生。\n报名截止：2026年12月21日。',
});
const cleanup = Array.from({ length: 4 }, (_, i) =>
  saveNotice(db, {
    title: `快捷清理${i + 1}`,
    content: '面向教职工。这是一篇可恢复的清理通知。',
    url: `https://example.edu/info/1000/900${i}.htm`,
  }),
);
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
let mutations = 0;
const server = createServer((req, res) => {
  if (basePath && !req.url.startsWith(basePath + '/')) return res.writeHead(404).end();
  req.url = req.url.slice(basePath.length);
  if (req.method === 'POST' && ['/api/notices/trash', '/api/notices/restore'].includes(req.url))
    mutations++;
  runtime.app(req, res);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}${basePath}`;
const channel =
  process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium');
const browser = await chromium.launch({
  headless: true,
  ...(channel === 'chromium' ? {} : { channel }),
});
const checks = [],
  errors = [];
mkdirSync('.qa/inbox', { recursive: true });
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const row = (page, id) => page.locator(`[data-notice-id="${id}"]`);
async function init(context) {
  await context.addInitScript(() => {
    localStorage.setItem('fragment-workspace', 'demo');
    localStorage.setItem('fragment-tour-v1', 'completed');
    sessionStorage.setItem('fragment-intro', '1');
  });
}
try {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 },
  });
  await init(context);
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/settings?tab=identity');
  await page.getByLabel('身份类别', { exact: true }).selectOption('student');
  await page.getByLabel('学历层次', { exact: true }).selectOption('undergraduate');
  await page.getByLabel('学院', { exact: true }).fill('软件学院');
  await page.getByLabel('专业', { exact: true }).fill('软件工程');
  await page.getByLabel('入学年份', { exact: true }).fill('2024');
  await page.getByLabel('毕业年份', { exact: true }).fill('2028');
  await page.getByLabel('校区', { exact: true }).fill('青岛校区');
  await page.getByLabel('特殊身份标签', { exact: true }).fill('团员');
  await click(page, '保存参与身份');
  await page.getByText('身份已保存，对象判断已更新', { exact: true }).waitFor();
  check(
    '身份配置可保存且演示空间独立',
    db.setting('audienceProfile') && !runtime.stores.real.setting('audienceProfile'),
  );
  await page.getByLabel('专业', { exact: true }).fill('尚未保存的草稿专业');
  const currentProfile = JSON.parse(db.setting('audienceProfile'));
  const concurrent = await context.request.put(url + '/api/audience-profile', {
    headers: { 'x-fragment-workspace': 'demo' },
    data: currentProfile,
  });
  assert.ok(concurrent.ok());
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('button', { name: '载入最新配置', exact: true }).waitFor();
  check(
    '身份并发修改时保留未保存草稿',
    (await page.getByLabel('专业', { exact: true }).inputValue()) === '尚未保存的草稿专业',
  );
  check(
    '身份版本冲突时禁止覆盖保存',
    await page.getByRole('button', { name: '保存参与身份', exact: true }).isDisabled(),
  );
  await click(page, '载入最新配置');
  check(
    '可主动载入最新身份配置',
    (await page.getByLabel('专业', { exact: true }).inputValue()) === '软件工程',
  );
  await page.goto(url + '/inbox?notice=' + mismatch.id);
  await page.locator('.audience-decision.unmatched').waitFor();
  check('不匹配通知仍在待核对', db.get('notices', mismatch.id).readingStatus === 'pending');
  check(
    '不匹配默认阻止建立活动',
    await page.getByRole('button', { name: '确认并创建活动', exact: true }).isDisabled(),
  );
  await page.locator('.audience-evidence').first().click();
  await page.locator('#evidence-highlight').waitFor();
  check(
    '对象判断可定位原文',
    (await page.locator('#evidence-highlight').textContent()).includes('硕士研究生'),
  );
  await page
    .getByRole('group', { name: '是否作为活动' })
    .getByRole('button', { name: '仍需参与', exact: true })
    .click();
  await page.locator('.audience-decision.matched').waitFor();
  check(
    '人工仍需参与后可核对建立',
    await page.getByRole('button', { name: '确认并创建活动', exact: true }).isEnabled(),
  );
  await click(page, '确认并创建活动');
  await page.waitForURL('**/activities/**');
  check(
    '活动只在人工确认后生成',
    db.all('activities').some((a) => a.noticeId === mismatch.id),
  );
  await page.goto(url + '/inbox?status=all');
  check(
    '已建立活动的通知禁止行内删除',
    await row(page, mismatch.id)
      .getByRole('button', { name: '删除通知：' + mismatch.title, exact: true })
      .isDisabled(),
  );
  await page.getByLabel('筛选面向对象', { exact: true }).selectOption('unmatched');
  await row(page, cleanup[0].id).waitFor();
  check('可筛选明确不匹配的通知', (await row(page, matched.id).count()) === 0);
  await page.getByLabel('筛选面向对象', { exact: true }).selectOption('');

  let beforeMutations = mutations;
  await row(page, cleanup[0].id)
    .getByRole('button', { name: '删除通知：' + cleanup[0].title, exact: true })
    .dblclick();
  await page.locator('.undo-notice').waitFor();
  await row(page, cleanup[0].id).waitFor({ state: 'detached' });
  check('桌面行内删除可响应且重复点击只提交一次', mutations === beforeMutations + 1);
  await page.locator('.undo-notice').getByRole('button', { name: '撤销', exact: true }).click();
  await row(page, cleanup[0].id).waitFor();
  check('删除可撤销并恢复列表', !db.get('notices', cleanup[0].id).deletedAt);
  await row(page, cleanup[0].id).locator('.notice-card').focus();
  await page.keyboard.press('Delete');
  await row(page, cleanup[0].id).waitFor({ state: 'detached' });
  check('列表焦点支持 Delete 快捷键', Boolean(db.get('notices', cleanup[0].id).deletedAt));
  await page.getByLabel('在收件箱中搜索', { exact: true }).fill('快捷清理2');
  await row(page, cleanup[1].id).waitFor();
  await page.keyboard.press('Delete');
  check('输入框中的 Delete 不会删除通知', !db.get('notices', cleanup[1].id).deletedAt);
  await page.getByLabel('在收件箱中搜索', { exact: true }).fill('');
  await page.getByLabel('选择通知：' + cleanup[1].title, { exact: true }).check();
  await page.getByLabel('选择通知：' + cleanup[2].title, { exact: true }).check();
  await click(page, '删除所选 2');
  await row(page, cleanup[1].id).waitFor({ state: 'detached' });
  check(
    '桌面多选批量移入回收站',
    cleanup.slice(0, 3).every((n) => db.get('notices', n.id).deletedAt),
  );
  await page.goto(url + '/inbox?view=trash');
  await page.getByRole('heading', { name: '回收站', exact: true }).waitFor();
  await page.getByLabel('全选当前可操作通知', { exact: true }).check();
  await click(page, '恢复所选 3');
  await page.getByText('回收站为空。', { exact: true }).waitFor();
  check(
    '回收站批量恢复且不建立额外活动',
    cleanup.slice(0, 3).every((n) => !db.get('notices', n.id).deletedAt) &&
      db.all('activities').length === 2,
  );

  await page.goto(url + '/inbox?status=all');
  await page.route('**/api/notices/trash', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: '隔离验收：删除暂不可用' }),
    }),
  );
  await row(page, cleanup[0].id)
    .getByRole('button', { name: '删除通知：' + cleanup[0].title, exact: true })
    .click();
  await page.getByText('隔离验收：删除暂不可用', { exact: true }).waitFor();
  check(
    '删除失败保留原通知并明确报错',
    (await row(page, cleanup[0].id).isVisible()) && !db.get('notices', cleanup[0].id).deletedAt,
  );
  await page.unroute('**/api/notices/trash');

  await page.goto(url + '/inbox?status=all&notice=' + cleanup[1].id);
  await click(page, '删除此通知');
  await page.waitForURL('**notice=' + cleanup[0].id);
  await page.locator('.reader-heading h2').getByText(cleanup[0].title, { exact: true }).waitFor();
  check(
    '删除正在阅读的通知后定位下一条',
    (await page.locator('.reader-heading h2').textContent()) === cleanup[0].title,
  );
  await page.locator('.undo-notice').getByRole('button', { name: '撤销', exact: true }).click();
  await row(page, cleanup[1].id).waitFor();
  await page.clock.install();
  await row(page, cleanup[3].id)
    .getByRole('button', { name: '删除通知：' + cleanup[3].title, exact: true })
    .click();
  await page.locator('.undo-notice').waitFor();
  await page.clock.fastForward(10_050);
  await page.locator('.undo-notice').waitFor({ state: 'detached' });
  check('撤销提示十秒后消失，通知仍在回收站', Boolean(db.get('notices', cleanup[3].id).deletedAt));
  await click(page, '收集通知');
  const collector = page.getByRole('dialog', { name: '收集通知', exact: true });
  await collector.getByRole('button', { name: '网页链接', exact: true }).click();
  await collector.getByLabel('网页链接', { exact: true }).fill(cleanup[3].url);
  await collector.getByRole('button', { name: '保存并核对', exact: true }).click();
  await collector.getByRole('button', { name: '前往回收站恢复', exact: true }).waitFor();
  check(
    '重复收集已删除链接时引导恢复，不提供覆盖',
    (await collector.getByRole('button', { name: '确认更新正文', exact: true }).count()) === 0,
  );
  await collector.getByRole('button', { name: '前往回收站恢复', exact: true }).click();
  await page.waitForURL('**view=trash&notice=' + cleanup[3].id);
  check('重复链接可直接定位回收站通知', (await row(page, cleanup[3].id).count()) === 1);
  await row(page, cleanup[3].id)
    .getByRole('button', { name: '恢复通知：' + cleanup[3].title, exact: true })
    .click();
  await page.getByText('回收站为空。', { exact: true }).waitFor();

  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await init(mobile);
  const phone = await mobile.newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await phone.goto(url + '/inbox?status=all');
  const client = await mobile.newCDPSession(phone);
  async function swipe(id, dx, dy) {
    const surface = row(phone, id).locator('.notice-row-surface');
    await surface.scrollIntoViewIfNeeded();
    const box = await surface.boundingBox(),
      x = box.x + Math.min(270, box.width - 35),
      y = box.y + Math.min(box.height / 2, 45);
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1 }],
    });
    for (let i = 1; i <= 6; i++)
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x + (dx * i) / 6, y: y + (dy * i) / 6, id: 1 }],
      });
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  beforeMutations = mutations;
  await swipe(cleanup[0].id, -20, 0);
  check(
    '短距离横滑自动收回且不打开正文',
    (await phone.locator('.notice-row.swipe-open').count()) === 0 &&
      (await phone
        .getByRole('button', { name: '通知列表', exact: true })
        .getAttribute('aria-pressed')) === 'true',
  );
  await swipe(cleanup[0].id, -110, 0);
  await row(phone, cleanup[0].id).locator('.swipe-delete').waitFor({ state: 'visible' });
  check(
    '真实触摸左滑露出操作区',
    await row(phone, cleanup[0].id).evaluate((el) => el.classList.contains('swipe-open')),
  );
  check(
    '滑动本身不删除也不打开原文',
    mutations === beforeMutations &&
      (await phone
        .getByRole('button', { name: '通知列表', exact: true })
        .getAttribute('aria-pressed')) === 'true',
  );
  await swipe(cleanup[1].id, -100, 0);
  check(
    '同一时间仅展开一条',
    (await phone.locator('.notice-row.swipe-open').count()) === 1 &&
      (await row(phone, cleanup[0].id).evaluate((el) => !el.classList.contains('swipe-open'))),
  );
  await row(phone, cleanup[1].id)
    .getByRole('button', { name: '滑动删除通知：' + cleanup[1].title, exact: true })
    .click();
  await row(phone, cleanup[1].id).waitFor({ state: 'detached' });
  check('手机点击露出的删除按钮后移入回收站', Boolean(db.get('notices', cleanup[1].id).deletedAt));
  await phone.locator('.undo-notice').getByRole('button', { name: '撤销', exact: true }).click();
  await row(phone, cleanup[1].id).waitFor();
  await swipe(cleanup[0].id, -18, 95);
  check(
    '竖向触摸不会删除或展开通知',
    !db.get('notices', cleanup[0].id).deletedAt &&
      (await phone.locator('.notice-row.swipe-open').count()) === 0,
  );
  await click(phone, '多选');
  await phone.getByLabel('选择通知：' + cleanup[2].title, { exact: true }).check();
  await click(phone, '删除所选 1');
  await row(phone, cleanup[2].id).waitFor({ state: 'detached' });
  check('手机也支持多选清理', Boolean(db.get('notices', cleanup[2].id).deletedAt));
  await phone.goto(url + '/inbox?view=trash');
  await row(phone, cleanup[2].id)
    .getByRole('button', { name: '恢复通知：' + cleanup[2].title, exact: true })
    .click();
  await page.goto(url + '/inbox?status=all');
  await row(page, cleanup[2].id).waitFor();
  check('手机恢复在桌面重新读取后可见', !db.get('notices', cleanup[2].id).deletedAt);

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    for (const [name, path] of [
      ['identity', '/settings?tab=identity'],
      ['inbox', '/inbox?status=all'],
      ['audience', '/inbox?notice=' + matched.id],
      ['trash', '/inbox?view=trash'],
    ]) {
      await page.goto(url + path);
      await page.locator('h1').waitFor();
      if (width === 390 && name === 'audience') await click(page, '提取核对');
      check(
        `${width}px ${name} 无横向溢出`,
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
      await page.screenshot({ path: `.qa/inbox/${name}-${width}.png`, fullPage: true });
    }
  }
  check(
    '个人空间未被演示测试修改',
    runtime.stores.real.all('notices').length === 0 &&
      !runtime.stores.real.setting('audienceProfile'),
  );
  check('浏览器无脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/inbox-verification.json',
    JSON.stringify(
      { at: new Date().toISOString(), passed: checks.length, checks, errors },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors, screenshots: '.qa/inbox/' }));
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  runtime.close();
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(root.includes('fragment-inbox-browser-'));
  rmSync(root, { recursive: true, force: true });
}
