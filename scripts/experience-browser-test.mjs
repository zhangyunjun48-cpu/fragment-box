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

const root = mkdtempSync(join(tmpdir(), 'fragment-experience-'));
const runtime = createApp(root);
seedDemo(runtime.stores.demo);
prepareBrowserIdentities(runtime);
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
const server = createServer((req, res) => {
  if (basePath && !req.url.startsWith(basePath + '/')) return res.writeHead(404).end();
  req.url = req.url.slice(basePath.length);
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
mkdirSync('.qa/experience', { recursive: true });
const check = (name, value) => {
  assert.ok(value, name);
  checks.push(name);
};
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
const tour = (page) => page.getByRole('dialog', { name: '三步开始使用碎片匣', exact: true });
const before = JSON.stringify([runtime.stores.real.dump(), runtime.stores.demo.dump()]);
try {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/');
  await tour(page).getByRole('heading', { name: '收集一篇通知', exact: true }).waitFor();
  check('首次打开自动显示第一步', await tour(page).isVisible());
  check('减少动态效果时直接进入引导', (await page.locator('.brand-loader').count()) === 0);
  await click(page, '跳过引导');
  await page.reload();
  await page.getByRole('heading', { name: '今日行动', exact: true }).waitFor();
  check('跳过后刷新不再弹出', (await tour(page).count()) === 0);
  check(
    '跳过偏好持久保存',
    (await page.evaluate(() => localStorage.getItem('fragment-tour-v1'))) === 'skipped',
  );
  await page.goto(url + '/settings');
  await click(page, '重新打开引导');
  check('设置入口可以重开引导', await tour(page).isVisible());
  await click(page, '下一步');
  await tour(page).getByRole('heading', { name: '核对时间与材料', exact: true }).waitFor();
  await click(page, '上一步');
  await tour(page).getByRole('heading', { name: '收集一篇通知', exact: true }).waitFor();
  check('支持后退查看前一步', true);
  await click(page, '下一步');
  await click(page, '跳过引导');
  check('第二步可跳过', (await tour(page).count()) === 0);
  await page.locator('.help-shortcut').click();
  await page.getByRole('heading', { name: '使用说明', exact: true }).waitFor();
  await click(page, '重新打开引导');
  await click(page, '下一步');
  await click(page, '下一步');
  await tour(page).getByRole('heading', { name: '去活动工作台处理', exact: true }).waitFor();
  await click(page, '跳过引导');
  check('第三步可跳过', (await tour(page).count()) === 0);
  await click(page, '重新打开引导');
  await click(page, '下一步');
  await click(page, '下一步');
  await click(page, '开始使用');
  check(
    '完整引导可完成并记住',
    (await page.evaluate(() => localStorage.getItem('fragment-tour-v1'))) === 'completed',
  );
  await click(page, '重新打开引导');
  await page.keyboard.press('Escape');
  check('Escape 可关闭引导', (await tour(page).count()) === 0);
  check(
    '引导不创建或修改任何业务数据',
    before === JSON.stringify([runtime.stores.real.dump(), runtime.stores.demo.dump()]),
  );
  check(
    '使用说明解释上传与标记两步',
    await page.getByRole('heading', { name: '材料准备的两步', exact: true }).isVisible(),
  );

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(url + '/help');
    await page.locator('.help-disclosure summary').first().click();
    await page.locator('.help-disclosure[open] .help-answer').first().waitFor({ state: 'visible' });
    check(
      `${width}px 减少动态效果禁用展开动画`,
      await page
        .locator('.help-disclosure')
        .first()
        .evaluate((el) => getComputedStyle(el, '::details-content').transitionDuration === '0s'),
    );
    check(
      `${width}px 使用说明可展开`,
      await page.locator('.help-disclosure[open] .help-answer').first().isVisible(),
    );
    check(
      `${width}px 帮助无横向溢出`,
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/experience/help-${width}.png`, fullPage: true });
    await click(page, '重新打开引导');
    check(
      `${width}px 引导无横向溢出`,
      await tour(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    for (let i = 0; i < 3; i++) {
      await page.screenshot({ path: `.qa/experience/tour-${width}-${i + 1}.png`, fullPage: true });
      if (i < 2) await click(page, '下一步');
    }
    // Keyboard traversal must remain inside the native modal.
    await page.keyboard.press('Tab');
    check(
      `${width}px 引导焦点留在弹窗`,
      await tour(page).evaluate((el) => el.contains(document.activeElement)),
    );
    await click(page, '开始使用');
  }
  await page.evaluate(() => localStorage.setItem('fragment-workspace', 'demo'));
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(url + '/');
    await page.getByRole('img', { name: '材料已准备 3 项，共 5 项', exact: true }).waitFor();
    check(`${width}px 首页数据圆环正常`, true);
    check(
      `${width}px 首页无横向溢出`,
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/experience/home-${width}.png`, fullPage: true });
    check(
      `${width}px 减少动态效果禁用页面动画`,
      (await page.locator('.route-view').evaluate((el) => getComputedStyle(el).animationName)) ===
        'none',
    );
  }
  await page.route('**/product-logo.png', (route) => route.abort());
  await page.reload();
  await page.locator('.mobile-brand .logo-fallback').waitFor();
  check('图片加载失败显示图标占位', await page.locator('.mobile-brand .logo-fallback').isVisible());
  await page.unroute('**/product-logo.png');
  await page.reload();
  await page.locator('.mobile-brand img.product-logo').waitFor();
  check(
    '图片按原比例完整显示',
    await page
      .locator('.mobile-brand img.product-logo')
      .evaluate(
        (el) =>
          getComputedStyle(el).objectFit === 'contain' && el.naturalWidth === el.naturalHeight,
      ),
  );

  const activity = runtime.stores.demo.all('activities')[0];
  const requirement = runtime.stores.demo
    .all('requirements')
    .find((r) => r.activityId === activity.id && r.name === '作品说明');
  await page.goto(url + '/activities/' + activity.id);
  const row = page
    .getByRole('row')
    .filter({ has: page.getByText(requirement.name, { exact: true }) });
  await row.getByRole('button', { name: '上传', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '关联材料 · 作品说明', exact: true });
  let releaseUpload;
  const gate = new Promise((r) => {
    releaseUpload = r;
  });
  await page.route('**/api/files', async (route) => {
    await gate;
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: '隔离验收：上传暂不可用' }),
    });
  });
  await dialog.locator('input[type=file]').setInputFiles({
    name: '引导体验测试.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('隔离验收'),
  });
  await dialog.getByRole('status').waitFor();
  check(
    '上传中显示文件名和等待反馈',
    await dialog
      .getByRole('status')
      .textContent()
      .then((t) => t.includes('引导体验测试.txt')),
  );
  await page.keyboard.press('Escape');
  check('上传中不意外关闭弹窗', await dialog.isVisible());
  releaseUpload();
  await dialog.getByRole('alert').waitFor();
  check(
    '上传失败可见并保留重试入口',
    await dialog.getByRole('button', { name: '选择文件上传', exact: true }).isEnabled(),
  );
  await page.unroute('**/api/files');
  await dialog.locator('input[type=file]').setInputFiles({
    name: '引导体验测试.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('隔离验收'),
  });
  await dialog.waitFor({ state: 'hidden' });
  check(
    '上传失败后可重试成功',
    runtime.stores.demo
      .all('evidence')
      .some((e) => e.filename === '引导体验测试.txt' || e.title === '引导体验测试.txt'),
  );
  check('上传不会代替人工标记准备', !runtime.stores.demo.get('requirements', requirement.id).ready);
  await row.getByText('已关联，还需点标记已准备才会算进准备度', { exact: true }).waitFor();
  check('成功后持续提示还需标记已准备', true);

  const animated = await browser.newContext({
    reducedMotion: 'no-preference',
    viewport: { width: 390, height: 844 },
  });
  const first = await animated.newPage();
  first.on('pageerror', (e) => errors.push(e.message));
  await first.goto(url + '/');
  await first.locator('.brand-loader').waitFor();
  check('加载动画期间不叠加引导', (await tour(first).count()) === 0);
  await click(first, '跳过');
  await first.locator('.brand-loader').waitFor({ state: 'hidden' });
  await tour(first).waitFor();
  check('加载动画结束后再出现引导', true);
  await click(first, '跳过引导');
  check(
    '正常设置启用页面切换过渡',
    (await first.locator('.route-view').evaluate((el) => getComputedStyle(el).animationName)) ===
      'surface-reveal',
  );
  check('浏览器无脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/experience-verification.json',
    JSON.stringify(
      { at: new Date().toISOString(), passed: checks.length, checks, errors },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors, screenshots: '.qa/experience/' }));
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  runtime.close();
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(root.includes('fragment-experience-'));
  rmSync(root, { recursive: true, force: true });
}
