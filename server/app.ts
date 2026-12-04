import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { mkdirSync, existsSync, writeFileSync, readFileSync, unlinkSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  Activity,
  Extraction,
  Notice,
  Requirement,
  Source,
  Evidence,
  Workspace,
} from '../shared/types.js';
import { statistics } from '../shared/statistics.js';
import { Store } from './db.js';
import { AppError, entities, webUrl, type Entity } from './schema.js';
import { saveNotice, confirmNotice, refreshCandidates } from './workflow.js';
import { cleanArticle, fetchPublic, listArticles, normalizeUrl } from './capture.js';
import { seedDemo, seedSources } from './demo.js';
import { calendar } from './calendar.js';
import { inspectBackup, makeBackup, restoreBackup } from './backup.js';
import { enhance, getKey, setKey, remembered } from './ai.js';
import { classHubAccess } from './hosting.js';
import { localSummary } from '../shared/summary.js';
import { assessAudience } from '../shared/audience.js';
import { activeWorkspace, getAudienceProfile, saveAudienceProfile } from './audience.js';
import { activeNotice, moveNotices } from './notice-management.js';
export function createApp(
  root: string,
  options: {
    serveWeb?: boolean;
    publicOrigin?: string;
    classHubAuthUrl?: string;
    allowedMemberIds?: readonly string[];
    now?: () => number;
    fetchPage?: typeof fetchPublic;
  } = {},
) {
  const publicOrigin = options.publicOrigin ? new URL(options.publicOrigin).origin : undefined;
  const clockNow = options.now || Date.now;
  const readSourcePage = options.fetchPage || fetchPublic;
  if (options.classHubAuthUrl && !publicOrigin)
    throw new Error('配置主站登录验证时必须指定 FRAGMENT_PUBLIC_ORIGIN');
  mkdirSync(root, { recursive: true });
  const stores = { real: new Store(join(root, 'real')), demo: new Store(join(root, 'demo')) };
  seedSources(stores.real);
  seedSources(stores.demo);
  const app = express(),
    running = new Set<string>();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const host = req.headers.host || '';
    if (
      !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) &&
      (!publicOrigin || host !== new URL(publicOrigin).host)
    )
      return res.status(403).json({ error: '访问域名未获授权' });
    const origin = req.headers.origin;
    if (
      origin &&
      !(
        publicOrigin
          ? [publicOrigin]
          : [`http://${host}`, 'http://127.0.0.1:5173', 'http://localhost:5173']
      ).includes(origin)
    )
      return res.status(403).json({ error: '来源页面无权访问此服务' });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://127.0.0.1:5173; frame-ancestors 'none'; base-uri 'self'",
    );
    next();
  });
  if (options.classHubAuthUrl)
    app.use(classHubAccess(options.classHubAuthUrl, publicOrigin!, options.allowedMemberIds));
  app.use(express.json({ limit: '1mb' }));
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  });
  const backupUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 150 * 1024 * 1024, files: 1 },
  });
  const workspace = (req: express.Request): Workspace =>
    req.headers['x-fragment-workspace'] === 'demo' ? 'demo' : 'real';
  const store = (req: express.Request) => stores[workspace(req)];
  const session = (req: express.Request) =>
    String(req.headers['x-fragment-session'] || 'anonymous').slice(0, 100);
  app.get('/api/health', (_req, res) => res.json({ ok: true, version: '1.0.0' }));
  app.get('/api/state', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const full = store(req).dump(),
      active = activeWorkspace(full),
      profile = getAudienceProfile(store(req));
    res.json({
      ...active,
      trashedNotices: full.notices.filter((n) => n.deletedAt),
      audienceProfile: profile,
      audienceAssessments: Object.fromEntries(
        active.notices.map((n) => [n.id, assessAudience(n, profile)]),
      ),
      workspace: workspace(req),
      aiConfigured: !!getKey(root, session(req)),
      aiRemembered: remembered(root),
      now: new Date().toISOString(),
    });
  });
  app.put('/api/audience-profile', (req, res) =>
    res.json(saveAudienceProfile(store(req), req.body)),
  );
  for (const restore of [false, true]) {
    app.post(`/api/notices/${restore ? 'restore' : 'trash'}`, (req, res) => {
      const notices = moveNotices(store(req), req.body, restore);
      res.json({ notices, count: notices.length });
    });
  }
  app.get('/api/notices/search', (req, res) =>
    res.json({ ids: store(req).search(String(req.query.q || '').slice(0, 200)) }),
  );
  app.get('/api/statistics', (req, res) => res.json(statistics(store(req).dump())));
  app.post('/api/capture', async (req, res) => {
    let input = { ...req.body };
    if (input.url) {
      const url = normalizeUrl(webUrl.parse(input.url));
      const deleted = store(req)
        .all<Notice>('notices')
        .find((n) => n.url === url && n.deletedAt);
      if (deleted)
        throw new AppError(409, '此链接已在回收站，请先恢复后再收集或更新', { existing: deleted });
    }
    if (!input.content?.trim() && input.url) {
      const page = await fetchPublic(input.url);
      input = {
        ...input,
        ...cleanArticle(page.html, page.url),
        sourceName: input.sourceName || new URL(page.url).hostname,
      };
    }
    if (!input.content?.trim()) throw new AppError(400, '请输入通知正文或公开网页链接');
    const mode = req.body.mode === 'update' ? 'update' : 'reject';
    const notice = saveNotice(store(req), input, mode, req.body.version);
    res.status(201).json(notice);
  });
  app.post('/api/notices/:id/extract', (req, res) => {
    const db = store(req),
      notice = activeNotice(db, String(req.params.id));
    db.transaction(() => refreshCandidates(db, notice));
    res.json({ ok: true });
  });
  app.post('/api/notices/:id/confirm', (req, res) => {
    const body = z
      .object({
        version: z.number().int(),
        ids: z.array(z.string()).max(200),
        candidateVersions: z.record(z.string(), z.number().int()),
        participation: z.enum(['solo', 'team']).default('solo'),
        profileVersion: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    res.json(
      confirmNotice(
        store(req),
        String(req.params.id),
        body.version,
        body.ids,
        body.participation,
        body.candidateVersions,
        body.profileVersion,
      ),
    );
  });
  app.post('/api/notices/:id/ai', async (req, res) => {
    if (req.body.consent !== true)
      throw new AppError(400, '请先确认将此通知的标题和全部正文发送给 DeepSeek');
    const db = store(req);
    res.json(
      await enhance(db, activeNotice(db, String(req.params.id)), getKey(root, session(req))),
    );
  });
  const patchFields: Partial<Record<Entity, string[]>> = {
    notices: [
      'title',
      'content',
      'readingStatus',
      'category',
      'tags',
      'starred',
      'audienceOverride',
    ],
    extractions: ['kind', 'value', 'date', 'time', 'status', 'condition', 'temporalRole'],
    activities: ['title', 'stage', 'participation', 'note'],
    tasks: ['title', 'dueDate', 'dueTime', 'status'],
    requirements: ['name', 'kind', 'condition', 'applicable', 'ready', 'note'],
    sources: ['name', 'url', 'enabled', 'autoUpdate', 'intervalMinutes'],
  };
  app.patch('/api/:entity/:id', (req, res) => {
    const entity = String(req.params.entity) as Entity,
      db = store(req);
    if (!patchFields[entity]) throw new AppError(404, '不支持此操作');
    const version = z.number().int().min(1).parse(req.body.version),
      old = db.get(entity, String(req.params.id));
    if (entity === 'notices') activeNotice(db, old.id);
    if (entity === 'extractions') activeNotice(db, old.noticeId);
    const changes: Record<string, unknown> = Object.fromEntries(
      Object.entries(req.body).filter(([key]) => patchFields[entity]!.includes(key)),
    );
    if (
      entity === 'extractions' &&
      ['kind', 'value', 'date', 'time', 'condition', 'temporalRole'].some((key) => key in changes)
    ) {
      changes.origin = 'manual';
      if ('kind' in changes) changes.actionLabel = '';
      if (
        'temporalRole' in changes &&
        changes.temporalRole === 'actionable' &&
        old.temporalRole === 'signature'
      )
        changes.actionLabel = old.date || old.value;
    }
    if (entity === 'notices') {
      if (
        changes.audienceOverride &&
        (changes.audienceOverride as any).contentRevision !== old.contentRevision
      )
        throw new AppError(409, '正文已变化，请重新判断面向对象');
      if (changes.readingStatus === 'processed' && old.readingStatus !== 'processed')
        changes.processedAt = new Date().toISOString();
      if (changes.readingStatus === 'pending') changes.processedAt = null;
      if (typeof changes.content === 'string' && changes.content !== old.content) {
        changes.contentRevision = old.contentRevision + 1;
        changes.audienceOverride = null;
        changes.summary = localSummary(changes.content);
        changes.summaryOrigin = 'local';
        changes.snapshots = [
          ...old.snapshots,
          { revision: old.contentRevision, content: old.content, capturedAt: old.updatedAt },
        ];
      }
    }
    if (entity === 'tasks') {
      if ('dueDate' in changes || 'dueTime' in changes) changes.manualDate = true;
      if (changes.status)
        changes.completedAt = changes.status === 'done' ? new Date().toISOString() : null;
    }
    const updated = db.transaction(() => {
      const updated = db.update(entity, old.id, changes, version);
      if (entity === 'notices' && 'content' in changes) refreshCandidates(db, updated);
      if (entity === 'activities' && changes.participation) {
        for (const requirement of db
          .all<Requirement>('requirements')
          .filter(
            (r) =>
              r.activityId === old.id && r.kind === 'conditional' && r.condition.includes('团队'),
          ))
          db.update(
            'requirements',
            requirement.id,
            { applicable: changes.participation === 'team' },
            requirement.version,
          );
      }
      return updated;
    });
    res.json(updated);
  });
  app.post('/api/tasks', (req, res) => {
    const db = store(req);
    db.get('activities', req.body.activityId);
    res.status(201).json(
      db.create('tasks', {
        activityId: req.body.activityId,
        title: req.body.title,
        dueDate: req.body.dueDate || null,
        dueTime: req.body.dueTime || null,
        origin: 'manual',
      }),
    );
  });
  app.post('/api/requirements', (req, res) => {
    const db = store(req);
    db.get('activities', req.body.activityId);
    res.status(201).json(
      db.create('requirements', {
        activityId: req.body.activityId,
        name: req.body.name,
        kind: req.body.kind,
        condition: req.body.condition || '',
        applicable: req.body.applicable ?? true,
        note: req.body.note || '',
      }),
    );
  });
  app.post('/api/extractions', (req, res) => {
    const db = store(req),
      notice = activeNotice(db, req.body.noticeId);
    const evidence = String(req.body.evidence || '');
    const start = notice.content.indexOf(evidence);
    if (evidence && start < 0) throw new AppError(400, '依据片段必须能在当前正文中找到');
    res.status(201).json(
      db.create('extractions', {
        ...req.body,
        noticeRevision: notice.contentRevision,
        origin: 'manual',
        status: 'pending',
        start: Math.max(0, start),
        end: Math.max(0, start) + evidence.length,
      }),
    );
  });
  const validateEvidence = (db: Store, input: any) => {
    const activity = db.get<Activity>('activities', input.activityId);
    if (
      input.requirementId &&
      db.get<Requirement>('requirements', input.requirementId).activityId !== activity.id
    )
      throw new AppError(400, '材料不属于此活动');
  };
  app.post('/api/evidence/:id/associate', (req, res) => {
    const db = store(req),
      evidence = db.get<Evidence>('evidence', String(req.params.id));
    const input = z
      .object({ requirementId: z.string().min(1), version: z.number().int().min(1) })
      .parse(req.body);
    if (evidence.kind === 'submission') throw new AppError(400, '提交记录不作为材料附件关联');
    validateEvidence(db, { activityId: evidence.activityId, requirementId: input.requirementId });
    res.json(
      db.update('evidence', evidence.id, { requirementId: input.requirementId }, input.version),
    );
  });
  app.post('/api/evidence', (req, res) => {
    const db = store(req);
    validateEvidence(db, req.body);
    if (!req.body.url && !req.body.note) throw new AppError(400, '请填写链接或提交说明');
    res.status(201).json(
      db.create('evidence', {
        activityId: req.body.activityId,
        requirementId: req.body.requirementId || null,
        kind:
          req.body.kind === 'submission'
            ? 'submission'
            : req.body.kind === 'certificate'
              ? 'certificate'
              : 'link',
        title: req.body.title,
        url: req.body.url || '',
        note: req.body.note || '',
        submittedAt: req.body.kind === 'submission' ? new Date().toISOString() : null,
      }),
    );
  });
  app.post('/api/files', upload.single('file'), (req, res) => {
    if (!req.file) throw new AppError(400, '请选择文件');
    const db = store(req);
    validateEvidence(db, req.body);
    const original = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const extension = extname(original).toLowerCase();
    if (
      ![
        '.pdf',
        '.txt',
        '.md',
        '.doc',
        '.docx',
        '.xls',
        '.xlsx',
        '.ppt',
        '.pptx',
        '.zip',
        '.png',
        '.jpg',
        '.jpeg',
        '.webp',
        '.mp4',
        '.mov',
        '.csv',
      ].includes(extension)
    )
      throw new AppError(400, '支持文档、图片、ZIP 和视频文件；单文件上限 50 MB');
    const storageName = randomUUID() + extension;
    writeFileSync(join(db.directory, 'files', storageName), req.file.buffer, { flag: 'wx' });
    try {
      res.status(201).json(
        db.create('evidence', {
          activityId: req.body.activityId,
          requirementId: req.body.requirementId || null,
          kind: req.body.kind === 'certificate' ? 'certificate' : 'file',
          title: original.slice(0, 300),
          storageName,
          size: req.file.size,
          mime: req.file.mimetype,
        }),
      );
    } catch (e) {
      unlinkSync(join(db.directory, 'files', storageName));
      throw e;
    }
  });
  app.get('/api/files/:id', (req, res) => {
    const db = store(req),
      e = db.get<Evidence>('evidence', String(req.params.id));
    if (!e.storageName) throw new AppError(404, '没有关联文件');
    res.download(join(db.directory, 'files', e.storageName), e.title);
  });
  app.delete('/api/evidence/:id', (req, res) => {
    const db = store(req),
      e = db.get<Evidence>('evidence', String(req.params.id));
    db.remove('evidence', e.id, z.number().int().parse(req.body.version));
    if (e.storageName)
      try {
        unlinkSync(join(db.directory, 'files', e.storageName));
      } catch {}
    res.json({ ok: true });
  });
  app.post('/api/sources', (req, res) =>
    res
      .status(201)
      .json(
        store(req).create('sources', { name: req.body.name, url: req.body.url, enabled: true }),
      ),
  );
  async function runSource(db: Store, id: string) {
    const lock = db.directory + id;
    if (running.has(lock)) throw new AppError(409, '该来源正在更新，请稍候');
    running.add(lock);
    const source = db.get<Source>('sources', id);
    if (!source.enabled) {
      running.delete(lock);
      throw new AppError(400, '请先启用此来源');
    }
    try {
      const page = await readSourcePage(source.url),
        links = listArticles(page.html, page.url);
      if (!links.length) throw new AppError(422, '未找到公开通知列表，请检查来源地址');
      let added = 0,
        duplicates = 0;
      const failures: string[] = [];
      // Two concurrent network reads; database transactions remain synchronous and isolated.
      for (let offset = 0; offset < links.length; offset += 2) {
        const batch = await Promise.allSettled(
          links.slice(offset, offset + 2).map(async (link) => {
            if (db.all<Notice>('notices').some((n) => n.url === link.url))
              return { duplicate: true };
            const detail = await readSourcePage(link.url);
            return { article: cleanArticle(detail.html, detail.url) };
          }),
        );
        for (const result of batch) {
          if (result.status === 'rejected') {
            failures.push(result.reason.message);
            continue;
          }
          if (result.value.duplicate) {
            duplicates++;
            continue;
          }
          try {
            saveNotice(db, {
              ...result.value.article,
              sourceId: source.id,
              sourceName: source.name,
            });
            added++;
          } catch (error) {
            if (error instanceof AppError && error.status === 409) duplicates++;
            else failures.push((error as Error).message);
          }
        }
      }
      const latest = db.get<Source>('sources', id),
        now = new Date(clockNow()).toISOString();
      db.update(
        'sources',
        id,
        {
          lastRunAt: now,
          ...(added + duplicates > 0 ? { lastSuccessAt: now } : {}),
          lastError: failures.length ? `${failures.length} 篇未能读取：${failures[0]}` : '',
        },
        latest.version,
      );
      if (added + duplicates === 0) throw new AppError(422, failures[0] || '未能读取正文');
      return { added, duplicates, failures };
    } catch (error) {
      const latest = db.get<Source>('sources', id);
      db.update(
        'sources',
        id,
        {
          lastRunAt: new Date(clockNow()).toISOString(),
          lastError: (error as Error).message.slice(0, 2000),
        },
        latest.version,
      );
      throw error;
    } finally {
      running.delete(lock);
    }
  }
  app.post('/api/sources/:id/run', async (req, res) =>
    res.json(await runSource(store(req), String(req.params.id))),
  );
  app.post('/api/ai/settings', (req, res) => {
    setKey(root, session(req), z.string().parse(req.body.key), req.body.remember === true);
    res.json({ configured: !!getKey(root, session(req)) });
  });
  app.post('/api/demo/import', (req, res) => {
    if (workspace(req) !== 'demo') throw new AppError(400, '请切换到演示空间后导入样例');
    res.json({ imported: seedDemo(store(req)) });
  });
  app.get('/api/calendar.ics', (req, res) => {
    const db = store(req);
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="fragment-box.ics"');
    res.send(calendar(db.all('tasks'), db.all('activities')));
  });
  app.get('/api/backup', async (req, res) => {
    res.setHeader('content-type', 'application/zip');
    res.setHeader(
      'content-disposition',
      `attachment; filename="fragment-box-${workspace(req)}-${Date.now()}.zip"`,
    );
    res.send(await makeBackup(store(req)));
  });
  app.post('/api/backup/inspect', backupUpload.single('file'), async (req, res) => {
    if (!req.file) throw new AppError(400, '请选择备份文件');
    const checked = await inspectBackup(req.file.buffer);
    res.json({
      counts: checked.counts,
      current: Object.fromEntries(entities.map((e) => [e, store(req).all(e).length])),
      trashCounts: {
        current: store(req)
          .all<Notice>('notices')
          .filter((n) => n.deletedAt).length,
        restored: checked.data.notices.filter((n) => n.deletedAt).length,
      },
      restoresAudienceProfile: checked.audienceProfile !== undefined,
    });
  });
  app.post('/api/backup/restore', backupUpload.single('file'), async (req, res) => {
    if (!req.file || req.body.confirm !== 'replace')
      throw new AppError(400, '请先检查备份并明确确认覆盖当前空间');
    res.json(await restoreBackup(store(req), req.file.buffer));
  });
  app.get('/api/backup/snapshot/:name', (req, res) => {
    const name = String(req.params.name);
    if (!/^before-restore-\d+-[a-f0-9]{8}\.zip$/.test(name))
      throw new AppError(400, '快照名称无效');
    res.download(join(store(req).directory, 'snapshots', name));
  });
  app.use('/api', (_req, res) => res.status(404).json({ error: 'API 不存在' }));
  if (options.serveWeb !== false) {
    const dist = resolve('dist');
    if (existsSync(join(dist, 'index.html'))) {
      app.use(express.static(dist));
      app.get('/{*path}', (_req, res) => res.sendFile(join(dist, 'index.html')));
    }
  }
  app.use(
    (error: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      if (error instanceof z.ZodError)
        return res
          .status(400)
          .json({ error: error.issues.map((i) => `${i.path.join('.')}：${i.message}`).join('；') });
      if (error instanceof multer.MulterError)
        return res.status(400).json({
          error:
            error.code === 'LIMIT_FILE_SIZE'
              ? '文件超过大小限制'
              : '文件上传失败：' + error.message,
        });
      if (
        error?.code?.startsWith('SQLITE_CONSTRAINT') ||
        error?.message?.includes('constraint failed')
      )
        return res.status(400).json({ error: '记录关联不完整或重复，请刷新后检查' });
      const status = error instanceof AppError ? error.status : error.status === 413 ? 413 : 500;
      res.status(status).json({
        error: status === 500 ? '操作未完成，请重试；原有数据已保留' : error.message,
        details: error.details,
      });
      if (status === 500) console.error('[FragmentBox]', error.message);
    },
  );
  return {
    app,
    stores,
    async updateDueSources() {
      for (const db of Object.values(stores))
        for (const source of db
          .all<Source>('sources')
          .filter(
            (s) =>
              s.enabled &&
              s.autoUpdate &&
              (!s.lastRunAt || clockNow() - Date.parse(s.lastRunAt) >= s.intervalMinutes * 60000),
          ))
          try {
            await runSource(db, source.id);
          } catch {
            /* Status recorded on source; retry after configured interval. */
          }
    },
    close() {
      stores.real.close();
      stores.demo.close();
    },
  };
}
