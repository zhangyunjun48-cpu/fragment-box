import { prepareBrowserIdentities } from './browser-fixtures.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../dist-server/server/app.js';

const root = mkdtempSync(join(tmpdir(), 'fragment-browser-'));
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
const apiRoot = basePath + '/api';
const runtime = createApp(root),
  server = createServer((req, res) => {
    if (basePath && !req.url.startsWith(basePath + '/')) {
      res.writeHead(404).end();
      return;
    }
    req.url = req.url.slice(basePath.length);
    runtime.app(req, res);
  }).listen(0, '127.0.0.1');
prepareBrowserIdentities(runtime);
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
mkdirSync('.qa', { recursive: true });
function check(name, value) {
  assert.ok(value, name);
  checks.push(name);
}
async function state(page) {
  return page.evaluate(async (apiRoot) => {
    const r = await fetch(apiRoot + '/state', {
      headers: { 'x-fragment-workspace': localStorage.getItem('fragment-workspace') || 'real' },
    });
    return r.json();
  }, apiRoot);
}
async function click(page, name) {
  await page.getByRole('button', { name, exact: true }).click();
}
async function waitText(page, text) {
  await page.getByText(text, { exact: true }).first().waitFor();
}
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  const page = await context.newPage();
  await context.addInitScript(() => localStorage.setItem('fragment-tour-v1', 'completed'));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + '/');
  await page.getByRole('heading', { name: '今日行动', exact: true }).waitFor();
  check('个人空间首次使用为空', (await state(page)).notices.length === 0);
  await click(page, '收集通知');
  await page.getByLabel('标题（可选）', { exact: true }).fill('浏览器流程验收通知');
  await page
    .getByLabel('通知正文', { exact: true })
    .fill(
      '参与对象：全体在校本科生。\n报名截止：2026年11月20日\n作品提交：2026年11月25日 17:30\n活动开始：2026年11月28日\n提交材料：报名表、作品文件。\n地点：软件学院报告厅。',
    );
  await click(page, '保存并核对');
  await page.waitForURL(/\/inbox\?notice=/);
  check(
    '收件箱显示多个日期候选',
    (await state(page)).extractions.filter((c) => c.date).length === 3,
  );
  await page.getByRole('button', { name: '定位原文', exact: true }).first().click();
  check('点击依据可定位原文', await page.locator('#evidence-highlight').isVisible());
  await page
    .getByRole('button', { name: /2026年|11月20日/ })
    .first()
    .click()
    .catch(async () => page.locator('.candidate-value').first().click());
  // The first candidate editor may target any candidate; keep its original value and save.
  await page.getByRole('dialog').waitFor();
  await click(page, '保存修改');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await click(page, '确认并创建活动');
  await page.waitForURL(/\/activities\/[^/?]+$/);
  const activityUrl = page.url();
  check('确认后创建真实活动与任务', (await state(page)).tasks.length === 3);
  const material = page.getByRole('row').filter({ has: page.getByText('报名表', { exact: true }) });
  await material.getByRole('button', { name: '上传', exact: true }).click();
  await page.getByRole('dialog').waitFor();
  await page.locator('dialog input[type=file]').setInputFiles({
    name: '报名表.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('浏览器测试报名表'),
  });
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  check(
    '上传后材料状态仍由用户核对',
    !(await state(page)).requirements.find((r) => r.name === '报名表').ready,
  );
  await material.getByRole('button', { name: '标记已准备：报名表', exact: true }).click();
  await page.waitForFunction(async (apiRoot) => {
    const d = await (await fetch(apiRoot + '/state')).json();
    return d.requirements.find((r) => r.name === '报名表')?.ready;
  }, apiRoot);
  check(
    '材料准备圆环随记录更新',
    (await state(page)).requirements.filter((r) => r.ready).length === 1,
  );
  await click(page, '记录提交');
  await page
    .getByLabel('说明', { exact: true })
    .fill('浏览器验收：已在学校平台提交，回执编号 TEST-2026');
  await click(page, '保存提交记录');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await click(page, '已提交');
  await page.waitForFunction(async (apiRoot) => {
    const d = await (await fetch(apiRoot + '/state')).json();
    return d.activities[0]?.stage === 'submitted';
  }, apiRoot);
  await click(page, '已归档');
  await page.waitForFunction(async (apiRoot) => {
    const d = await (await fetch(apiRoot + '/state')).json();
    return d.activities[0]?.stage === 'archived';
  }, apiRoot);
  check(
    '记录提交并归档后仍保留独立任务',
    (await state(page)).tasks.every((t) => t.status === 'todo'),
  );
  await page.goto(url + '/library');
  await waitText(page, '报名表.txt');
  check('成果库能找到附件与回执', (await state(page)).evidence.length === 2);
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: '下载', exact: true }).first().click();
  const dl = await downloaded;
  check('成果文件可实际下载', dl.suggestedFilename() === '报名表.txt');
  await page.goto(url + '/calendar');
  await page.getByRole('heading', { name: '日历', exact: true }).waitFor();
  const icsDownload = page.waitForEvent('download');
  await click(page, '导出全部 ICS');
  check('日历能导出 ICS', (await icsDownload).suggestedFilename() === 'fragment-box.ics');
  await page.goto(url + '/settings?tab=backup');
  const backupDownload = page.waitForEvent('download');
  await click(page, '导出完整备份');
  const backup = await backupDownload;
  await backup.saveAs('.qa/browser-backup.zip');
  check('完整备份可下载', backup.suggestedFilename().endsWith('.zip'));
  await page
    .getByLabel('选择碎片匣 ZIP 备份', { exact: true })
    .setInputFiles('.qa/browser-backup.zip');
  await page.getByText('覆盖范围', { exact: true }).waitFor();
  check(
    '恢复前显示覆盖范围',
    await page.getByRole('button', { name: '确认覆盖并恢复', exact: true }).isVisible(),
  );
  await click(page, '确认覆盖并恢复');
  await page.getByRole('dialog', { name: /恢复备份到/ }).waitFor();
  await click(page, '覆盖并恢复');
  await page.getByRole('button', { name: '下载恢复前快照', exact: true }).waitFor();
  check('浏览器中完整恢复并生成快照', (await state(page)).evidence.length === 2);
  await page.goto(url + '/inbox?q=本科生');
  await page.getByRole('heading', { name: '收件箱', exact: true }).waitFor();
  await page.waitForTimeout(400);
  check('全文关键词能找回通知', (await page.locator('.notice-card').count()) === 1);
  await page.goto(url + '/');
  await page.getByRole('heading', { name: '今日行动', exact: true }).waitFor();
  await page.getByRole('button', { name: '个人数据', exact: false }).click();
  await page.getByRole('heading', { name: '今日行动', exact: true }).waitFor();
  await page.waitForFunction(() =>
    document.querySelector('.space-badge')?.textContent.includes('演示数据'),
  );
  await page.getByRole('button', { name: '导入演示样例', exact: true }).click();
  await page.waitForFunction(async (apiRoot) => {
    const d = await (
      await fetch(apiRoot + '/state', { headers: { 'x-fragment-workspace': 'demo' } })
    ).json();
    return d.notices.length === 10;
  }, apiRoot);
  await page.waitForTimeout(400);
  check('演示空间独立导入10条仿真通知', (await state(page)).notices.length === 10);
  const demo = await state(page),
    main = demo.activities[0];
  await page.getByLabel('快速收集通知正文', { exact: true }).fill('https://example.edu/notice');
  await click(page, '继续收集通知');
  check(
    '快捷收集自动识别网页链接',
    (await page.getByLabel('网页链接', { exact: true }).inputValue()) ===
      'https://example.edu/notice',
  );
  await click(page, '关闭弹窗');
  await page.goto(url + '/statistics');
  await page.getByRole('button', { name: '未完成任务', exact: false }).click();
  await page.getByRole('heading', { name: /^未完成任务 · / }).waitFor();
  check(
    '统计待办进入对应任务筛选',
    await page
      .getByRole('heading', {
        name: `未完成任务 · ${demo.tasks.filter((t) => t.status === 'todo').length}`,
        exact: true,
      })
      .isVisible(),
  );
  await page.goto(url + '/statistics');
  await page.getByRole('button', { name: '竞赛科创', exact: false }).click();
  check(
    '统计分类进入全部通知的对应分类',
    (await page.getByLabel('筛选分类').inputValue()) === '竞赛科创' &&
      (await page.locator('.notice-card').count()) ===
        demo.notices.filter((n) => n.category === '竞赛科创').length,
  );
  await page.goto(url + '/activities?view=missing');
  await page.getByRole('heading', { name: /^待补材料 · / }).waitFor();
  check(
    '材料缺口筛选数量与实际要求一致',
    await page
      .getByRole('heading', {
        name: `待补材料 · ${demo.requirements.filter((r) => r.applicable && r.kind !== 'optional' && !r.ready).length}`,
        exact: true,
      })
      .isVisible(),
  );
  const routes = [
    ['home', '/'],
    ['inbox', '/inbox'],
    ['materials', `/activities/${main.id}`],
    ['calendar', '/calendar'],
    ['library', '/library'],
    ['statistics', '/statistics'],
    ['settings', '/settings'],
  ];
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({
      width,
      height: width === 1440 ? 900 : width === 768 ? 1024 : 844,
    });
    for (const [name, path] of routes) {
      await page.goto(url + path);
      await page.locator('main h1').waitFor();
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      );
      check(`${width}px ${name} 无页面横向溢出`, !overflow);
      await page.screenshot({ path: `.qa/${name}-${width}.png`, fullPage: true });
    }
    if (width === 390) {
      await click(page, '打开导航');
      check('手机导航可展开', await page.locator('.sidebar.open').isVisible());
      await page.getByRole('link', { name: '收件箱', exact: false }).first().click();
      await page.getByRole('button', { name: '通知列表', exact: true }).click();
      await page.locator('.notice-card').first().click();
      check('手机列表进入纯净阅读', await page.locator('.reader-pane').isVisible());
      await click(page, '提取核对');
      check('手机可以核对提取结果', await page.locator('.verify-pane').isVisible());
    }
  }
  const intro = await context.newPage();
  await intro.setViewportSize({ width: 390, height: 844 });
  await intro.emulateMedia({ reducedMotion: 'no-preference' });
  await intro.addInitScript(() => sessionStorage.removeItem('fragment-intro'));
  await intro.goto(url + '/');
  await intro.locator('.brand-loader').waitFor();
  check(
    '载入先显示跳动的代码字符',
    /[<>{}/01_\[\]]/.test(await intro.locator('.loading-wordmark').textContent()),
  );
  await intro.waitForTimeout(1200);
  check(
    '代码字符最终变成 fragment-box',
    (await intro.locator('.loading-wordmark').textContent()) === 'fragment-box',
  );
  await intro.screenshot({ path: '.qa/loading-mobile.png' });
  await click(intro, '跳过');
  await intro.locator('.brand-loader').waitFor({ state: 'hidden' });
  check('载入层可跳过', true);
  check('浏览器无脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/browser-verification.json',
    JSON.stringify(
      { at: new Date().toISOString(), passed: checks.length, checks, errors },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors, screenshots: '.qa/' }, null, 2));
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  runtime.close();
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(root.includes('fragment-browser-'));
  rmSync(root, { recursive: true, force: true });
}
