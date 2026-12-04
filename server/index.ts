import { resolve } from 'node:path';
import { createApp } from './app.js';
const root = resolve(process.env.FRAGMENT_DATA_DIR || '../.fragment-box-data');
const port = Number(process.env.PORT || 4317);
const host = process.env.HOST || '127.0.0.1';
const publicOrigin = process.env.FRAGMENT_PUBLIC_ORIGIN;
const classHubAuthUrl = process.env.FRAGMENT_AUTH_URL;
const allowedMemberIds = (process.env.FRAGMENT_ALLOWED_MEMBER_IDS || '')
  .split(',').map((id) => id.trim()).filter(Boolean);
if (!['127.0.0.1', 'localhost', '::1'].includes(host) && (!publicOrigin || !classHubAuthUrl))
  throw new Error('远程部署必须配置 FRAGMENT_PUBLIC_ORIGIN 和 FRAGMENT_AUTH_URL');
const runtime = createApp(root, { publicOrigin, classHubAuthUrl, allowedMemberIds });
const server = runtime.app.listen(port, host, () =>
  console.log(`碎片匣 http://${host}:${port}\n数据目录：${root}`),
);
let updating = false;
const timer = setInterval(async () => {
  if (updating) return;
  updating = true;
  try {
    await runtime.updateDueSources();
  } finally {
    updating = false;
  }
}, 60_000);
timer.unref();
function stop() {
  clearInterval(timer);
  server.close(() => {
    runtime.close();
    process.exit(0);
  });
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
