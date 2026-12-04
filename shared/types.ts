export type ReadingStatus = 'pending' | 'processed' | 'archived';
export type Stage = 'planned' | 'active' | 'submitted' | 'completed' | 'archived';
export type ExtractionKind =
  'registration' | 'submission' | 'start' | 'end' | 'other' | 'location' | 'audience' | 'material';
export interface Base {
  id: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface Notice extends Base {
  deletedAt?: string | null;
  audienceOverride?: { decision: 'include' | 'exclude'; contentRevision: number } | null;
  title: string;
  content: string;
  url: string;
  sourceId: string | null;
  sourceName: string;
  publishedAt: string | null;
  capturedAt: string;
  processedAt: string | null;
  readingStatus: ReadingStatus;
  category: string;
  tags: string[];
  starred: boolean;
  summary: string;
  summaryOrigin?: 'local' | 'ai' | null;
  contentRevision: number;
  snapshots: { revision: number; content: string; capturedAt: string }[];
}
export interface Extraction extends Base {
  noticeId: string;
  noticeRevision: number;
  kind: ExtractionKind;
  value: string;
  date: string | null;
  time: string | null;
  evidence: string;
  start: number;
  end: number;
  inferredYear: boolean;
  status: 'pending' | 'confirmed' | 'excluded';
  origin: 'rule' | 'ai' | 'manual';
  condition: string;
  actionLabel?: string;
  temporalRole?: 'actionable' | 'historical' | 'signature';
  inferenceNote?: string;
}
export interface Activity extends Base {
  noticeId: string;
  title: string;
  stage: Stage;
  participation: 'solo' | 'team';
  note: string;
}
export interface Task extends Base {
  activityId: string;
  extractionId: string | null;
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  status: 'todo' | 'done';
  completedAt: string | null;
  origin: 'required' | 'suggested' | 'manual';
  manualDate: boolean;
}
export interface Requirement extends Base {
  activityId: string;
  extractionId: string | null;
  name: string;
  kind: 'required' | 'optional' | 'conditional';
  condition: string;
  applicable: boolean;
  ready: boolean;
  note: string;
}
export interface Evidence extends Base {
  activityId: string;
  requirementId: string | null;
  kind: 'file' | 'link' | 'submission' | 'certificate';
  title: string;
  url: string;
  storageName: string;
  mime: string;
  size: number;
  note: string;
  submittedAt: string | null;
}
export interface Source extends Base {
  name: string;
  url: string;
  enabled: boolean;
  autoUpdate: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string;
}
export interface WorkspaceData {
  notices: Notice[];
  extractions: Extraction[];
  activities: Activity[];
  tasks: Task[];
  requirements: Requirement[];
  evidence: Evidence[];
  sources: Source[];
}
export type Workspace = 'real' | 'demo';
export interface AppData extends WorkspaceData {
  trashedNotices: Notice[];
  audienceProfile: AudienceProfile;
  audienceAssessments: Record<string, AudienceAssessment>;
  workspace: Workspace;
  aiConfigured: boolean;
  aiRemembered: boolean;
  now: string;
}
export interface AudienceProfile {
  version: number;
  role: '' | 'student' | 'staff' | 'alumni' | 'other';
  education: '' | 'undergraduate' | 'master' | 'doctor';
  college: string;
  major: string;
  entryYear: number | null;
  graduationYear: number | null;
  campus: string;
  tags: string[];
}
export interface AudienceAssessment {
  status: 'matched' | 'unmatched' | 'unknown';
  reasons: string[];
  evidence: { text: string; start: number; end: number }[];
  manual: boolean;
  staleOverride: boolean;
}
export const stages: Record<Stage, string> = {
  planned: '计划中',
  active: '进行中',
  submitted: '已提交',
  completed: '已完成',
  archived: '已归档',
};
export const readingLabels: Record<ReadingStatus, string> = {
  pending: '待核对',
  processed: '已核对',
  archived: '已归档',
};
export const kindLabels: Record<ExtractionKind, string> = {
  registration: '报名截止',
  submission: '作品提交',
  start: '活动开始',
  end: '活动结束',
  other: '其他时间',
  location: '活动地点',
  audience: '参与对象',
  material: '提交材料',
};
export const categories = [
  '竞赛科创',
  '科研训练',
  '讲座活动',
  '志愿服务',
  '评优奖助',
  '选课考试',
  '实习就业',
  '其他',
];
