import { prepareBrowserIdentities } from './browser-fixtures.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createApp } from '../dist-server/server/app.js';
import { seedDemo } from '../dist-server/server/demo.js';
import { saveNotice } from '../dist-server/server/workflow.js';
import { makeBackup, inspectBackup } from '../dist-server/server/backup.js';

const root = mkdtempSync(join(tmpdir(), 'fragment-freeze-browser-'));
const runtime = createApp(root);
const db = runtime.stores.demo;
seedDemo(db);
prepareBrowserIdentities(runtime);
const main = db.all('activities')[0];
db.update('activities', main.id, { stage: 'submitted' }, main.version);
for (const name of ['归档材料测试', '最新归档零材料测试']) {
  const n = saveNotice(db, {
    title: name,
    content: '这是一条独立的归档验收通知，不改变其他空间。',
  });
  const a = db.create('activities', { noticeId: n.id, title: name, stage: 'archived' });
  if (name === '归档材料测试')
    for (let i = 0; i < 5; i++)
      db.create('requirements', { activityId: a.id, name: `归档材料${i + 1}` });
}
db.create('evidence', {
  activityId: main.id,
  title: '独立留档链接',
  url: 'https://example.edu/reference',
  kind: 'link',
});
const basePath = (process.env.FRAGMENT_BASE_PATH || '/').replace(/\/$/, '');
const apiRoot = basePath + '/api';
let restores = 0,
  deletes = 0;
