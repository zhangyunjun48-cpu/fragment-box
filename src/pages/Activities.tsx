import { useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  ExternalLink,
  FileText,
  Link as LinkIcon,
  Plus,
  Upload,
  Pencil,
  ReceiptText,
  Layers,
} from 'lucide-react';
import type { Activity, Requirement, Task } from '../../shared/types';
import { stages } from '../../shared/types';
import { addDays, dateLabel, overdue, sortTasks, today } from '../../shared/dates';
import { useApp } from '../state';
import { patch, post, request } from '../api';
import { materialProgress } from '../../shared/materials';
import { statisticsScope } from '../../shared/statistics-scope';
import {
  Button,
  Panel,
  Badge,
  Empty,
  Segments,
  ProgressRing,
  TaskRow,
  Modal,
  Field,
  EvidenceDialog,
  EvidenceList,
} from '../components';
export function Activities() {
  const { data, run, busy } = useApp(),
    { id } = useParams(),
    navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const d = statisticsScope(data!, params.get('includeArchived') !== '0');
  const [addMaterial, setAddMaterial] = useState(false),
    [editTask, setEditTask] = useState<Task | 'new' | null>(null),
    [evidenceFor, setEvidenceFor] = useState<Requirement | 'activity' | 'submission' | null>(null),
    [viewFor, setViewFor] = useState<Requirement | null>(null),
    [notes, setNotes] = useState(false),
    [uploading, setUploading] = useState(''),
    [uploadFailed, setUploadFailed] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const activity = d.activities.find((a) => a.id === id);
  const tab = params.get('tab') || 'materials';
  const view = params.get('view') || '',
    stage = params.get('stage') || '';
  const taskViews: Record<string, string> = {
    open: '未完成任务',
    upcoming: '未来 7 天待办',
    overdue: '逾期未完成',
    done: '已完成任务',
  };
  const materialViews: Record<string, string> = { missing: '待补材料', ready: '已准备必交材料' };
  const filteredTasks = sortTasks(
    d.tasks.filter((t) =>
      view === 'done'
        ? t.status === 'done'
        : t.status === 'todo' &&
          (view === 'overdue'
            ? overdue(t)
            : view === 'upcoming'
              ? t.dueDate && t.dueDate >= today() && t.dueDate <= addDays(today(), 7)
              : true),
    ),
  );
  const filteredMaterials = d.requirements.filter(
    (r) => r.applicable && r.kind !== 'optional' && (view === 'ready' ? r.ready : !r.ready),
  );
  const cards = d.activities.filter((a) => !stage || a.stage === stage);
  if (!id)
    return (
      <>
        <div className="page-heading">
          <h1>活动工作台</h1>
          {params.get('includeArchived') === '0' && <span className="meta">已隐藏归档活动</span>}
          {view || stage ? (
            <Button onClick={() => setParams({})}>查看全部活动</Button>
          ) : (
            <Button icon={Plus} onClick={() => navigate('/inbox')}>
              从通知创建
            </Button>
          )}
        </div>
        {taskViews[view] ? (
          <Panel title={`${taskViews[view]} · ${filteredTasks.length}`}>
            {filteredTasks.length ? (
              filteredTasks.map((t) => <TaskRow key={t.id} task={t} />)
            ) : (
              <Empty>当前没有符合条件的任务。</Empty>
            )}
          </Panel>
        ) : materialViews[view] ? (
          <Panel title={`${materialViews[view]} · ${filteredMaterials.length}`}>
            {filteredMaterials.length ? (
              filteredMaterials.map((r) => (
                <button
                  className="raised-row recent-row"
                  key={r.id}
                  onClick={() => navigate(`/activities/${r.activityId}?tab=materials`)}
                >
                  <FileText size={18} />
                  <strong>{r.name}</strong>
                  <span className="meta">
                    {d.activities.find((a) => a.id === r.activityId)?.title}
                  </span>
                  <ChevronRight size={17} />
                </button>
              ))
            ) : (
              <Empty>当前没有符合条件的材料。</Empty>
            )}
          </Panel>
        ) : cards.length ? (
          <div className="activity-grid">
            {cards.map((a) => {
              const materials = d.requirements.filter(
                  (r) => r.activityId === a.id && r.applicable && r.kind !== 'optional',
                ),
                ready = materials.filter((r) => r.ready).length;
              const tasks = d.tasks.filter((t) => t.activityId === a.id && t.status === 'todo');
              return (
                <button
                  className="panel activity-card"
                  key={a.id}
                  onClick={() => navigate(`/activities/${a.id}`)}
                >
                  <div className="activity-card-top">
                    <Layers size={24} strokeWidth={1.5} />
                    <Badge tone={a.stage === 'active' ? 'blue' : 'neutral'}>
                      {stages[a.stage]}
                    </Badge>
                  </div>
                  <h2>{a.title}</h2>
                  <div className="activity-facts">
                    <span>{tasks.length} 项待办</span>
                    <span>
                      材料 {ready} / {materials.length}
                    </span>
                  </div>
                  <div className="mini-progress">
                    <span
                      style={{
                        width: materials.length ? `${(ready / materials.length) * 100}%` : '0%',
                      }}
                    />
                  </div>
                  <span className="text-button">
                    继续准备 <ArrowRight size={17} />
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <Panel>
            <Empty
              action={
                <Button primary onClick={() => navigate('/inbox')}>
                  去核对通知 <ArrowRight size={17} />
                </Button>
              }
            >
              确认通知中的时间与材料要求，建立第一项活动。
            </Empty>
          </Panel>
        )}
      </>
    );
  if (!activity)
    return (
      <>
        <div className="page-heading">
          <h1>活动不存在</h1>
        </div>
        <Button onClick={() => navigate('/activities')}>返回活动工作台</Button>
      </>
    );
  const tasks = sortTasks(d.tasks.filter((t) => t.activityId === activity.id)),
    requirements = d.requirements.filter((r) => r.activityId === activity.id).reverse(),
    { required, ready } = materialProgress(requirements),
    evidence = d.evidence.filter((e) => e.activityId === activity.id),
    submissions = evidence.filter((e) => e.kind === 'submission');
  async function upload(f: File) {
    if (busy) return;
    setUploading(f.name);
    setUploadFailed(false);
    const form = new FormData();
    form.set('file', f);
    form.set('activityId', activity!.id);
    const saved = await run(
      () => request('/files', { method: 'POST', body: form }),
      '文件已保存，可在成果库查看，或通过材料行关联对应要求',
    );
    setUploading('');
    setUploadFailed(!saved);
  }
  return (
    <>
      <div className="activity-breadcrumb">
        <button className="text-button" onClick={() => navigate('/activities')}>
          <ArrowLeft size={15} />
          全部活动
        </button>
      </div>
      <div className="page-heading">
        <div className="heading-inline">
          <h1>{activity.title}</h1>
          <Badge tone="blue">{stages[activity.stage]}</Badge>
        </div>
        <Button icon={ExternalLink} onClick={() => navigate(`/inbox?notice=${activity.noticeId}`)}>
          查看原通知
        </Button>
      </div>
      <div className="activity-layout">
        <div className="main-stack">
          <div className="stage-track" aria-label="活动阶段">
            {Object.entries(stages).map(([value, label], i) => (
              <div key={value}>
                <button
                  aria-pressed={activity.stage === value}
                  className={activity.stage === value ? 'selected' : ''}
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => patch('activities', activity, { stage: value }),
                      '活动阶段已更新，任务与材料状态保持独立',
                    )
                  }
                >
                  {label}
                </button>
                {i < 4 && <ChevronRight size={16} />}
              </div>
            ))}
          </div>
          <div className="activity-tabs">
            <Segments
              label="活动内容"
              value={tab}
              onChange={(v) => setParams({ tab: v })}
              options={[
                { value: 'tasks', label: '任务' },
                { value: 'materials', label: '材料清单' },
                { value: 'submissions', label: '提交记录' },
              ]}
            />
            <button className="text-button" onClick={() => setNotes(true)}>
              活动备注 <Pencil size={14} />
            </button>
          </div>
          {tab === 'tasks' ? (
            <Panel
              title="关联任务"
              action={
                <Button small icon={Plus} onClick={() => setEditTask('new')}>
                  添加任务
                </Button>
              }
            >
              {tasks.length ? (
                <div className="task-list activity-task-list">
                  {tasks.map((task) => (
                    <div className="editable-task" key={task.id}>
                      <TaskRow task={task} compact />
                      <Badge>
                        {task.origin === 'required'
                          ? '原文要求'
                          : task.origin === 'suggested'
                            ? '建议任务'
                            : '手动任务'}
                      </Badge>
                      <button
                        className="icon-button"
                        aria-label={`编辑任务：${task.title}`}
                        onClick={() => setEditTask(task)}
                      >
                        <Pencil size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty>还没有任务，可新增或回原通知确认时间节点。</Empty>
              )}
            </Panel>
          ) : tab === 'submissions' ? (
            <Panel
              title="提交记录"
              action={
                <Button small icon={Plus} onClick={() => setEvidenceFor('submission')}>
                  记录提交
                </Button>
              }
            >
              {submissions.length ? (
                <EvidenceList items={submissions} />
              ) : (
                <Empty>暂无提交记录。提交后保存回执链接或说明。</Empty>
              )}
              <p className="form-note">保存提交记录后，可在上方单独将活动阶段改为“已提交”。</p>
            </Panel>
          ) : (
            <>
              <Panel
                title={`材料清单`}
                action={
                  <div className="button-row">
                    <span className="meta">{requirements.length} 项要求</span>
                    <Button small icon={Plus} onClick={() => setAddMaterial(true)}>
                      添加材料
                    </Button>
                  </div>
                }
                className="materials-panel"
              >
                {requirements.length ? (
                  <div className="table-wrap">
                    <table className="materials-table">
                      <thead>
                        <tr>
                          <th>材料名称</th>
                          <th>准备状态</th>
                          <th>关联文件</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {requirements.map((r) => {
                          const files = evidence.filter((e) => e.requirementId === r.id);
                          return (
                            <tr key={r.id} className={!r.applicable ? 'not-applicable' : ''}>
                              <td>
                                <div className="material-name">
                                  <FileText size={21} strokeWidth={1.5} />
                                  <div>
                                    <strong>{r.name}</strong>
                                    {(r.condition || r.kind === 'optional') && (
                                      <span className="meta">{r.condition || '可选材料'}</span>
                                    )}
                                  </div>
                                </div>
                                {files.length > 0 && !r.ready && r.applicable && (
                                  <p className="form-note material-associated-note">
                                    已关联，还需点标记已准备才会算进准备度
                                  </p>
                                )}
                              </td>
                              <td>
                                <button
                                  className={`material-status ${r.ready ? 'ready' : ''}`}
                                  disabled={busy || !r.applicable}
                                  aria-label={`${r.ready ? '标记未准备' : '标记已准备'}：${r.name}`}
                                  onClick={() =>
                                    void run(
                                      () => patch('requirements', r, { ready: !r.ready }),
                                      '材料准备状态已更新',
                                    )
                                  }
                                >
                                  <span className="status-orb">
                                    {r.ready && <Check size={12} />}
                                  </span>
                                  {!r.applicable ? '当前不适用' : r.ready ? '已准备' : '待补充'}
                                </button>
                                {r.kind === 'conditional' && (
                                  <label className="applicable-switch">
                                    <input
                                      type="checkbox"
                                      checked={r.applicable}
                                      onChange={(e) =>
                                        void run(
                                          () =>
                                            patch('requirements', r, {
                                              applicable: e.target.checked,
                                            }),
                                          '适用范围已更新',
                                        )
                                      }
                                    />
                                    适用
                                  </label>
                                )}
                              </td>
                              <td>
                                {files.length ? (
                                  <button className="file-label" onClick={() => setViewFor(r)}>
                                    {files[0].title}
                                    {files.length > 1 ? ` 等 ${files.length} 项` : ''}
                                  </button>
                                ) : (
                                  <span className="muted">尚未添加</span>
                                )}
                                {files.length > 0 && !r.ready && r.applicable && (
                                  <div>
                                    <Button
                                      small
                                      disabled={busy}
                                      onClick={() =>
                                        void run(
                                          () => patch('requirements', r, { ready: true }),
                                          '材料已标记准备完成',
                                        )
                                      }
                                    >
                                      标记已准备
                                    </Button>
                                  </div>
                                )}
                              </td>
                              <td>
                                <Button
                                  small
                                  primary={!files.length}
                                  onClick={() => (files.length ? setViewFor(r) : setEvidenceFor(r))}
                                >
                                  {files.length ? '查看' : '上传'}
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty>暂时没有材料要求，可手动添加。</Empty>
                )}
              </Panel>
              <div
                className="upload-zone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files[0];
                  if (f && !busy) void upload(f);
                }}
              >
                <div className="upload-symbol">
                  <Upload size={28} strokeWidth={1.5} />
                </div>
                <strong>拖入文件或添加链接</strong>
                {uploading && (
                  <div className="upload-feedback" role="status">
                    正在保存：{uploading}，请稍候…
                  </div>
                )}
                {uploadFailed && (
                  <p className="error-banner" role="alert">
                    文件未上传成功，请重新选择文件重试。
                  </p>
                )}
                <p className="form-note">公共附件仅留档；关联到具体材料后，还需手动标记已准备。</p>
                <div className="button-row">
                  <Button small disabled={busy} onClick={() => file.current?.click()}>
                    选择文件
                  </Button>
                  <Button small icon={LinkIcon} onClick={() => setEvidenceFor('activity')}>
                    添加链接
                  </Button>
                </div>
                <input
                  ref={file}
                  hidden
                  type="file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = '';
                  }}
                />
              </div>
              {evidence.some((e) => !e.requirementId && e.kind !== 'submission') && (
                <Panel title="活动附件">
                  <EvidenceList
                    items={evidence.filter((e) => !e.requirementId && e.kind !== 'submission')}
                  />
                </Panel>
              )}
            </>
          )}
        </div>
        <div className="right-stack">
          <Panel title="材料准备度" className="material-summary">
            <p className="form-note">
              地点：
              {d.extractions
                .filter(
                  (c) =>
                    c.noticeId === activity.noticeId &&
                    c.kind === 'location' &&
                    c.status === 'confirmed',
                )
                .map((c) => c.value)
                .join('；') || '尚未确认，可在原通知中补充核对'}
            </p>
            <ProgressRing ready={ready} total={required.length} />
            {required.length === 0 && <p className="form-note">添加适用的必交材料后计算准备度。</p>}
          </Panel>
          <Panel title="关联任务">
            {tasks
              .filter((t) => t.status === 'todo')
              .slice(0, 3)
              .map((task) => (
                <div className="linked-task" key={task.id}>
                  <button
                    className="check-circle"
                    aria-label={`完成任务：${task.title}`}
                    disabled={busy}
                    onClick={() =>
                      void run(() => patch('tasks', task, { status: 'done' }), '任务已完成')
                    }
                  />
                  <button className="row-title" onClick={() => setEditTask(task)}>
                    {task.title.split('：')[0]}
                  </button>
                  <span className="meta">{dateLabel(task.dueDate, task.dueTime)}</span>
                </div>
              ))}
            {!tasks.some((t) => t.status === 'todo') && (
              <p className="quiet-empty">没有未完成任务。</p>
            )}
            <button className="text-button" onClick={() => setParams({ tab: 'tasks' })}>
              查看全部任务 <ArrowRight size={14} />
            </button>
          </Panel>
          <Panel title="提交与留档" className="submission-summary">
            <ReceiptText size={44} strokeWidth={1.2} />
            <strong>
              {submissions.length ? `${submissions.length} 条提交记录` : '暂无提交记录'}
            </strong>
            <Button primary onClick={() => setEvidenceFor('submission')}>
              记录提交
            </Button>
            <button
              className="text-button"
              onClick={() => navigate(`/library?activity=${activity.id}`)}
            >
              查看成果库 <ArrowRight size={16} />
            </button>
          </Panel>
        </div>
      </div>
      {addMaterial && <RequirementForm activity={activity} onClose={() => setAddMaterial(false)} />}{' '}
      {editTask && (
        <TaskForm
          activity={activity}
          task={editTask === 'new' ? undefined : editTask}
          onClose={() => setEditTask(null)}
        />
      )}{' '}
      {evidenceFor && (
        <EvidenceDialog
          activity={activity}
          requirement={typeof evidenceFor === 'object' ? evidenceFor : undefined}
          submission={evidenceFor === 'submission'}
          onClose={() => setEvidenceFor(null)}
        />
      )}{' '}
      {viewFor && (
        <Modal title={viewFor.name + ' · 关联证据'} onClose={() => setViewFor(null)}>
          <EvidenceList items={evidence.filter((e) => e.requirementId === viewFor.id)} />
          <Button
            icon={Plus}
            onClick={() => {
              setEvidenceFor(viewFor);
              setViewFor(null);
            }}
          >
            继续添加文件或链接
          </Button>
        </Modal>
      )}{' '}
      {notes && <ActivityNotes activity={activity} onClose={() => setNotes(false)} />}
    </>
  );
}
function TaskForm({
  activity,
  task,
  onClose,
}: {
  activity: Activity;
  task?: Task;
  onClose: () => void;
}) {
  const { run, busy } = useApp(),
    [title, setTitle] = useState(task?.title || ''),
    [date, setDate] = useState(task?.dueDate || ''),
    [time, setTime] = useState(task?.dueTime || '');
  return (
    <Modal title={task ? '编辑任务' : '添加任务'} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const changes = { title, dueDate: date || null, dueTime: date && time ? time : null };
          const saved = await run(
            () =>
              task
                ? patch('tasks', task, changes)
                : post('/tasks', { ...changes, activityId: activity.id }),
            '任务已保存',
          );
          if (saved) onClose();
        }}
      >
        <Field label="任务名称">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
          />
        </Field>
        <div className="form-columns">
          <Field label="截止日期（可选）">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="具体时刻（可选）">
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              disabled={!date}
            />
          </Field>
        </div>
        <p className="form-note">未注明时刻时仅保存日期。手动修改的时间不会被重新提取覆盖。</p>
        <Button primary disabled={busy}>
          保存任务
        </Button>
      </form>
    </Modal>
  );
}
function RequirementForm({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const { run, busy } = useApp(),
    [name, setName] = useState(''),
    [kind, setKind] = useState('required'),
    [condition, setCondition] = useState('');
  return (
    <Modal title="添加材料要求" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              post('/requirements', {
                activityId: activity.id,
                name,
                kind,
                condition,
                applicable: kind !== 'conditional' || activity.participation === 'team',
              }),
            '材料要求已添加',
          );
          if (saved) onClose();
        }}
      >
        <Field label="材料名称">
          <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={300} />
        </Field>
        <Field label="要求类型">
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="required">必交材料</option>
            <option value="optional">可选材料</option>
            <option value="conditional">条件性材料</option>
          </select>
        </Field>
        <Field label="适用条件（可选）">
          <input value={condition} onChange={(e) => setCondition(e.target.value)} maxLength={500} />
        </Field>
        <Button primary disabled={busy}>
          添加材料
        </Button>
      </form>
    </Modal>
  );
}
function ActivityNotes({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const { run, busy } = useApp(),
    [title, setTitle] = useState(activity.title),
    [note, setNote] = useState(activity.note),
    [participation, setParticipation] = useState(activity.participation);
  return (
    <Modal title="活动信息" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () => patch('activities', activity, { title, note, participation }),
            '活动信息已保存',
          );
          if (saved) onClose();
        }}
      >
        <Field label="活动名称">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
          />
        </Field>
        <Field label="参与方式">
          <select
            value={participation}
            onChange={(e) => setParticipation(e.target.value as 'solo' | 'team')}
          >
            <option value="solo">个人参与</option>
            <option value="team">团队参与</option>
          </select>
        </Field>
        <Field label="活动备注">
          <textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        <Button primary disabled={busy}>
          保存信息
        </Button>
      </form>
    </Modal>
  );
}
