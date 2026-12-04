import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { addDays, today } from '../shared/dates.js';
import type { Notice, Requirement, Activity, Source } from '../shared/types.js';
import { Store } from './db.js';
import { normalizeUrl } from './capture.js';
import { saveNotice, confirmNotice } from './workflow.js';
export const defaultSources = [
  { name: '时空视点 · 通知公告', url: 'https://shikong.sdu.edu.cn/tzgg.htm' },
  { name: '软件学院 · 通知公告', url: 'https://www.sc.sdu.edu.cn/tzgg.htm' },
  { name: '本科生院 · 通知公告', url: 'https://www.bkjx.sdu.edu.cn/index/tzgg.htm' },
  {
    name: '学生在线 · 通知公示',
    url: 'https://www.online.sdu.edu.cn/txtlist.jsp?urltype=tree.TreeTempUrl&wbtreeid=1016',
  },
  { name: '就业信息网 · 通知公告', url: 'https://job.sdu.edu.cn/xwgg/tzgg1.htm' },
  { name: '图书馆 · 通知公告', url: 'https://library.sdu.edu.cn/article/index.html' },
  { name: '信息化工作办公室 · 动态通知', url: 'https://nc.sdu.edu.cn/dttz.htm' },
];
// Each batch is applied once so restarts preserve edits and intentional deletions.
const sourceBatches = [
  { version: 1, sources: defaultSources.slice(0, 2) },
  { version: 2, sources: defaultSources.slice(2) },
];
export function seedSources(store: Store): void {
  const version = Number(
    store.setting('sourcesCatalogVersion') || (store.setting('sourcesInitialized') ? '1' : '0'),
  );
  const batches = sourceBatches.filter((batch) => batch.version > version);
  if (!batches.length) return;
  store.transaction(() => {
    const urls = new Set(store.all<Source>('sources').map((source) => normalizeUrl(source.url)));
    for (const batch of batches) {
      for (const source of batch.sources) {
        const url = normalizeUrl(source.url);
        if (urls.has(url)) continue;
        store.create('sources', source);
        urls.add(url);
      }
      store.setSetting('sourcesCatalogVersion', String(batch.version));
    }
    store.setSetting('sourcesInitialized', '1');
  });
}
export function seedDemo(store: Store): boolean {
  if (store.all('notices').length) return false;
  const day = today(),
    reg = addDays(day, 2),
    submit = addDays(day, 9),
    start = addDays(day, 12);
  const md = (date: string) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
  const fixtures = [
    {
      title: '校园创新设计赛通知',
      content: `为鼓励同学们将所学知识应用于实际问题，学校将举办“校园创新设计赛”。现将有关事项通知如下：\n\n一、参与对象\n参与对象：全体在校本科生，支持个人报名。\n\n二、时间安排\n报名截止：${reg.slice(0, 4)}年${md(reg)}\n作品提交：${md(submit)}\n活动开始：${md(start)}\n\n三、提交材料\n提交材料：报名表、学生证明、作品文件、作品说明、演示视频。\n\n四、活动说明\n请围绕校园学习、生活与服务场景提出创新方案。\n地点：软件学院报告厅\n\n本通知为仿真演示数据。`,
    },
    {
      title: '本科生科研训练项目申报',
      content: `面向：全体本科生。\n申请截止：${addDays(day, 5)}\n提交材料：申请书、研究计划。\n地点：实验教学中心。\n仿真通知。`,
    },
    {
      title: '校园志愿服务招募',
      content: `报名截止：${addDays(day, 4)}\n活动时间：${addDays(day, 7)} 09:00\n地点：校园东门\n提交材料：志愿者报名表。\n仿真通知。`,
    },
    {
      title: '学术讲座报名通知',
      content: `活动时间：${addDays(day, 3)} 14:30\n地点：另行通知\n面向：对人工智能感兴趣的同学。\n仿真通知，未注明报名截止。`,
    },
    {
      title: '创新实践作品征集',
      content: `作品提交：${addDays(day, 15)}\n提交材料：作品链接、项目说明。\n若为团队参赛，需提交成员参与排名。\n仿真通知。`,
    },
    {
      title: '学生社团活动说明',
      content:
        '本周开展社团交流，具体时间与地点另行通知。欢迎感兴趣的同学关注后续说明。\n仿真通知，无可确认时间节点。',
    },
    {
      title: '跨年科研交流报名',
      content:
        '报名截止：2026年12月28日\n活动开始：次年1月5日\n地点：线上会议\n仿真通知，包含跨年节点。',
    },
    {
      title: '学习经验分享会',
      content: `讲座时间：${addDays(day, -3)} 19:00\n地点：图书馆报告厅。\n仿真通知。`,
    },
    {
      title: '春季实践项目预告',
      content:
        '同学们可提前准备实践计划，具体报名时间、参加条件与材料清单将于后续公布。\n仿真通知。',
    },
    {
      title: '奖学金材料整理提醒',
      content: `提交截止：${addDays(day, 6)}\n提交材料：成绩单、获奖证明。\n仿真通知。`,
    },
  ];
  const notices = fixtures.map((f) =>
    saveNotice(store, { ...f, sourceName: '仿真演示 · 校园通知', tags: ['演示数据'] }),
  );
  const main = notices[0];
  const selected = store.all('extractions').filter((c) => c.noticeId === main.id);
  const activity = confirmNotice(
    store,
    main.id,
    main.version,
    selected.map((c) => c.id),
  );
  store.update('activities', activity.id, { stage: 'active' }, activity.version);
  store.create('tasks', {
    activityId: activity.id,
    title: '整理项目演示脚本',
    dueDate: day,
    origin: 'suggested',
  });
  const requirements = store
    .all<Requirement>('requirements')
    .filter((r) => r.activityId === activity.id)
    .reverse();
  for (const requirement of requirements.filter((r) =>
    ['报名表', '学生证明', '作品文件'].includes(r.name),
  )) {
    const content = Buffer.from(
      `碎片匣仿真演示材料\n材料名称：${requirement.name}\n此文件仅用于验证上传、下载与备份，不代表真实提交材料。\n`,
    );
    const storageName = randomUUID() + '.txt';
    writeFileSync(join(store.directory, 'files', storageName), content);
    store.create('evidence', {
      activityId: activity.id,
      requirementId: requirement.id,
      kind: 'file',
      title: requirement.name + '示例.txt',
      storageName,
      size: content.length,
      mime: 'text/plain',
      note: '仿真演示文件',
    });
    store.update('requirements', requirement.id, { ready: true }, requirement.version);
  }
  // Exactly six pending notices; states are independent of the active design competition.
  for (const [index, status] of [
    [7, 'processed'],
    [8, 'archived'],
    [9, 'archived'],
  ] as const)
    store.update(
      'notices',
      notices[index].id,
      { readingStatus: status, processedAt: new Date().toISOString() },
      notices[index].version,
    );
  return true;
}
