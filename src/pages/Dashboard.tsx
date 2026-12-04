import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ChevronRight,
  FileText,
  Plus,
  Clipboard,
  Upload,
  CalendarDays,
  Inbox,
} from 'lucide-react';
import {
  Button,
  Panel,
  Empty,
  Segments,
  TaskRow,
  MaterialSummary,
  CaptureDialog,
  Badge,
} from '../components';
import { useApp } from '../state';
import { post } from '../api';
import { addDays, dateLabel, sortTasks, today, timezone } from '../../shared/dates';
import { statistics } from '../../shared/statistics';
import { readingLabels } from '../../shared/types';
import { AiConfigPrompt } from '../AiSetup';
import { materialActivities } from '../../shared/materials';
export function Dashboard({ onCapture }: { onCapture: () => void }) {
  const { data, run, workspace, busy } = useApp();
  const d = data!,
    navigate = useNavigate(),
    [filter, setFilter] = useState<'today' | 'soon' | 'all'>('all'),
    [content, setContent] = useState(''),
    [compose, setCompose] = useState(false);
  const s = statistics(d),
    day = today();
  const open = sortTasks(d.tasks.filter((t) => t.status === 'todo'));
  const visible = open.filter((t) =>
    filter === 'today'
      ? t.dueDate === day
      : filter === 'soon'
        ? t.dueDate && t.dueDate >= day && t.dueDate <= addDays(day, 7)
        : true,
  );
  const [materialId, setMaterialId] = useState(
    () => localStorage.getItem(`fragment-material-activity-${workspace}`) || '',
  );
  const eligible = materialActivities(d);
  const activity = eligible.find((a) => a.id === materialId) || eligible[0],
    requirements = d.requirements.filter((r) => r.activityId === activity?.id);
  const recent = [...d.notices]
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
      .slice(0, 3),
    nodes = open.filter((t) => t.dueDate).slice(0, 4);
  return (
    <>
      <div className="page-heading">
        <div className="heading-inline">
          <h1>今日行动</h1>
          <span className="heading-date">
            {new Intl.DateTimeFormat('zh-CN', {
              timeZone: timezone,
              year: 'numeric',
              month: 'long',
              day: 'numeric',
              weekday: 'long',
            }).format(new Date())}
          </span>
        </div>
        <Button primary icon={Plus} onClick={onCapture}>
          收集通知
        </Button>
      </div>
      <AiConfigPrompt />
      <div className="kpi-strip">
        <button onClick={() => navigate('/inbox?status=pending')}>
          <span>待核对通知</span>
          <strong>{s.pending}</strong>
        </button>
        <button onClick={() => setFilter('today')}>
          <span>今日待办</span>
          <strong>{s.today}</strong>
        </button>
        <button onClick={() => navigate('/activities?view=missing')}>
          <span>待补材料</span>
          <strong>{s.missing}</strong>
        </button>
      </div>
      <div className="dashboard-grid">
        <div className="main-stack">
          <Panel
            title="接下来要做"
            action={
              <Segments
                label="任务时间筛选"
                options={[
                  { value: 'today', label: '今日' },
                  { value: 'soon', label: '近期' },
                  { value: 'all', label: '全部' },
                ]}
                value={filter}
                onChange={setFilter}
              />
            }
            className="next-actions"
          >
            {visible.length ? (
              <div className="task-list">
                {visible.slice(0, 3).map((task) => (
                  <TaskRow key={task.id} task={task} />
                ))}
              </div>
            ) : (
              <Empty
                action={
                  <Button small onClick={() => navigate('/inbox')}>
                    去核对通知 <ArrowRight size={15} />
                  </Button>
                }
              >
                {filter === 'today'
                  ? '今天没有待办，看看近期安排。'
                  : '核对一篇通知，建立第一项行动。'}
              </Empty>
            )}
            {visible.length > 3 && (
              <button className="text-button" onClick={() => navigate('/activities')}>
                查看全部 {visible.length} 项任务 <ArrowRight size={15} />
              </button>
            )}
          </Panel>
          <Panel title="收集通知" className="capture-panel">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setCompose(true);
              }}
            >
              <input
                aria-label="快速收集通知正文"
                placeholder="粘贴通知，或添加网页链接"
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              <div className="capture-actions">
                <div className="button-row">
                  <Button type="button" small icon={Clipboard} onClick={() => setCompose(true)}>
                    粘贴文本
                  </Button>
                  <Button type="button" small icon={Upload} onClick={onCapture}>
                    导入文件
                  </Button>
                </div>
                <button className="button icon-only" aria-label="继续收集通知" type="submit">
                  <ArrowRight size={22} />
                </button>
              </div>
            </form>
          </Panel>
          <Panel
            title="最近收集"
            action={
              d.notices.length > 0 ? (
                <button className="text-button" onClick={() => navigate('/inbox')}>
                  全部 <ChevronRight size={15} />
                </button>
              ) : undefined
            }
          >
            {recent.length ? (
              <div className="recent-list">
                {recent.map((notice) => (
                  <button
                    className="raised-row recent-row"
                    key={notice.id}
                    onClick={() => navigate(`/inbox?notice=${notice.id}`)}
                  >
                    <FileText size={19} />
                    <strong>{notice.title}</strong>
                    <Badge tone={notice.readingStatus === 'pending' ? 'warm' : 'neutral'}>
                      {readingLabels[notice.readingStatus]}
                    </Badge>
                    <ChevronRight size={17} />
                  </button>
                ))}
              </div>
            ) : (
              <Empty
                action={
                  workspace === 'demo' ? (
                    <Button
                      small
                      disabled={busy}
                      onClick={() =>
                        void run(() => post('/demo/import'), '10 条仿真通知已导入演示空间')
                      }
                    >
                      导入演示样例
                    </Button>
                  ) : (
                    <Button small onClick={onCapture}>
                      收集第一篇通知
                    </Button>
                  )
                }
              >
                把散落的通知，放进同一个匣子。
              </Empty>
            )}
          </Panel>
        </div>
        <div className="right-stack">
          <MaterialSummary
            activity={activity}
            requirements={requirements}
            activities={eligible}
            onSelect={(id) => {
              setMaterialId(id);
              localStorage.setItem(`fragment-material-activity-${workspace}`, id);
            }}
          />
          <Panel title="近期节点" className="timeline-panel">
            {nodes.length ? (
              <ol className="timeline">
                {nodes.map((task) => (
                  <li key={task.id}>
                    <span className="timeline-dot" />
                    <button onClick={() => navigate(`/activities/${task.activityId}?tab=tasks`)}>
                      <time>{task.dueDate?.slice(5).replace('-', '.')}</time>
                      <span>{task.title.split('：')[0]}</span>
                      {task.dueTime && <small>{task.dueTime}</small>}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="quiet-empty">
                <CalendarDays size={23} />
                <p>已确认的时间节点会显示在这里。</p>
              </div>
            )}
            <button className="text-button" onClick={() => navigate('/calendar')}>
              查看日历 <ArrowRight size={15} />
            </button>
          </Panel>
          {s.overdue > 0 && (
            <div className="small-notice">
              <span className="status-dot amber" />
              {s.overdue} 项任务已逾期，可在活动工作台继续处理。
            </div>
          )}
        </div>
      </div>
      {workspace === 'demo' && d.notices.length === 0 && (
        <div className="demo-callout">
          <Inbox size={24} />
          <div>
            <strong>试走一次完整流程</strong>
            <p>导入 10 条仿真通知，体验核对、任务与材料准备。</p>
          </div>
          <Button
            disabled={busy}
            onClick={() => void run(() => post('/demo/import'), '演示样例已导入')}
          >
            导入样例
          </Button>
        </div>
      )}
      {compose && <CaptureDialog initial={content} onClose={() => setCompose(false)} />}
    </>
  );
}
