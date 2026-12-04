import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Pencil,
  Plus,
  Search,
  Star,
  WandSparkles,
  RotateCw,
  AlertCircle,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Button, Panel, Empty, Segments, Badge, Modal, Field } from '../components';
import { useApp } from '../state';
import { patch, post, request } from '../api';
import type { Extraction, ExtractionKind, Notice } from '../../shared/types';
import { categories, kindLabels, readingLabels } from '../../shared/types';
import { dateLabel } from '../../shared/dates';
import { localSummary } from '../../shared/summary';
import { AudienceDecision } from '../AudienceControls';
import { NoticeRow } from '../NoticeRow';
import { audienceLabels } from '../../shared/audience';
import { AiConfigPrompt } from '../AiSetup';
export function Inbox({ onCapture }: { onCapture: () => void }) {
  const { data, run, busy } = useApp(),
    d = data!,
    navigate = useNavigate();
  const [params, setParams] = useSearchParams(),
    [source, setSource] = useState(''),
    [category, setCategory] = useState(params.get('category') || ''),
    [starOnly, setStarOnly] = useState(false),
    [matches, setMatches] = useState<string[] | null>(null),
    [mobilePane, setMobilePane] = useState<'list' | 'read' | 'verify'>(
      params.get('notice') ? 'read' : 'list',
    );
  const status = params.get('status') || 'pending',
    query = params.get('q') || '',
    trashView = params.get('view') === 'trash';
  const [chosenIds, setChosenIds] = useState<string[]>([]),
    [selectionMode, setSelectionMode] = useState(false),
    [audienceFilter, setAudienceFilter] = useState(''),
    [swipedId, setSwipedId] = useState(''),
    [undo, setUndo] = useState<{
      items: { id: string; version: number }[];
      expiresAt: number;
    } | null>(null);
  const actionLock = useRef(false);
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)');
    const closeSwipe = () => setSwipedId('');
    media.addEventListener('change', closeSwipe);
    return () => media.removeEventListener('change', closeSwipe);
  }, []);
  const [highlight, setHighlight] = useState<Pick<
      Extraction,
      'noticeRevision' | 'evidence' | 'start' | 'end'
    > | null>(null),
    [edit, setEdit] = useState<Extraction | null>(null),
    [manual, setManual] = useState(false),
    [editNotice, setEditNotice] = useState(false),
    [consent, setConsent] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [participation, setParticipation] = useState<'solo' | 'team'>('solo');
  const [fontSize, setFontSize] = useState(
      Number(localStorage.getItem('fragment-font-size')) || 16,
    ),
    [lineHeight, setLineHeight] = useState(
      Number(localStorage.getItem('fragment-line-height')) || 1.9,
    );
  useEffect(() => {
    localStorage.setItem('fragment-font-size', String(fontSize));
    localStorage.setItem('fragment-line-height', String(lineHeight));
  }, [fontSize, lineHeight]);
  useEffect(() => {
    let alive = true;
    setMatches(null);
    if (!query.trim() || trashView) return;
    const timer = setTimeout(() => {
      void request<{ ids: string[] }>(`/notices/search?q=${encodeURIComponent(query)}`)
        .then((result) => {
          if (alive) setMatches(result.ids);
        })
        .catch(() => {
          if (alive)
            setMatches(
              d.notices
                .filter((n) => [n.title, n.content, ...n.tags].join(' ').includes(query))
                .map((n) => n.id),
            );
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, d.notices, trashView]);
  const linkedMatches = new Set([
    ...d.tasks
      .filter((t) => t.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
      .map((t) => d.activities.find((a) => a.id === t.activityId)?.noticeId),
    ...d.requirements
      .filter((r) => r.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
      .map((r) => d.activities.find((a) => a.id === r.activityId)?.noticeId),
  ]);
  const collection = trashView ? d.trashedNotices : d.notices;
  const linkedIds = new Set(d.activities.map((a) => a.noticeId));
  const list = collection.filter(
    (n) =>
      (query
        ? trashView
          ? [n.title, n.content, ...n.tags]
              .join(' ')
              .toLocaleLowerCase()
              .includes(query.toLocaleLowerCase())
          : matches === null || matches.includes(n.id) || linkedMatches.has(n.id)
        : trashView || status === 'all' || n.readingStatus === status) &&
      (!source || n.sourceName === source) &&
      (!category || n.category === category) &&
      (!starOnly || n.starred) &&
      (params.get('includeArchived') !== '0' || n.readingStatus !== 'archived') &&
      (trashView || !audienceFilter || d.audienceAssessments[n.id]?.status === audienceFilter),
  );
  const notice = collection.find((n) => n.id === params.get('notice')) || list[0];
  const eligible = list.filter((n) => trashView || !linkedIds.has(n.id));
  const listKey = list.map((n) => n.id).join(',');
  const linkedKey = [...linkedIds].join(',');
  useEffect(() => {
    setChosenIds((old) => old.filter((id) => eligible.some((n) => n.id === id)));
    setSwipedId('');
  }, [listKey, linkedKey, trashView]);
  useEffect(() => {
    setChosenIds([]);
    setSelectionMode(false);
    setSwipedId('');
    setMobilePane(params.get('notice') ? 'read' : 'list');
  }, [trashView]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), Math.max(0, undo.expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [undo]);
  const candidates = d.extractions.filter((c) => c.noticeId === notice?.id),
    activity = d.activities.find((a) => a.noticeId === notice?.id);
  useEffect(() => {
    setSelected(
      candidates
        .filter(
          (c) =>
            c.status !== 'excluded' &&
            (!c.temporalRole || c.temporalRole === 'actionable' || c.status === 'confirmed') &&
            (c.noticeRevision === notice?.contentRevision || c.status === 'confirmed'),
        )
        .map((c) => c.id),
    );
    setHighlight(null);
  }, [notice?.id, notice?.contentRevision, d.extractions]);
  function param(key: string, value: string) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value) next.set(key, value);
      else next.delete(key);
      if (key === 'status' || key === 'view') next.delete('notice');
      return next;
    });
  }
  function locate(candidate: Pick<Extraction, 'noticeRevision' | 'evidence' | 'start' | 'end'>) {
    setHighlight(candidate);
    setMobilePane('read');
    setTimeout(
      () =>
        document.getElementById('evidence-highlight')?.scrollIntoView({
          block: 'center',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        }),
      60,
    );
  }
  async function confirm() {
    if (!notice) return;
    const saved = await run(
      () =>
        post<{ id: string }>(`/notices/${notice.id}/confirm`, {
          version: notice.version,
          ids: selected,
          candidateVersions: Object.fromEntries(
            candidates.filter((c) => selected.includes(c.id)).map((c) => [c.id, c.version]),
          ),
          participation,
          profileVersion: d.audienceProfile.version,
        }),
      activity ? '已补充确认结果，现有任务保持不变' : '活动与任务已建立',
    );
    if (saved) navigate(`/activities/${saved.id}`);
  }
  async function changeTrash(rows: Notice[], restore = trashView) {
    if (actionLock.current || busy || !rows.length) return;
    actionLock.current = true;
    try {
      const removedIds = new Set(rows.map((n) => n.id)),
        currentIndex = list.findIndex((n) => n.id === notice?.id);
      const nextNotice =
        list.slice(currentIndex + 1).find((n) => !removedIds.has(n.id)) ||
        [...list.slice(0, Math.max(0, currentIndex))].reverse().find((n) => !removedIds.has(n.id));
      const result = await run(
        () =>
          post<{ notices: Notice[]; count: number }>(`/notices/${restore ? 'restore' : 'trash'}`, {
            items: rows.map((n) => ({ id: n.id, version: n.version })),
          }),
        restore ? '通知已恢复，活动仍需核对后建立' : '',
      );
      if (!result) return;
      setChosenIds([]);
      setSwipedId('');
      if (rows.some((n) => n.id === notice?.id)) param('notice', nextNotice?.id || '');
      if (restore) setUndo(null);
      else
        setUndo({
          items: result.notices.map((n) => ({ id: n.id, version: n.version })),
          expiresAt: Date.now() + 10_000,
        });
    } finally {
      actionLock.current = false;
    }
  }
  async function undoTrash() {
    if (!undo || actionLock.current || busy) return;
    actionLock.current = true;
    try {
      const result = await run(() => post('/notices/restore', { items: undo.items }), '已撤销删除');
      if (result) setUndo(null);
    } finally {
      actionLock.current = false;
    }
  }
  const currentHighlight = highlight?.noticeRevision === notice?.contentRevision ? highlight : null;
  return (
    <>
      <div className="page-heading">
        <h1>{trashView ? '回收站' : '收件箱'}</h1>
        {trashView ? (
          <Button icon={ArrowLeft} onClick={() => param('view', '')}>
            返回收件箱
          </Button>
        ) : (
          <Button primary icon={Plus} onClick={onCapture}>
            收集通知
          </Button>
        )}
      </div>
      <div className="mobile-pane-tabs">
        <Segments
          label="收件箱视图"
          value={mobilePane}
          onChange={setMobilePane}
          options={[
            { value: 'list', label: '通知列表' },
            { value: 'read', label: '纯净阅读' },
            ...(!trashView ? [{ value: 'verify' as const, label: '提取核对' }] : []),
          ]}
        />
      </div>
      <div className={`inbox-grid pane-${mobilePane}`}>
        <Panel className="notice-list-pane">
          <div className="inbox-utilities">
            <button className="text-button" onClick={() => param('view', trashView ? '' : 'trash')}>
              <Trash2 size={15} />
              {trashView ? '返回收件箱' : `回收站 ${d.trashedNotices.length}`}
            </button>
            <button
              className="text-button"
              onClick={() => {
                setSelectionMode(!selectionMode);
                setSwipedId('');
                setChosenIds([]);
              }}
            >
              {selectionMode ? '退出多选' : '多选'}
            </button>
          </div>
          {!trashView && (
            <Segments
              label="核对状态"
              value={status}
              onChange={(v) => param('status', v)}
              options={[
                {
                  value: 'pending',
                  label: `${readingLabels.pending} ${d.notices.filter((n) => n.readingStatus === 'pending').length}`,
                },
                {
                  value: 'processed',
                  label: `${readingLabels.processed} ${d.notices.filter((n) => n.readingStatus === 'processed').length}`,
                },
                {
                  value: 'archived',
                  label: `${readingLabels.archived} ${d.notices.filter((n) => n.readingStatus === 'archived').length}`,
                },
                { value: 'all', label: `全部 ${d.notices.length}` },
              ]}
            />
          )}
          {params.get('includeArchived') === '0' && (
            <div className="inline-notice">
              已隐藏归档通知{' '}
              <button className="text-button" onClick={() => param('includeArchived', '')}>
                显示归档
              </button>
            </div>
          )}
          <div className="list-search">
            <Search size={16} />
            <input
              aria-label="在收件箱中搜索"
              placeholder="搜索正文、标签或任务"
              value={query}
              onChange={(e) => param('q', e.target.value)}
            />
          </div>
          <div className="filter-row">
            <select
              aria-label="筛选来源"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">全部来源</option>
              {[...new Set(collection.map((n) => n.sourceName))].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            {!trashView && (
              <select
                className="audience-filter"
                aria-label="筛选面向对象"
                value={audienceFilter}
                onChange={(e) => setAudienceFilter(e.target.value)}
              >
                <option value="">全部面向对象</option>
                {Object.entries(audienceLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="筛选分类"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">全部分类</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button
              className={`icon-button ${starOnly ? 'is-starred' : ''}`}
              aria-label="只看星标"
              aria-pressed={starOnly}
              onClick={() => setStarOnly(!starOnly)}
            >
              <Star size={17} />
            </button>
          </div>
          <div className="list-count">
            {query ? `检索结果 ${list.length} 条` : `共 ${list.length} 条通知`}
          </div>
          <div className={`inbox-bulk ${selectionMode ? 'selecting' : ''}`}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                aria-label="全选当前可操作通知"
                disabled={!eligible.length || busy}
                checked={
                  eligible.length > 0 &&
                  eligible.slice(0, 100).every((n) => chosenIds.includes(n.id))
                }
                onChange={(e) =>
                  setChosenIds(e.target.checked ? eligible.slice(0, 100).map((n) => n.id) : [])
                }
              />
              全选
            </label>
            <Button
              small
              disabled={!chosenIds.length || busy}
              icon={trashView ? Undo2 : Trash2}
              onClick={() => void changeTrash(eligible.filter((n) => chosenIds.includes(n.id)))}
            >
              {trashView ? '恢复' : '删除'}所选 {chosenIds.length}
            </Button>
          </div>
          <p className="inbox-gesture-note">
            {trashView
              ? '恢复后保留原核对状态，不会自动建立活动。'
              : '左滑可删除；已建立活动的通知可归档。'}
            {(selectionMode || chosenIds.length > 0) && '每批最多 100 条。'}
          </p>
          <div className="notice-list">
            {list.map((n) => (
              <NoticeRow
                key={n.id}
                notice={n}
                assessment={d.audienceAssessments[n.id]}
                active={n.id === notice?.id}
                linked={linkedIds.has(n.id)}
                checked={chosenIds.includes(n.id)}
                selecting={selectionMode}
                busy={busy}
                trash={trashView}
                open={swipedId === n.id}
                onOpen={(open) => setSwipedId(open ? n.id : '')}
                onSelect={() => {
                  param('notice', n.id);
                  setMobilePane('read');
                  setSwipedId('');
                  setHighlight(null);
                }}
                onAction={() => void changeTrash([n])}
                onCheck={(checked) =>
                  setChosenIds((old) =>
                    checked
                      ? old.length < 100
                        ? [...old, n.id]
                        : old
                      : old.filter((id) => id !== n.id),
                  )
                }
                onDeleteKey={() =>
                  void changeTrash(
                    chosenIds.length ? eligible.filter((n) => chosenIds.includes(n.id)) : [n],
                    false,
                  )
                }
              />
            ))}
          </div>
          {!list.length && (
            <Empty
              action={
                <Button small onClick={trashView ? () => param('view', '') : onCapture}>
                  {trashView ? '返回收件箱' : '收集通知'}
                </Button>
              }
            >
              {query ? '没有找到匹配内容。' : trashView ? '回收站为空。' : '这里暂时没有通知。'}
            </Empty>
          )}
        </Panel>
        <Panel className="reader-pane">
          {notice ? (
            <>
              <div className="reader-heading">
                <h2>{notice.title}</h2>
                {notice.url && (
                  <a className="button small" href={notice.url} target="_blank" rel="noreferrer">
                    查看原文 <ExternalLink size={14} />
                  </a>
                )}
              </div>
              <div className="reader-toolbar">
                <span className="meta">{notice.sourceName}</span>
                <div className="button-row">
                  <button
                    className="text-button"
                    aria-label="减小字号"
                    disabled={fontSize <= 14}
                    onClick={() => setFontSize((n) => Math.max(14, n - 1))}
                  >
                    A−
                  </button>
                  <button
                    className="text-button"
                    aria-label="增大字号"
                    disabled={fontSize >= 24}
                    onClick={() => setFontSize((n) => Math.min(24, n + 1))}
                  >
                    A＋
                  </button>
                  <select
                    aria-label="阅读行距"
                    value={lineHeight}
                    onChange={(e) => setLineHeight(Number(e.target.value))}
                  >
                    <option value={1.6}>紧凑行距</option>
                    <option value={1.9}>舒适行距</option>
                    <option value={2.2}>宽松行距</option>
                  </select>
                </div>
              </div>
              {(notice.summary || localSummary(notice.content)) && (
                <div className="summary">
                  <Badge tone="blue">
                    {notice.summary && notice.summaryOrigin !== 'local' ? 'AI 摘要' : '本地要点'}
                  </Badge>
                  <p>{notice.summary || localSummary(notice.content)}</p>
                </div>
              )}
              {highlight && !currentHighlight && (
                <div className="inline-notice" id="evidence-highlight">
                  <strong>旧正文快照中的依据</strong>
                  <p>{highlight.evidence || '此结果没有原文依据，请人工核对。'}</p>
                </div>
              )}
              <article
                className="notice-body"
                style={{ fontSize, lineHeight }}
                aria-label="通知正文"
              >
                {currentHighlight && currentHighlight.evidence ? (
                  <>
                    {notice.content.slice(0, currentHighlight.start)}
                    <mark id="evidence-highlight">
                      {notice.content.slice(currentHighlight.start, currentHighlight.end)}
                    </mark>
                    {notice.content.slice(currentHighlight.end)}
                  </>
                ) : (
                  notice.content
                )}
              </article>
              <div className="reader-tags">
                {notice.tags.map((t) => (
                  <Badge key={t}>{t}</Badge>
                ))}
              </div>
              <div className="reader-actions">
                {trashView ? (
                  <>
                    <p className="form-note">已移入回收站。恢复后才能核对、编辑或建立活动。</p>
                    <Button
                      small
                      icon={Undo2}
                      disabled={busy}
                      onClick={() => void changeTrash([notice], true)}
                    >
                      恢复此通知
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      className={`icon-button ${notice.starred ? 'is-starred' : ''}`}
                      aria-label={notice.starred ? '取消星标' : '添加星标'}
                      onClick={() =>
                        void run(
                          () => patch('notices', notice, { starred: !notice.starred }),
                          '星标已更新',
                        )
                      }
                    >
                      <Star size={19} fill={notice.starred ? 'currentColor' : 'none'} />
                    </button>
                    <Button small icon={Pencil} onClick={() => setEditNotice(true)}>
                      编辑
                    </Button>
                    <select
                      aria-label="修改核对状态"
                      disabled={busy}
                      value={notice.readingStatus}
                      onChange={(e) =>
                        void run(
                          () => patch('notices', notice, { readingStatus: e.target.value }),
                          '核对状态已更新，活动任务不受影响',
                        )
                      }
                    >
                      {Object.entries(readingLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    {activity && (
                      <button
                        className="text-button"
                        onClick={() => navigate(`/activities/${activity.id}`)}
                      >
                        关联活动 <ArrowRight size={15} />
                      </button>
                    )}
                    <Button
                      small
                      icon={Trash2}
                      disabled={busy || Boolean(activity)}
                      title={activity ? '已建立活动，请归档通知或前往工作台' : '移入回收站'}
                      onClick={() => void changeTrash([notice], false)}
                    >
                      删除此通知
                    </Button>
                  </>
                )}
              </div>
            </>
          ) : (
            <Empty>选择一篇通知，开始阅读和核对。</Empty>
          )}
        </Panel>
        <Panel
          title={trashView ? '回收站说明' : '提取核对'}
          action={
            notice && !trashView ? (
              <button className="text-button" onClick={() => setConsent(true)}>
                <WandSparkles size={16} />
                AI 辅助
              </button>
            ) : undefined
          }
          className="verify-pane"
        >
          {notice && !trashView ? (
            <>
              {d.audienceAssessments[notice.id] && (
                <AudienceDecision
                  notice={notice}
                  assessment={d.audienceAssessments[notice.id]}
                  linked={Boolean(activity)}
                  onLocate={(e) =>
                    locate({
                      noticeRevision: notice.contentRevision,
                      evidence: e.text,
                      start: e.start,
                      end: e.end,
                    })
                  }
                />
              )}
              <div className="verification-toolbar">
                <Badge tone="blue">规则提取</Badge>
                <button
                  className="text-button"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => post(`/notices/${notice.id}/extract`),
                      '规则提取已完成，人工修改已保留',
                    )
                  }
                >
                  <RotateCw size={14} />
                  重新提取
                </button>
              </div>
              <AiConfigPrompt />
              {/材料/.test(notice.content) && !candidates.some((c) => c.kind === 'material') && (
                <p className="form-note">
                  原文提到材料，但未识别出明确名称，请核对后补充材料要求。
                </p>
              )}
              <div className="candidate-list">
                {candidates.map((c) => (
                  <div
                    className={`candidate ${c.status === 'excluded' ? 'excluded' : ''}`}
                    key={c.id}
                  >
                    <div className="candidate-heading">
                      <label className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={selected.includes(c.id)}
                          disabled={c.status === 'excluded'}
                          onChange={(e) =>
                            setSelected((old) =>
                              e.target.checked ? [...old, c.id] : old.filter((id) => id !== c.id),
                            )
                          }
                        />
                        <strong>{c.actionLabel || kindLabels[c.kind]}</strong>
                      </label>
                      <Badge tone={c.status === 'confirmed' ? 'blue' : 'warm'}>
                        {c.status === 'confirmed'
                          ? '已确认'
                          : c.status === 'excluded'
                            ? '已排除'
                            : '待确认'}
                      </Badge>
                    </div>
                    <button className="candidate-value" onClick={() => setEdit(c)}>
                      <span>{c.date ? dateLabel(c.date, c.time, true) : c.value}</span>
                      <Pencil size={15} />
                    </button>
                    <div className="candidate-foot">
                      <span>
                        {c.temporalRole === 'historical'
                          ? '历史提及 · 默认不生成待办 '
                          : c.temporalRole === 'signature'
                            ? '落款信息 · 默认不生成任务 '
                            : ''}
                        {c.inferredYear
                          ? '年份按通知日期推定'
                          : c.origin === 'ai'
                            ? 'AI 候选'
                            : c.origin === 'manual'
                              ? '人工补充'
                              : ''}
                        {c.condition ? ` · ${c.condition}` : ''}
                      </span>
                      <button className="text-button" onClick={() => locate(c)}>
                        定位原文
                      </button>
                    </div>
                    {c.inferenceNote && <p className="form-note">{c.inferenceNote}</p>}
                    {c.status === 'pending' && (
                      <button
                        className="text-button"
                        disabled={busy}
                        onClick={() =>
                          void run(
                            () => patch('extractions', c, { status: 'excluded' }),
                            '候选已排除，未生成任务',
                          )
                        }
                      >
                        排除此项
                      </button>
                    )}
                    {c.noticeRevision !== notice.contentRevision && (
                      <span className="meta">来自旧正文快照</span>
                    )}
                  </div>
                ))}
              </div>
              {!candidates.length && <Empty>没有可靠候选，可手动补充后再创建活动。</Empty>}
              <div className="verify-bottom">
                <Button small icon={Plus} onClick={() => setManual(true)}>
                  补充结果
                </Button>
                <Field label="参与方式">
                  <select
                    value={participation}
                    onChange={(e) => setParticipation(e.target.value as 'solo' | 'team')}
                  >
                    <option value="solo">个人参与</option>
                    <option value="team">团队参与</option>
                  </select>
                </Field>
                <Button
                  primary
                  disabled={
                    busy || (!activity && d.audienceAssessments[notice.id]?.status === 'unmatched')
                  }
                  icon={Check}
                  onClick={() => void confirm()}
                >
                  {busy ? '正在确认…' : activity ? '确认并补充活动' : '确认并创建活动'}
                </Button>
              </div>
            </>
          ) : (
            <Empty>
              {trashView
                ? '回收站内容保留原文和候选。恢复后可继续核对，不会自动建立活动。'
                : '录入后将显示可核对的时间与材料要求。'}
            </Empty>
          )}
        </Panel>
      </div>
      {undo && (
        <div className="undo-notice" role="status">
          <span>已将 {undo.items.length} 条通知移入回收站</span>
          <Button small disabled={busy} onClick={() => void undoTrash()}>
            撤销
          </Button>
          <button className="icon-button" aria-label="关闭撤销提示" onClick={() => setUndo(null)}>
            <X size={17} />
          </button>
        </div>
      )}
      {edit && <CandidateEditor candidate={edit} onClose={() => setEdit(null)} />}{' '}
      {manual && notice && <ManualCandidate notice={notice} onClose={() => setManual(false)} />}{' '}
      {editNotice && notice && (
        <NoticeEditor notice={notice} onClose={() => setEditNotice(false)} />
      )}{' '}
      {consent && notice && (
        <Modal title="使用 AI 辅助提取" onClose={() => setConsent(false)}>
          <p>
            将把“{notice.title}”的标题和全部正文发送给
            DeepSeek，用于摘要、标签和字段提取。附件与其他通知不会随本次请求发送。
          </p>
          <p className="form-note">
            AI 候选仍需核对。未配置 Key 或服务失败时，现有规则结果和手动操作继续可用。
          </p>
          <div className="form-actions">
            <Button
              onClick={() => {
                setConsent(false);
                navigate('/settings?tab=ai');
              }}
            >
              配置 AI
            </Button>
            <Button
              primary
              disabled={busy}
              icon={WandSparkles}
              onClick={async () => {
                setConsent(false);
                await run(
                  () => post(`/notices/${notice.id}/ai`, { consent: true }),
                  'AI 候选已生成，请核对原文',
                );
              }}
            >
              同意发送并提取
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
function CandidateEditor({
  candidate: c,
  onClose,
}: {
  candidate: Extraction;
  onClose: () => void;
}) {
  const { run, busy } = useApp(),
    [kind, setKind] = useState(c.kind),
    [value, setValue] = useState(c.value),
    [date, setDate] = useState(c.date || ''),
    [time, setTime] = useState(c.time || ''),
    [condition, setCondition] = useState(c.condition),
    [status, setStatus] = useState(c.status);
  const [temporalRole, setTemporalRole] = useState(c.temporalRole || 'actionable');
  const isDate = ['registration', 'submission', 'start', 'end', 'other'].includes(kind);
  return (
    <Modal title="修改提取结果" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              patch('extractions', c, {
                kind,
                value: isDate ? date : value,
                date: isDate ? date : null,
                time: isDate && time ? time : null,
                condition,
                status,
                temporalRole,
              }),
            '候选结果已修改；现有任务日期保持不变',
          );
          if (saved) onClose();
        }}
      >
        <Field label="字段类型">
          <select value={kind} onChange={(e) => setKind(e.target.value as ExtractionKind)}>
            {Object.entries(kindLabels).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {isDate ? (
          <>
            <Field label="时间用途">
              <select
                aria-label="时间用途"
                value={temporalRole}
                onChange={(e) =>
                  setTemporalRole(e.target.value as Extraction['temporalRole'] & string)
                }
              >
                <option value="actionable">行动时间</option>
                <option value="signature">落款信息</option>
                <option value="historical">历史提及</option>
              </select>
            </Field>
            <div className="form-columns">
              <Field label="日期">
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label="具体时刻（原文未注明则留空）">
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
            </div>
          </>
        ) : (
          <Field label="候选内容">
            <input
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={300}
            />
          </Field>
        )}
        <Field label="适用条件（可选）">
          <input value={condition} onChange={(e) => setCondition(e.target.value)} maxLength={500} />
        </Field>
        <Field label="候选状态">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as Extraction['status'])}
          >
            <option value="pending">待确认</option>
            <option value="excluded">排除本条</option>
            {c.status === 'confirmed' && <option value="confirmed">已确认</option>}
          </select>
        </Field>
        <blockquote>{c.evidence || '无原文依据，需人工核对。'}</blockquote>
        <Button primary disabled={busy}>
          保存修改
        </Button>
      </form>
    </Modal>
  );
}
function ManualCandidate({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const { run, busy } = useApp(),
    [kind, setKind] = useState<ExtractionKind>('other'),
    [value, setValue] = useState(''),
    [date, setDate] = useState(''),
    [time, setTime] = useState(''),
    [evidence, setEvidence] = useState(''),
    [condition, setCondition] = useState('');
  const isDate = ['registration', 'submission', 'start', 'end', 'other'].includes(kind);
  return (
    <Modal title="补充提取结果" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              post('/extractions', {
                noticeId: notice.id,
                kind,
                value: isDate ? date : value,
                date: isDate ? date : null,
                time: isDate && time ? time : null,
                evidence,
                condition,
              }),
            '候选已补充，确认后写入活动',
          );
          if (saved) onClose();
        }}
      >
        <Field label="字段类型">
          <select value={kind} onChange={(e) => setKind(e.target.value as ExtractionKind)}>
            {Object.entries(kindLabels).map(([v, l]) => (
              <option value={v} key={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        {isDate ? (
          <div className="form-columns">
            <Field label="日期">
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="具体时刻（可选）">
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
        ) : (
          <Field label="内容">
            <input
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
              maxLength={300}
            />
          </Field>
        )}
        <Field label="原文依据（从正文复制，可留空）">
          <textarea rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)} />
        </Field>
        <Field label="适用条件（可选）">
          <input value={condition} onChange={(e) => setCondition(e.target.value)} />
        </Field>
        <Button primary disabled={busy}>
          补充候选
        </Button>
      </form>
    </Modal>
  );
}
function NoticeEditor({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const { run, busy } = useApp(),
    [title, setTitle] = useState(notice.title),
    [content, setContent] = useState(notice.content),
    [category, setCategory] = useState(notice.category),
    [tags, setTags] = useState(notice.tags.join('，'));
  return (
    <Modal title="编辑通知" onClose={onClose} wide>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              patch('notices', notice, {
                title,
                content,
                category,
                tags: tags
                  .split(/[，,]/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              }),
            '通知已保存，旧正文快照和任务修改已保留',
          );
          if (saved) onClose();
        }}
      >
        <Field label="标题">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
          />
        </Field>
        <div className="form-columns">
          <Field label="分类">
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="标签（逗号分隔）">
            <input value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
        </div>
        <Field label="正文">
          <textarea
            required
            rows={12}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={200000}
          />
        </Field>
        <Button primary disabled={busy}>
          保存通知
        </Button>
      </form>
    </Modal>
  );
}