const server = createServer((req, res) => {
  if (basePath && !req.url.startsWith(basePath + '/')) return res.writeHead(404).end();
  req.url = req.url.slice(basePath.length);
  if (req.url === '/api/backup/restore') restores++;
  if (req.method === 'DELETE' && req.url.startsWith('/api/evidence/')) deletes++;
  runtime.app(req, res);
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const url = origin + basePath;
const channel =
  process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chromium');
const browser = await chromium.launch({
  headless: true,
  ...(channel === 'chromium' ? {} : { channel }),
});
const checks = [],
  errors = [],
  nativeDialogs = [];
mkdirSync('.qa/freeze', { recursive: true });
function check(name, condition) {
  assert.ok(condition, name);
  checks.push(name);
}
const state = () => db.dump();
const ring = (page, count) =>
  page.getByRole('img', { name: `材料已准备 ${count} 项，共 5 项`, exact: true });
const row = (page) =>
  page.getByRole('row').filter({ has: page.getByText('作品说明', { exact: true }) });
const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
try {
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 },
  });
  await context.addInitScript(() => {
    localStorage.setItem('fragment-workspace', 'demo');
    sessionStorage.setItem('fragment-intro', '1');
    localStorage.setItem('fragment-tour-v1', 'completed');
  });
  await context.route(origin + '/**', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'content-security-policy':
          response.headers()['content-security-policy'] +
          '; sandbox allow-scripts allow-same-origin allow-forms allow-downloads',
      },
    });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('dialog', async (dialog) => {
    nativeDialogs.push(dialog.type());
    await dialog.dismiss();
  });
  await page.goto(url + '/');
  await ring(page, 3).waitFor();
  check('首页跳过归档零材料活动，正确显示已提交活动3/5', await ring(page, 3).isVisible());
  await page.goto(url + '/activities/' + main.id);
  await row(page).getByRole('button', { name: '上传', exact: true }).click();
  await page.locator('dialog input[type=file]').setInputFiles({
    name: '冻结验收作品说明.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('测试文件，验证关联、准备度和删除。'),
  });
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await row(page).getByText('已关联，还需点标记已准备才会算进准备度', { exact: true }).waitFor();
  check(
    '上传后明确提示还需标记已准备',
    await row(page).getByRole('button', { name: '标记已准备', exact: true }).isVisible(),
  );
  check(
    '上传只关联文件，不改变准备状态或全量口径',
    state().evidence.length === 5 &&
      state().requirements.filter((r) => r.ready).length === 3 &&
      state().requirements.length === 10,
  );
  const uploaded = state().evidence.find((e) => e.title === '冻结验收作品说明.txt');
  await page.goto(url + '/');
  await ring(page, 3).waitFor();
  check('仅上传后首页仍为3/5', await ring(page, 3).isVisible());
  await page.goto(url + '/activities/' + main.id);
  await row(page).getByRole('button', { name: '标记已准备', exact: true }).click();
  await ring(page, 4).waitFor();
  check(
    '人工标记后活动页4/5、全量统计4/10',
    state().requirements.filter((r) => r.ready).length === 4 && state().requirements.length === 10,
  );
  await page.goto(url + '/');
  await ring(page, 4).waitFor();
  check('人工标记后首页同步4/5', await ring(page, 4).isVisible());
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    check(
      width + 'px 首页无横向溢出',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/freeze/home-${width}.png`, fullPage: true });
  }
  await page.goto(url + '/activities/' + main.id);
  await row(page).getByRole('button', { name: '标记未准备：作品说明', exact: true }).click();
  await ring(page, 3).waitFor();
  await page.goto(url + '/');
  await ring(page, 3).waitFor();
  check(
    '取消准备后首页、活动和全量统计均恢复原值',
    state().requirements.filter((r) => r.ready).length === 3,
  );
  await page.goto(url + '/activities/' + main.id);
  await row(page).getByRole('button', { name: '查看', exact: true }).click();
  await click(page, '删除 冻结验收作品说明.txt');
  const deleteDialog = page.getByRole('dialog', { name: '删除关联证据', exact: true });
  await deleteDialog.waitFor();
  await deleteDialog.getByRole('button', { name: '取消', exact: true }).click();
  check('取消证据删除不发送请求，留档数仍5', deletes === 0 && state().evidence.length === 5);
  let deleteFailure = true;
  await page.route('**/api/evidence/' + uploaded.id, async (route) => {
    if (deleteFailure) {
      deleteFailure = false;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: '模拟删除失败，请重试' }),
      });
    }
    return route.continue();
  });
  await click(page, '删除 冻结验收作品说明.txt');
  await deleteDialog.getByRole('button', { name: '删除证据', exact: true }).click();
  await deleteDialog.getByRole('alert').filter({ hasText: '模拟删除失败' }).waitFor();
  check('删除失败在对话框显示原因并保留证据', state().evidence.length === 5);
  await deleteDialog.getByRole('button', { name: '删除证据', exact: true }).click();
  await deleteDialog.waitFor({ state: 'hidden' });
  check(
    '禁止原生弹窗时删除仍生效，留档数5→4且只执行一次',
    deletes === 1 && state().evidence.length === 4,
  );
  check(
    '关联文件实际删除，准备状态保持人工值',
    !existsSync(join(db.directory, 'files', uploaded.storageName)) &&
      !state().requirements.find((r) => r.id === uploaded.requirementId).ready,
  );
  await page.reload();
  check('删除后刷新仍无测试证据', !state().evidence.some((e) => e.id === uploaded.id));

  const bytes = await makeBackup(db),
    checked = await inspectBackup(bytes);
  const original = db.all('notices')[0];
  db.update('notices', original.id, { title: '备份后修改，恢复后应消失' }, original.version);
  await page.goto(url + '/settings?tab=backup');
  await page
    .getByLabel('选择碎片匣 ZIP 备份', { exact: true })
    .setInputFiles({ name: '冻结验收备份.zip', mimeType: 'application/zip', buffer: bytes });
  await page.getByText('覆盖范围', { exact: true }).waitFor();
  await click(page, '确认覆盖并恢复');
  const restoreDialog = page.getByRole('dialog', { name: '恢复备份到演示空间', exact: true });
  await restoreDialog.waitFor();
  await restoreDialog.getByRole('button', { name: '取消', exact: true }).click();
  check(
    '取消恢复不请求接口，原有差异仍在',
    restores === 0 && db.get('notices', original.id).title !== original.title,
  );
  await click(page, '确认覆盖并恢复');
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    check(
      width + 'px 恢复对话框可操作',
      await restoreDialog.getByRole('button', { name: '覆盖并恢复', exact: true }).isVisible(),
    );
    await page.screenshot({ path: `.qa/freeze/restore-${width}.png`, fullPage: true });
  }
  let restoreFailure = true;
  await page.route('**/api/backup/restore', async (route) => {
    if (restoreFailure) {
      restoreFailure = false;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: '模拟恢复失败，请重试' }),
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
    return route.continue();
  });
  await restoreDialog.getByRole('button', { name: '覆盖并恢复', exact: true }).click();
  await restoreDialog.getByRole('alert').filter({ hasText: '模拟恢复失败' }).waitFor();
  check(
    '恢复失败保留文件、校验结果及重试入口',
    db.get('notices', original.id).title !== original.title,
  );
  await restoreDialog
    .getByRole('button', { name: '覆盖并恢复', exact: true })
    .evaluate((button) => {
      button.click();
      button.click();
    });
  await page.getByRole('button', { name: '下载恢复前快照', exact: true }).waitFor();
  check(
    '原生弹窗被禁时恢复成功，双击只执行一次',
    restores === 1 && db.get('notices', original.id).title === original.title,
  );
  for (const entity of [
    'notices',
    'extractions',
    'activities',
    'tasks',
    'requirements',
    'sources',
  ]) {
    const sort = (rows) => [...rows].sort((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(sort(state()[entity]), sort(checked.data[entity]), entity + ' 恢复内容一致');
  }
  check('七类数据及关联完整恢复', state().evidence.length === checked.data.evidence.length);
  for (const evidence of state().evidence.filter((e) => e.storageName)) {
    const expected = checked.data.evidence.find((e) => e.id === evidence.id);
    assert.deepEqual(
      readFileSync(join(db.directory, 'files', evidence.storageName)),
      checked.files.get(expected.storageName),
    );
  }
  check('恢复的附件逐字节一致', true);
  check(
    '成功后可重新选择同一备份文件',
    (await page.getByLabel('选择碎片匣 ZIP 备份', { exact: true }).inputValue()) === '',
  );
  check('个人空间业务数据未改变', runtime.stores.real.all('notices').length === 0);
  const choiceNotice = saveNotice(db, {
    title: '多活动切换测试',
    content: '独立活动，材料人工核对。',
  });
  const choice = db.create('activities', {
    noticeId: choiceNotice.id,
    title: '另一个进行中活动',
    stage: 'active',
  });
  db.create('requirements', { activityId: choice.id, name: '切换材料' });
  await page.goto(url + '/');
  await page.getByRole('img', { name: '材料已准备 0 项，共 1 项', exact: true }).waitFor();
  await page.getByLabel('查看材料进度的活动', { exact: true }).selectOption(main.id);
  await ring(page, 3).waitFor();
  await page.reload();
  await ring(page, 3).waitFor();
  check('多活动可切换，刷新后保留所选材料活动', await ring(page, 3).isVisible());
  const latestMain = db.get('activities', main.id),
    latestChoice = db.get('activities', choice.id);
  db.update('activities', latestMain.id, { stage: 'archived' }, latestMain.version);
  db.update('activities', latestChoice.id, { stage: 'archived' }, latestChoice.version);
  await page.reload();
  await page
    .getByText('暂无未归档且包含必交材料的活动。核对通知后，可在活动工作台添加材料。', {
      exact: true,
    })
    .waitFor();
  check(
    '无符合条件活动时显示空态而非0/0',
    (await page.locator('.material-summary .progress-ring').count()) === 0,
  );
  const n = saveNotice(db, {
    title: '识别核对验收',
    publishedAt: '2026-11-18',
    content: '11月10日已发说明，请于本周五晚上9点提交报名表、发票。会议在软件园校区报告厅举行。',
  });
  await page.goto(url + '/inbox?notice=' + n.id);
  await click(page, '提取核对');
  await page.locator('.candidate').filter({ hasText: '历史提及' }).waitFor();
  check(
    '历史候选默认未勾选',
    !(await page
      .locator('.candidate')
      .filter({ hasText: '历史提及' })
      .getByRole('checkbox')
      .isChecked()),
  );
  check(
    '核对页说明相对日期依据',
    await page.getByText(/按通知参考日期 2026-11-18 推断/).isVisible(),
  );
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.goto(url + '/inbox?notice=' + n.id);
    await page.getByRole('heading', { name: '收件箱', exact: true }).waitFor();
    if (width === 390) await click(page, '纯净阅读');
    check(
      width + 'px 无Key显示本地要点',
      await page.getByText('本地要点', { exact: true }).isVisible(),
    );
    check(
      width + 'px 核对页无横向溢出',
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    );
    await page.screenshot({ path: `.qa/freeze/inbox-${width}.png`, fullPage: true });
  }
  await click(page, '提取核对');
  await click(page, '确认并创建活动');
  await page.waitForURL(/\/activities\//);
  const created = state().activities.find((a) => a.noticeId === n.id);
  const newTasks = state().tasks.filter((t) => t.activityId === created.id);
  check(
    '默认确认不把历史提及建为任务，真实逾期节点仍保留',
    newTasks.length === 1 &&
      newTasks[0].dueDate === '2026-11-20' &&
      newTasks[0].dueTime === '21:00',
  );
  check('恢复及删除全程未调用原生确认框', nativeDialogs.length === 0);
  check('浏览器无脚本异常', errors.length === 0);
  writeFileSync(
    '.qa/freeze-browser-verification.json',
    JSON.stringify(
      { at: new Date().toISOString(), passed: checks.length, checks, errors, nativeDialogs },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: checks.length, errors, nativeDialogs }));
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  runtime.close();
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  assert.ok(root.includes('fragment-freeze-browser-'));
  rmSync(root, { recursive: true, force: true });
}
