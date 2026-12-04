import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { WorkspaceData, Base } from '../shared/types.js';
import { AppError, entities, parseEntity, type Entity } from './schema.js';
const foreignColumns: Partial<Record<Entity, Record<string, string>>> = {
  notices: { source_id: 'sourceId' },
  extractions: { notice_id: 'noticeId' },
  activities: { notice_id: 'noticeId' },
  tasks: { activity_id: 'activityId', extraction_id: 'extractionId' },
  requirements: { activity_id: 'activityId', extraction_id: 'extractionId' },
  evidence: { activity_id: 'activityId', requirement_id: 'requirementId' },
};
export const importOrder: Entity[] = [
  'sources',
  'notices',
  'extractions',
  'activities',
  'tasks',
  'requirements',
  'evidence',
];
export class Store {
  db: DatabaseSync;
  private closed = false;
  constructor(public directory: string) {
    mkdirSync(join(directory, 'files'), { recursive: true });
    mkdirSync(join(directory, 'snapshots'), { recursive: true });
    this.db = new DatabaseSync(join(directory, 'fragment-box.sqlite'));
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    if (!this.db.prepare('SELECT version FROM migrations WHERE version=1').get())
      this.transaction(() => {
        const common =
          'id TEXT PRIMARY KEY, version INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data))';
        this.db.exec(`
        CREATE TABLE sources (${common});
        CREATE TABLE notices (${common}, source_id TEXT REFERENCES sources(id));
        CREATE TABLE extractions (${common}, notice_id TEXT NOT NULL REFERENCES notices(id));
        CREATE TABLE activities (${common}, notice_id TEXT NOT NULL UNIQUE REFERENCES notices(id));
        CREATE TABLE tasks (${common}, activity_id TEXT NOT NULL REFERENCES activities(id), extraction_id TEXT UNIQUE REFERENCES extractions(id));
        CREATE TABLE requirements (${common}, activity_id TEXT NOT NULL REFERENCES activities(id), extraction_id TEXT UNIQUE REFERENCES extractions(id));
        CREATE TABLE evidence (${common}, activity_id TEXT NOT NULL REFERENCES activities(id), requirement_id TEXT REFERENCES requirements(id));
        CREATE INDEX notice_url ON notices(json_extract(data,'$.url'));
        CREATE INDEX extraction_notice ON extractions(notice_id);
        CREATE INDEX task_activity ON tasks(activity_id);
        CREATE INDEX requirement_activity ON requirements(activity_id);
        CREATE INDEX evidence_activity ON evidence(activity_id);
        CREATE VIRTUAL TABLE notice_search USING fts5(id UNINDEXED, title, content, tags, tokenize='trigram');
        CREATE TRIGGER notice_insert AFTER INSERT ON notices BEGIN INSERT INTO notice_search VALUES (new.id,json_extract(new.data,'$.title'),json_extract(new.data,'$.content'),json_extract(new.data,'$.tags')); END;
        CREATE TRIGGER notice_update AFTER UPDATE ON notices BEGIN DELETE FROM notice_search WHERE id=old.id; INSERT INTO notice_search VALUES (new.id,json_extract(new.data,'$.title'),json_extract(new.data,'$.content'),json_extract(new.data,'$.tags')); END;
        CREATE TRIGGER notice_delete AFTER DELETE ON notices BEGIN DELETE FROM notice_search WHERE id=old.id; END;
      `);
        this.db.prepare('INSERT INTO migrations VALUES(1,?)').run(new Date().toISOString());
      });
  }
  transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  all<T = any>(entity: Entity): T[] {
    return this.db
      .prepare(`SELECT data FROM ${entity} ORDER BY created_at DESC,rowid DESC`)
      .all()
      .map((r) => JSON.parse(r.data as string));
  }
  get<T = any>(entity: Entity, id: string): T {
    const row = this.db.prepare(`SELECT data FROM ${entity} WHERE id=?`).get(id);
    if (!row) throw new AppError(404, '记录不存在或已删除');
    return JSON.parse(row.data as string);
  }
  insert(entity: Entity, value: any): void {
    const columns = foreignColumns[entity] || {};
    this.db
      .prepare(
        `INSERT INTO ${entity} (id,version,created_at,updated_at,data${Object.keys(columns)
          .map((c) => ',' + c)
          .join('')}) VALUES (${Array(5 + Object.keys(columns).length)
          .fill('?')
          .join(',')})`,
      )
      .run(
        value.id,
        value.version,
        value.createdAt,
        value.updatedAt,
        JSON.stringify(value),
        ...Object.values(columns).map((key) => value[key] ?? null),
      );
  }
  create<T = any>(entity: Entity, input: unknown): T {
    const now = new Date().toISOString();
    const value = {
      ...parseEntity(entity, input),
      id: randomUUID(),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.insert(entity, value);
    return value as T;
  }
  update<T = any>(entity: Entity, id: string, input: Record<string, unknown>, version: number): T {
    const old = this.get(entity, id);
    if (old.version !== version)
      throw new AppError(409, '这条记录已在其他页面修改，请刷新后重试。', { current: old });
    const value = {
      ...parseEntity(entity, { ...old, ...input }),
      id,
      version: version + 1,
      createdAt: old.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const columns = foreignColumns[entity] || {};
    const result = this.db
      .prepare(
        `UPDATE ${entity} SET version=?,updated_at=?,data=?${Object.keys(columns)
          .map((c) => ',' + c + '=?')
          .join('')} WHERE id=? AND version=?`,
      )
      .run(
        value.version,
        value.updatedAt,
        JSON.stringify(value),
        ...Object.values(columns).map((key) => (value as any)[key] ?? null),
        id,
        version,
      );
    if (!result.changes) throw new AppError(409, '记录发生冲突，请刷新后重试。');
    return value as T;
  }
  remove(entity: Entity, id: string, version: number): void {
    const result = this.db
      .prepare(`DELETE FROM ${entity} WHERE id=? AND version=?`)
      .run(id, version);
    if (!result.changes) throw new AppError(409, '记录已变化，请刷新后重试。');
  }
  setting(key: string): string | undefined {
    return this.db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value as
      string | undefined;
  }
  setSetting(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      )
      .run(key, value);
  }
  dump(): WorkspaceData {
    return Object.fromEntries(
      entities.map((entity) => [entity, this.all(entity)]),
    ) as unknown as WorkspaceData;
  }
  search(query: string): string[] {
    const q = query.trim().toLocaleLowerCase();
    if (!q)
      return this.all<any>('notices')
        .filter((n) => !n.deletedAt)
        .map((x) => x.id);
    if ([...q].length >= 3) {
      const rows = this.db
        .prepare(
          "SELECT notices.id FROM notice_search JOIN notices ON notices.id=notice_search.id WHERE notice_search MATCH ? AND json_extract(notices.data,'$.deletedAt') IS NULL",
        )
        .all('"' + q.replaceAll('"', '""') + '"');
      return rows.map((r) => r.id as string);
    }
    return this.all('notices')
      .filter(
        (n) =>
          !n.deletedAt &&
          [n.title, n.content, ...n.tags].join('\n').toLocaleLowerCase().includes(q),
      )
      .map((n) => n.id);
  }
  replace(data: WorkspaceData, settings: Record<string, string> = {}): void {
    this.transaction(() => {
      for (const entity of [...importOrder].reverse()) this.db.exec(`DELETE FROM ${entity}`);
      for (const entity of importOrder)
        for (const record of data[entity]) this.insert(entity, record);
      for (const [key, value] of Object.entries(settings)) this.setSetting(key, value);
    });
  }
  close(): void {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }
}
