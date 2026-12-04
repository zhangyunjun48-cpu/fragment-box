import { z } from 'zod';
import { validDate } from '../shared/dates.js';
export class AppError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}
const text = z.string().max(200_000);
const short = z.string().trim().min(1).max(300);
const date = z.string().refine(validDate, '日期无效').nullable();
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, '时间无效')
  .nullable();
export const audienceProfileSchema = z.object({
  version: z.number().int().min(0),
  role: z.enum(['', 'student', 'staff', 'alumni', 'other']).default(''),
  education: z.enum(['', 'undergraduate', 'master', 'doctor']).default(''),
  college: z.string().trim().max(80).default(''),
  major: z.string().trim().max(80).default(''),
  entryYear: z.number().int().min(1900).max(2100).nullable().default(null),
  graduationYear: z.number().int().min(1900).max(2100).nullable().default(null),
  campus: z.string().trim().max(80).default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});
export const webUrl = z
  .string()
  .max(3000)
  .refine((v) => {
    if (!v) return true;
    try {
      return ['https:', 'http:'].includes(new URL(v).protocol);
    } catch {
      return false;
    }
  }, '链接需以 http:// 或 https:// 开头');
export const schemas = {
  notices: z.object({
    deletedAt: z.iso.datetime().nullable().default(null),
    audienceOverride: z
      .object({
        decision: z.enum(['include', 'exclude']),
        contentRevision: z.number().int().min(1),
      })
      .nullable()
      .default(null),
    title: short,
    content: text.min(1),
    url: webUrl.default(''),
    sourceId: z.string().nullable().default(null),
    sourceName: z.string().max(300).default('手动收集'),
    publishedAt: date.default(null),
    capturedAt: z.string(),
    processedAt: z.string().nullable().default(null),
    readingStatus: z.enum(['pending', 'processed', 'archived']).default('pending'),
    category: z.string().max(60).default('其他'),
    tags: z.array(z.string().max(40)).max(30).default([]),
    starred: z.boolean().default(false),
    summary: text.default(''),
    summaryOrigin: z.enum(['local', 'ai']).nullable().default(null),
    contentRevision: z.number().int().min(1).default(1),
    snapshots: z
      .array(z.object({ revision: z.number().int().min(1), content: text, capturedAt: z.string() }))
      .default([]),
  }),
  extractions: z
    .object({
      noticeId: short,
      noticeRevision: z.number().int().min(1).default(1),
      kind: z.enum([
        'registration',
        'submission',
        'start',
        'end',
        'other',
        'location',
        'audience',
        'material',
      ]),
      value: short,
      date: date.default(null),
      time: time.default(null),
      evidence: text,
      start: z.number().int().min(0),
      end: z.number().int().min(0),
      inferredYear: z.boolean().default(false),
      status: z.enum(['pending', 'confirmed', 'excluded']).default('pending'),
      origin: z.enum(['rule', 'ai', 'manual']).default('manual'),
      condition: z.string().max(500).default(''),
      actionLabel: z.string().max(100).default(''),
      temporalRole: z.enum(['actionable', 'historical', 'signature']).default('actionable'),
      inferenceNote: z.string().max(300).default(''),
    })
    .refine((v) => !v.time || !!v.date, '具体时间须关联日期'),
  activities: z.object({
    noticeId: short,
    title: short,
    stage: z.enum(['planned', 'active', 'submitted', 'completed', 'archived']).default('planned'),
    participation: z.enum(['solo', 'team']).default('solo'),
    note: text.default(''),
  }),
  tasks: z
    .object({
      activityId: short,
      extractionId: z.string().nullable().default(null),
      title: short,
      dueDate: date.default(null),
      dueTime: time.default(null),
      status: z.enum(['todo', 'done']).default('todo'),
      completedAt: z.string().nullable().default(null),
      origin: z.enum(['required', 'suggested', 'manual']).default('manual'),
      manualDate: z.boolean().default(false),
    })
    .refine((v) => !v.dueTime || !!v.dueDate, '具体时间须关联日期'),
  requirements: z.object({
    activityId: short,
    extractionId: z.string().nullable().default(null),
    name: short,
    kind: z.enum(['required', 'optional', 'conditional']).default('required'),
    condition: z.string().max(500).default(''),
    applicable: z.boolean().default(true),
    ready: z.boolean().default(false),
    note: text.default(''),
  }),
  evidence: z.object({
    activityId: short,
    requirementId: z.string().nullable().default(null),
    kind: z.enum(['file', 'link', 'submission', 'certificate']).default('link'),
    title: short,
    url: webUrl.default(''),
    storageName: z
      .string()
      .regex(/^$|^[a-f0-9-]{36}\.[a-z0-9]{1,10}$/)
      .default(''),
    mime: z.string().max(200).default(''),
    size: z
      .number()
      .int()
      .min(0)
      .max(50 * 1024 * 1024)
      .default(0),
    note: text.default(''),
    submittedAt: z.string().nullable().default(null),
  }),
  sources: z.object({
    name: short,
    url: webUrl.refine(Boolean, '请输入来源地址'),
    enabled: z.boolean().default(true),
    autoUpdate: z.boolean().default(false),
    intervalMinutes: z.number().int().min(15).max(10080).default(240),
    lastRunAt: z.string().nullable().default(null),
    lastSuccessAt: z.string().nullable().default(null),
    lastError: z.string().max(2000).default(''),
  }),
};
export type Entity = keyof typeof schemas;
export const entities = Object.keys(schemas) as Entity[];
export function parseEntity(entity: Entity, data: unknown): Record<string, unknown> {
  return schemas[entity].parse(data) as unknown as Record<string, unknown>;
}
