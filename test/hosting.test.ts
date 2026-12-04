import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from '../server/app.js';

test('部署复用主站会话：站长与指定账号可使用及恢复备份，其他账号和失效会话拒绝访问', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'fragment-hosting-'));
  const museId = '00000000-0000-4000-8000-000000000001';
  let receivedCookie = '';
  const auth = http.createServer((req, res) => {
    receivedCookie = req.headers.cookie || '';
    if (receivedCookie === 'class_session=owner')
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"role":"owner"}');
    else if (receivedCookie === 'class_session=muse')
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: museId, role: 'admin' }));
    else if (['class_session=other-admin', 'class_session=name-impostor'].includes(receivedCookie))
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'another-id', name: '演示管理员', role: 'admin' }));
    else if (receivedCookie === 'class_session=member')
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"role":"member"}');
    else if (receivedCookie === 'class_session=outage') res.writeHead(500).end();
    else if (receivedCookie === 'class_session=malformed') res.writeHead(200).end('invalid');
    else res.writeHead(401).end();
  }).listen(0, '127.0.0.1');
  await once(auth, 'listening');
  const runtime = createApp(root, {
    serveWeb: false,
    publicOrigin: 'https://sduclass11.cn',
    classHubAuthUrl: `http://127.0.0.1:${(auth.address() as any).port}/api/me`,
    allowedMemberIds: [museId],
  });
  const server = runtime.app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await Promise.all([server, auth].map((s) => new Promise<void>((r) => s.close(() => r()))));
    runtime.close();
    assert.equal(resolve(root, '..'), resolve(tmpdir()));
    rmSync(root, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await fetch(url + '/api/health')).status, 200);
  for (const path of ['/api/state', '/api/backup', '/api/calendar.ics', '/api/files/any']) {
    assert.equal((await fetch(url + path)).status, 401, path);
    assert.equal((await fetch(url + path, { headers: { cookie: 'class_session=member' } })).status, 403, path);
    assert.equal((await fetch(url + path, { headers: { cookie: 'class_session=other-admin' } })).status, 403, path);
    assert.equal((await fetch(url + path, { headers: { cookie: 'class_session=name-impostor' } })).status, 403, path);
  }
  assert.equal((await fetch(url + '/api/demo/import', { method: 'POST' })).status, 401);
  assert.equal((await fetch(url + '/api/state', { headers: { cookie: 'class_session=expired' } })).status, 401);
  const redirect = await fetch(url + '/', { redirect: 'manual' });
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get('location'), 'https://sduclass11.cn/');
  const owner = await fetch(url + '/api/state', { headers: { cookie: 'class_session=owner' } });
  assert.equal(owner.status, 200);
  assert.equal(receivedCookie, 'class_session=owner');
  assert.equal(owner.headers.get('cache-control'), 'no-store');
  assert.equal((await owner.json()).workspace, 'real');
  const museHeaders = { cookie: 'class_session=muse' };
  assert.equal((await fetch(url + '/api/state', { headers: museHeaders })).status, 200);
  assert.equal((await fetch(url + '/api/demo/import', {
    method: 'POST', headers: { ...museHeaders, 'x-fragment-workspace': 'demo' },
  })).status, 200);
  const backup = await fetch(url + '/api/backup', {
    headers: { ...museHeaders, 'x-fragment-workspace': 'demo' },
  });
  assert.equal(backup.status, 200);
  const bytes = await backup.arrayBuffer();
  const inspectForm = new FormData();
  inspectForm.set('file', new Blob([bytes]), 'feedback.zip');
  const inspect = await fetch(url + '/api/backup/inspect', {
    method: 'POST', headers: museHeaders, body: inspectForm,
  });
  assert.equal(inspect.status, 200);
  assert.equal((await inspect.json()).counts.notices, 10);
  const restoreForm = new FormData();
  restoreForm.set('file', new Blob([bytes]), 'feedback.zip');
  restoreForm.set('confirm', 'replace');
  assert.equal((await fetch(url + '/api/backup/restore', {
    method: 'POST', headers: museHeaders, body: restoreForm,
  })).status, 200);
  const restored = await fetch(url + '/api/state', { headers: museHeaders });
  assert.equal((await restored.json()).notices.length, 10);
  for (const cookie of ['class_session=outage', 'class_session=malformed'])
    assert.equal((await fetch(url + '/api/state', { headers: { cookie } })).status, 503);

  const request = (host: string, origin?: string) => new Promise<number>((resolve, reject) => {
    const req = http.request(url + '/api/health', {
      headers: { host, ...(origin ? { origin } : {}) },
    }, (res) => { res.resume(); resolve(res.statusCode!); });
    req.on('error', reject);
    req.end();
  });
  assert.equal(await request('sduclass11.cn', 'https://sduclass11.cn'), 200);
  assert.equal(await request('sduclass11.cn', 'https://untrusted.example'), 403);
  assert.equal(await request('sduclass11.cn', 'http://sduclass11.cn'), 403);
  assert.equal(await request('untrusted.example', 'https://sduclass11.cn'), 403);
  assert.equal(await request('sduclass11.cn.evil.example'), 403);
});
