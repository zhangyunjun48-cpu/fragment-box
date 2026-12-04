import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Plus,
  Search,
  FileText,
  CalendarDays,
  Link as LinkIcon,
  Award,
  ReceiptText,
} from 'lucide-react';
import { useApp } from '../state';
import { download } from '../api';
import { Button, Panel, Empty, Badge, TaskRow, EvidenceDialog, EvidenceList } from '../components';
import { addDays, sortTasks, today, dateLabel } from '../../shared/dates';
import { stages } from '../../shared/types';
import { statistics } from '../../shared/statistics';
import { statisticsScope } from '../../shared/statistics-scope';
export function CalendarPage() {
  const { data, run } = useApp(),
    d = data!,
    navigate = useNavigate(),
    day = today(),
    [month, setMonth] = useState(day.slice(0, 7)),
    [selected, setSelected] = useState(day);
  const first = month + '-01',
    weekday = (new Date(first + 'T12:00:00+08:00').getUTCDay() + 6) % 7,
    days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate(),
    count = Math.ceil((weekday + days) / 7) * 7;
  const tasks = sortTasks(d.tasks.filter((t) => t.dueDate === selected));
  function change(delta: number) {
    const next = new Date(first + 'T12:00:00+08:00');
    next.setUTCMonth(next.getUTCMonth() + delta);
    const m = today(next).slice(0, 7);
    setMonth(m);
    setSelected(m + '-01');
  }
  return (
    <>
      <div className="page-heading">
        <h1>日历</h1>
        <Button
          icon={Download}
          onClick={() =>
            void run(() => download('/calendar.ics', 'fragment-box.ics'), '日历已导出')
          }
        >
          导出全部 ICS
        </Button>
      </div>
      <div className="calendar-layout">
        <Panel className="calendar-panel">
          <div className="calendar-toolbar">
            <div className="button-row">
              <button className="icon-button" aria-label="上个月" onClick={() => change(-1)}>
                <ChevronLeft size={21} />
              </button>
              <h2>
                {Number(month.slice(0, 4))}年{Number(month.slice(5, 7))}月
              </h2>
              <button className="icon-button" aria-label="下个月" onClick={() => change(1)}>
                <ChevronRight size={21} />
              </button>
            </div>
            <Button
              small
              onClick={() => {
                setMonth(day.slice(0, 7));
                setSelected(day);
              }}
            >
              回到今天
            </Button>
          </div>
          <div className="calendar-weekdays">
            {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
              <span key={w}>周{w}</span>
            ))}
          </div>
          <div className="calendar-grid">
            {Array.from({ length: count }, (_, i) => {
              const date = addDays(first, i - weekday),
                nodes = d.tasks.filter((t) => t.dueDate === date);
              return (
                <button
                  key={date}
                  className={`calendar-day ${date.slice(0, 7) !== month ? 'outside' : ''} ${selected === date ? 'selected' : ''} ${date === day ? 'today' : ''}`}
                  aria-label={`${date}，${nodes.length} 个节点`}
                  aria-pressed={selected === date}
                  onClick={() => setSelected(date)}
                >
                  <time>{Number(date.slice(8))}</time>
                  <div>
                    {nodes.slice(0, 2).map((t) => (
                      <span className={t.status === 'done' ? 'done' : ''} key={t.id}>
                        {t.title.split('：')[0]}
                      </span>
                    ))}
                    {nodes.length > 2 && <small>另 {nodes.length - 2} 项</small>}
                  </div>
                  {nodes.length > 0 && <i className="calendar-mobile-dot" />}
                </button>
              );
            })}
          </div>
        </Panel>
        <div className="right-stack">
          <Panel title={dateLabel(selected)}>
            {tasks.length ? (
              tasks.map((t) => (
                <div className="calendar-node" key={t.id}>
                  <Badge tone={t.status === 'done' ? 'neutral' : 'blue'}>
                    {t.dueTime || '全天'}
                  </Badge>
                  <button
                    className="row-title"
                    onClick={() => navigate(`/activities/${t.activityId}?tab=tasks`)}
                  >
                    {t.title}
                  </button>
                  <span className="meta">
                    {t.dueTime ? '具体时刻 · 北京时间' : '仅日期，未补造具体时刻'}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => {
                      const a = d.activities.find((a) => a.id === t.activityId);
                      navigate(`/inbox?notice=${a?.noticeId}`);
                    }}
                  >
                    回看原通知 <ArrowRight size={14} />
                  </button>
                </div>
              ))
            ) : (
              <Empty>当天没有已确认的节点。</Empty>
            )}
          </Panel>
          <div className="small-notice">
            <CalendarDays size={18} />
            <p>
              站内提醒依赖页面打开；来源自动更新依赖本地服务运行。导出 ICS
              后，由日历应用按其提醒设置通知。
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
export function Library() {
  const { data } = useApp(),
    navigate = useNavigate(),
    [params, setParams] = useSearchParams(),
    [query, setQuery] = useState(''),
    [kind, setKind] = useState(''),
    [add, setAdd] = useState(false);
  const d = statisticsScope(data!, params.get('includeArchived') !== '0');
  const activityId = params.get('activity') || '',
    activity = d.activities.find((a) => a.id === activityId);
  const items = d.evidence.filter(
    (e) =>
      (!activityId || e.activityId === activityId) &&
      (!kind || e.kind === kind) &&
      [e.title, e.note, d.activities.find((a) => a.id === e.activityId)?.title]
        .join(' ')
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
  );
  const grouped = [...new Set(items.map((e) => e.activityId))];
  return (
    <>
      <div className="page-heading">
        <h1>成果库</h1>
        <Button icon={Plus} onClick={() => (activity ? setAdd(true) : navigate('/activities'))}>
          添加成果材料
        </Button>
      </div>
      <Panel className="library-toolbar">
        <div className="list-search">
          <Search size={17} />
          <input
            aria-label="搜索成果材料"
            placeholder="搜索文件、回执与活动"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="筛选活动"
          value={activityId}
          onChange={(e) => setParams(e.target.value ? { activity: e.target.value } : {})}
        >
          <option value="">全部活动</option>
          {d.activities.map((a) => (
            <option key={a.id} value={a.id}>
              {a.title}
            </option>
          ))}
        </select>
        <select aria-label="筛选成果类型" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">全部类型</option>
          <option value="file">作品与文件</option>
          <option value="link">外部链接</option>
          <option value="submission">提交回执</option>
          <option value="certificate">获奖证书</option>
        </select>
        <span className="meta">共 {items.length} 项</span>
      </Panel>
      {grouped.length ? (
        <div className="library-groups">
          {grouped.map((id) => {
            const a = d.activities.find((a) => a.id === id)!;
            return (
              <Panel
                key={id}
                title={a.title}
                action={
                  <button className="text-button" onClick={() => navigate(`/activities/${id}`)}>
                    打开活动 <ArrowRight size={15} />
                  </button>
                }
              >
                <EvidenceList items={items.filter((e) => e.activityId === id)} />
              </Panel>
            );
          })}
        </div>
      ) : (
        <Panel>
          <Empty action={<Button onClick={() => navigate('/activities')}>前往活动工作台</Button>}>
            {query || kind ? '没有匹配的成果材料。' : '上传作品、保存回执和证书后，在这里找回。'}
          </Empty>
        </Panel>
      )}
      {add && activity && <EvidenceDialog activity={activity} onClose={() => setAdd(false)} />}
    </>
  );
}
export function Statistics() {
  const { data } = useApp(),
    navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const includeArchived = params.get('includeArchived') !== '0';
  const d = statisticsScope(data!, includeArchived),
    s = statistics(d);
  const navigateScoped = (path: string) =>
    navigate(
      path + (includeArchived ? '' : (path.includes('?') ? '&' : '?') + 'includeArchived=0'),
    );
  const maximum = Math.max(1, ...s.week.map((p) => p.count)),
    categoryMax = Math.max(1, ...Object.values(s.categories));
  return (
    <>
      <div className="page-heading">
        <h1>统计</h1>
        <Badge tone="blue">{d.workspace === 'demo' ? '演示空间' : '个人空间'}</Badge>
      </div>
      <div className="statistics-scope">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={!includeArchived}
            onChange={(e) => setParams(e.target.checked ? { includeArchived: '0' } : {})}
          />
          隐藏已归档
        </label>
        <span className="meta">
          {includeArchived
            ? '统计全部记录，包含已归档'
            : `已隐藏 ${data!.notices.filter((n) => n.readingStatus === 'archived').length} 条归档通知、${data!.activities.filter((a) => a.stage === 'archived').length} 个归档活动`}
        </span>
      </div>
      <div className="kpi-strip stats-kpis">
        <button onClick={() => navigateScoped('/inbox?status=all')}>
          <span>已收集通知</span>
          <strong>{s.total}</strong>
        </button>
        <button onClick={() => navigateScoped('/inbox?status=pending')}>
          <span>待核对通知</span>
          <strong>{s.pending}</strong>
        </button>
        <button onClick={() => navigateScoped('/activities?view=open')}>
          <span>未完成任务</span>
          <strong>{s.open}</strong>
        </button>
        <button onClick={() => navigateScoped('/activities?view=missing')}>
          <span>待补材料</span>
          <strong>{s.missing}</strong>
        </button>
      </div>
      <div className="stats-grid">
        <Panel
          title="本周处理通知"
          action={<span className="meta">共 {s.processedThisWeek} 条</span>}
        >
          <div
            className="week-chart"
            role="img"
            aria-label={`本周每天处理量：${s.week.map((p) => p.date + ' ' + p.count + '条').join('，')}`}
          >
            {s.week.map((point, i) => (
              <div className="week-column" key={point.date}>
                <span>{point.count}</span>
                <div className="bar-space">
                  <div
                    className="week-bar"
                    style={{ height: `${(point.count / maximum) * 100}%` }}
                  />
                </div>
                <small>{['周一', '周二', '周三', '周四', '周五', '周六', '周日'][i]}</small>
              </div>
            ))}
          </div>
          <p className="form-note">按通知的实际处理日期计数，北京时间周一至周日。</p>
        </Panel>
        <Panel title="通知分类">
          {Object.keys(s.categories).length ? (
            <div className="category-bars">
              {Object.entries(s.categories)
                .sort((a, b) => b[1] - a[1])
                .map(([name, count]) => (
                  <button
                    key={name}
                    onClick={() =>
                      navigateScoped(`/inbox?status=all&category=${encodeURIComponent(name)}`)
                    }
                  >
                    <span>{name}</span>
                    <div>
                      <i style={{ width: `${(count / categoryMax) * 100}%` }} />
                    </div>
                    <strong>{count}</strong>
                  </button>
                ))}
            </div>
          ) : (
            <Empty>收集第一篇通知后显示分类分布。</Empty>
          )}
        </Panel>
        <Panel title="活动阶段">
          <div className="stage-statistics">
            {Object.entries(stages)
              .filter(([value]) => includeArchived || value !== 'archived')
              .map(([value, label]) => (
                <button key={value} onClick={() => navigateScoped(`/activities?stage=${value}`)}>
                  <span>{label}</span>
                  <strong>{s.stages[value]}</strong>
                  <ChevronRight size={15} />
                </button>
              ))}
          </div>
        </Panel>
        <Panel title="任务与材料">
          <p className="form-note">
            {includeArchived
              ? '统计全部活动，包含已归档活动；首页圆环显示所选单个活动。'
              : '仅统计未归档活动；关联任务与材料使用同一范围。'}
          </p>
          <div className="metric-list">
            <button onClick={() => navigateScoped('/activities?view=upcoming')}>
              <span>未来 7 天待办</span>
              <strong>{s.upcoming}</strong>
            </button>
            <button onClick={() => navigateScoped('/activities?view=overdue')}>
              <span>逾期未完成</span>
              <strong className={s.overdue ? 'overdue' : ''}>{s.overdue}</strong>
            </button>
            <button onClick={() => navigateScoped('/activities?view=done')}>
              <span>已完成任务</span>
              <strong>{d.tasks.filter((t) => t.status === 'done').length}</strong>
            </button>
            <button onClick={() => navigateScoped('/activities?view=ready')}>
              <span>已准备必交材料</span>
              <strong>
                {s.ready}
                <small> / {s.required}</small>
              </strong>
            </button>
            <button onClick={() => navigateScoped('/library')}>
              <span>留档文件与链接</span>
              <strong>{d.evidence.length}</strong>
            </button>
          </div>
        </Panel>
      </div>
    </>
  );
}
