import { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronRight,
  FileText,
  Link as LinkIcon,
  Plus,
  Upload,
  X,
  ExternalLink,
  Trash2,
  LoaderCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Activity, Evidence, Requirement, Task, Notice } from '../shared/types';
import { dateLabel, overdue } from '../shared/dates';
import { materialProgress } from '../shared/materials';
import { useApp } from './state';
import { post, patch, request, download, ApiError } from './api';
export function Button({
  children,
  icon: Icon,
  primary = false,
  small = false,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon;
  primary?: boolean;
  small?: boolean;
}) {
  return (
    <button
      {...props}
      className={`button ${primary ? 'primary' : ''} ${small ? 'small' : ''} ${className}`}
    >
      {Icon && <Icon size={small ? 16 : 19} strokeWidth={1.8} />}
      <span>{children}</span>
    </button>
  );
}
export function Panel({
  title,
  children,
  action,
  className = '',
}: {
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {title && (
        <div className="panel-head">
          <h2>{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Empty({
  children,
  action,
}: {
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-mark">
        <FileText size={28} strokeWidth={1.3} />
      </div>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'warm' | 'blue' | 'danger';
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Segments<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          className={value === option.value ? 'selected' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
  dismissible = true,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal ${wide ? 'wide' : ''}`}
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
          ),
        ].filter((el) => el.getClientRects().length > 0);
        const first = controls[0],
          last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first && last) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last && first) {
          event.preventDefault();
          first.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-inner">
        <div className="panel-head">
          <h2 id={id}>{title}</h2>
          <button
            className="icon-button"
            aria-label="关闭弹窗"
            disabled={!dismissible}
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [working, setWorking] = useState(false),
    [error, setError] = useState('');
  const locked = useRef(false);
  async function confirm() {
    if (locked.current) return;
    locked.current = true;
    setWorking(true);
    setError('');
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError((failure as Error).message || '操作未完成，请重试');
    } finally {
      locked.current = false;
      setWorking(false);
    }
  }
  return (
    <Modal
      title={title}
      dismissible={!working}
      onClose={() => {
        if (!locked.current) onClose();
      }}
    >
      {children}
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {working && <p role="status">正在{confirmLabel}，请稍候…</p>}
      <div className="form-actions">
        <Button type="button" disabled={working} onClick={onClose}>
          取消
        </Button>
        <Button
          type="button"
          primary
          disabled={working}
          icon={working ? LoaderCircle : undefined}
          onClick={() => void confirm()}
        >
          {working ? '处理中…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function ProgressRing({ ready, total }: { ready: number; total: number }) {
  const ratio = total ? ready / total : 0;
  const gradient = useId();
  return (
    <div className="progress-ring" role="img" aria-label={`材料已准备 ${ready} 项，共 ${total} 项`}>
      <div className="ring-track" />
      <svg className="ring-arc" viewBox="0 0 220 220" aria-hidden="true">
        <defs>
          <linearGradient
            id={gradient}
            gradientUnits="userSpaceOnUse"
            x1="220"
            y1="110"
            x2="0"
            y2="110"
          >
            <stop offset="0" stopColor="#d3f0f3" />
            <stop offset=".48" stopColor="#8dcee8" />
            <stop offset="1" stopColor="#0753ac" />
          </linearGradient>
        </defs>
        <circle
          className="ring-value"
          cx="110"
          cy="110"
          r="93"
          pathLength="100"
          fill="none"
          stroke={`url(#${gradient})`}
          strokeWidth="19"
          strokeLinecap="round"
          strokeDasharray={`${ratio * 100} 100`}
          transform="rotate(-90 110 110)"
          opacity={ratio ? 1 : 0}
        />
      </svg>
      {ratio > 0 && (
        <span
          className="ring-knob"
          style={{
            transform: `rotate(${ratio * 360}deg) translateY(calc(-1 * var(--ring-radius))) rotate(-${ratio * 360}deg)`,
          }}
        />
      )}
      <div className="ring-center">
        <strong>
          {ready}
          <span> / {total}</span>
        </strong>
      </div>
    </div>
  );
}
export function MaterialSummary({
  activity,
  requirements,
  activities = [],
  onSelect,
}: {
  activity?: Activity;
  requirements: Requirement[];
  activities?: Activity[];
  onSelect?: (id: string) => void;
}) {
  const navigate = useNavigate();
  const { required, ready } = materialProgress(requirements);
  return (
    <Panel title="材料准备度" className="material-summary">
      {!activity ? (
        <Empty>暂无未归档且包含必交材料的活动。核对通知后，可在活动工作台添加材料。</Empty>
      ) : (
        <>
          {activities.length > 1 && onSelect ? (
            <Field label="查看材料进度的活动">
              <select
                aria-label="查看材料进度的活动"
                value={activity.id}
                onChange={(e) => onSelect(e.target.value)}
              >
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <p className="form-note">{activity.title}</p>
          )}
          <ProgressRing ready={ready} total={required.length} />
          <div className="missing-names">
            {required
              .filter((r) => !r.ready)
              .slice(0, 2)
              .map((r) => (
                <span className="soft-label" key={r.id}>
                  {r.name}
                </span>
              ))}
          </div>
          <Button primary onClick={() => navigate(`/activities/${activity.id}?tab=materials`)}>
            继续准备 <ArrowRight size={18} />
          </Button>
        </>
      )}
    </Panel>
  );
}
export function TaskRow({ task, compact = false }: { task: Task; compact?: boolean }) {
  const { run, busy } = useApp(),
    navigate = useNavigate();
  return (
    <div className={`task-row raised-row ${task.status === 'done' ? 'done' : ''}`}>
      <button
        className={`check-circle ${task.status === 'done' ? 'checked' : ''}`}
        disabled={busy}
        aria-label={`${task.status === 'done' ? '恢复任务' : '完成任务'}：${task.title}`}
        onClick={() =>
          void run(
            () => patch('tasks', task, { status: task.status === 'done' ? 'todo' : 'done' }),
            task.status === 'done' ? '任务已恢复' : '任务已完成',
          )
        }
      >
        {task.status === 'done' && <Check size={15} />}
      </button>
      <button
        className="row-title"
        onClick={() => navigate(`/activities/${task.activityId}?tab=tasks`)}
      >
        {task.title}
      </button>
      {!compact && (
        <Badge>
          {task.origin === 'required'
            ? '原文要求'
            : task.origin === 'suggested'
              ? '建议任务'
              : '手动任务'}
        </Badge>
      )}
      <span className={`row-date ${overdue(task) ? 'overdue' : ''}`}>
        {dateLabel(task.dueDate, task.dueTime)}
      </span>
      {!compact && (
        <button
          className="icon-button row-arrow"
          aria-label="查看任务"
          onClick={() => navigate(`/activities/${task.activityId}?tab=tasks`)}
        >
          <ChevronRight size={18} />
        </button>
      )}
    </div>
  );
}
export function CaptureDialog({
  onClose,
  initial = '',
}: {
  onClose: () => void;
  initial?: string;
}) {
  const { run, busy, notify } = useApp(),
    navigate = useNavigate();
  const isUrl = /^https?:\/\/\S+$/i.test(initial.trim());
  const [mode, setMode] = useState<'text' | 'url'>(isUrl ? 'url' : 'text'),
    [title, setTitle] = useState(''),
    [content, setContent] = useState(isUrl ? '' : initial),
    [url, setUrl] = useState(isUrl ? initial.trim() : ''),
    [source, setSource] = useState(''),
    [duplicate, setDuplicate] = useState<Notice | null>(null);
  const file = useRef<HTMLInputElement>(null);
  async function submit(e: React.FormEvent, update = false) {
    e.preventDefault();
    setDuplicate(null);
    const saved = await run(async () => {
      try {
        return await post<Notice>('/capture', {
          title,
          content: mode === 'text' ? content : '',
          url,
          sourceName: source || undefined,
          ...(update && duplicate ? { mode: 'update', version: duplicate.version } : {}),
        });
      } catch (error) {
        if (error instanceof ApiError && error.details?.existing)
          setDuplicate(error.details.existing);
        throw error;
      }
    }, '通知已保存，可以核对提取结果');
    if (saved) {
      onClose();
      navigate(`/inbox?notice=${saved.id}`);
    }
  }
  return (
    <Modal title="收集通知" onClose={onClose} wide>
      <form onSubmit={submit}>
        <Segments
          label="收集方式"
          options={[
            { value: 'text', label: '粘贴正文' },
            { value: 'url', label: '网页链接' },
          ]}
          value={mode}
          onChange={setMode}
        />
        <Field label="标题（可选）">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：校园创新设计赛通知"
            maxLength={300}
          />
        </Field>
        {mode === 'text' ? (
          <Field label="通知正文">
            <textarea
              required
              rows={10}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="粘贴完整通知，保留时间与材料要求。"
              maxLength={200000}
            />
          </Field>
        ) : (
          <p className="form-note">公开网页会保存正文快照；需要登录的内容可改用粘贴正文。</p>
        )}
        <Field label={mode === 'url' ? '网页链接' : '原文链接（可选）'}>
          <input
            type="url"
            required={mode === 'url'}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </Field>
        <Field label="来源名称（可选）">
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder="例如：学院官网、班级群"
            maxLength={300}
          />
        </Field>
        <input
          ref={file}
          hidden
          type="file"
          accept=".txt,.md,text/plain,text/markdown"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (f.size > 1024 * 1024) {
              notify('文本文件上限为 1 MB');
              return;
            }
            try {
              setContent(await f.text());
              setMode('text');
              if (!title) setTitle(f.name.replace(/\.(txt|md)$/i, ''));
            } catch {
              notify('文件读取失败，请重试');
            }
          }}
        />
        {duplicate && (
          <div className="inline-notice">
            <p>已有通知：{duplicate.title}</p>
            <div className="button-row">
              <Button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(
                    `/inbox?${duplicate.deletedAt ? 'view=trash&' : ''}notice=${duplicate.id}`,
                  );
                }}
              >
                {duplicate.deletedAt ? '前往回收站恢复' : '打开已有通知'}
              </Button>
              {!duplicate.deletedAt && (
                <Button type="button" disabled={busy} onClick={(e) => void submit(e, true)}>
                  确认更新正文
                </Button>
              )}
            </div>
            <p className="form-note">
              {duplicate.deletedAt
                ? '请先恢复这条通知，不会重新拉取或直接覆盖回收站内容。'
                : '更新会保留旧正文快照、人工修改和现有任务。'}
            </p>
          </div>
        )}
        <div className="form-actions">
          <Button type="button" icon={Upload} onClick={() => file.current?.click()}>
            导入 TXT / Markdown
          </Button>
          <Button primary icon={busy ? LoaderCircle : Plus} disabled={busy}>
            {busy ? '正在收集…' : '保存并核对'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function EvidenceList({
  items,
  onRemove = true,
}: {
  items: Evidence[];
  onRemove?: boolean;
}) {
  const { data, run, reload, notify, busy } = useApp();
  const [removing, setRemoving] = useState<Evidence | null>(null);
  return (
    <div className="evidence-list">
      {items.map((e) => (
        <div className="evidence-row" key={e.id}>
          {e.storageName ? <FileText size={18} /> : <LinkIcon size={18} />}
          <div>
            <strong>{e.title}</strong>
            {e.note && <p className="muted">{e.note}</p>}
            <span className="meta">
              {e.submittedAt
                ? new Date(e.submittedAt).toLocaleDateString('zh-CN')
                : e.size
                  ? `${(e.size / 1024).toFixed(1)} KB`
                  : '外部链接'}
            </span>
          </div>
          {onRemove &&
            !e.requirementId &&
            e.kind !== 'submission' &&
            data?.requirements.some((r) => r.activityId === e.activityId) && (
              <Field label={`关联材料：${e.title}`}>
                <select
                  value=""
                  disabled={busy}
                  onChange={(event) => {
                    if (event.target.value)
                      void run(
                        () =>
                          post(`/evidence/${e.id}/associate`, {
                            requirementId: event.target.value,
                            version: e.version,
                          }),
                        '文件已关联到材料，还需标记已准备',
                      );
                  }}
                >
                  <option value="">选择要关联的材料</option>
                  {data.requirements
                    .filter((r) => r.activityId === e.activityId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </Field>
            )}
          {e.storageName ? (
            <Button small onClick={() => void run(() => download(`/files/${e.id}`, e.title), '')}>
              下载
            </Button>
          ) : e.url ? (
            <a className="button small" href={e.url} target="_blank" rel="noreferrer">
              打开 <ExternalLink size={14} />
            </a>
          ) : null}
          {onRemove && (
            <button
              className="icon-button danger"
              aria-label={`删除 ${e.title}`}
              disabled={busy}
              onClick={() => setRemoving(e)}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ))}
      {removing && (
        <ConfirmDialog
          title="删除关联证据"
          confirmLabel="删除证据"
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await request(`/evidence/${removing.id}`, {
              method: 'DELETE',
              body: JSON.stringify({ version: removing.version }),
            });
            await reload();
            notify('证据已删除，请核对材料是否仍已准备');
          }}
        >
          <p>删除“{removing.title}”及其关联文件？此操作不会更改人工标记的材料准备状态。</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
export function EvidenceDialog({
  activity,
  requirement,
  submission = false,
  onClose,
}: {
  activity: Activity;
  requirement?: Requirement;
  submission?: boolean;
  onClose: () => void;
}) {
  const { run, busy } = useApp(),
    [title, setTitle] = useState(submission ? '提交记录' : requirement?.name || ''),
    [url, setUrl] = useState(''),
    [note, setNote] = useState(''),
    [certificate, setCertificate] = useState(false),
    [uploading, setUploading] = useState(''),
    [uploadError, setUploadError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  async function upload(f: File) {
    if (busy) return;
    setUploading(f.name);
    setUploadError('');
    const form = new FormData();
    form.set('file', f);
    form.set('activityId', activity.id);
    if (requirement) form.set('requirementId', requirement.id);
    if (certificate) form.set('kind', 'certificate');
    const saved = await run(
      () => request('/files', { method: 'POST', body: form }),
      '文件已关联；核对后可标记材料已准备',
    );
    setUploading('');
    if (saved) onClose();
    else setUploadError('文件未上传成功，请检查文件或网络后重新选择上传。');
  }
  return (
    <Modal
      title={
        submission ? '记录提交' : requirement ? `关联材料 · ${requirement.name}` : '添加文件或链接'
      }
      onClose={onClose}
      dismissible={!uploading}
    >
      {uploading && (
        <div className="upload-feedback" role="status">
          正在上传并关联：{uploading}，请稍候…
        </div>
      )}
      {uploadError && (
        <p className="error-banner" role="alert">
          {uploadError}
        </p>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              post('/evidence', {
                activityId: activity.id,
                requirementId: requirement?.id || null,
                title,
                url,
                note,
                kind: submission ? 'submission' : certificate ? 'certificate' : 'link',
              }),
            submission ? '提交记录已保存，活动阶段可单独更新' : '链接已关联',
          );
          if (saved) onClose();
        }}
      >
        <Field label="名称">
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={300}
          />
        </Field>
        <Field label={submission ? '提交入口或回执链接（可选）' : '外部链接'}>
          <input
            type="url"
            required={!submission}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </Field>
        <Field label="说明">
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            required={submission && !url}
            placeholder={submission ? '填写提交时间、平台和回执信息' : '补充材料说明（可选）'}
          />
        </Field>
        {!submission && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={certificate}
              onChange={(e) => setCertificate(e.target.checked)}
            />
            作为获奖证书留档
          </label>
        )}
        <input
          ref={file}
          hidden
          type="file"
          accept=".pdf,.txt,.md,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.png,.jpg,.jpeg,.webp,.mp4,.mov,.csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <p className="form-note">
          支持文档、图片、ZIP 与视频，单文件上限 50
          MB。上传或记录提交后，准备状态与活动阶段由你确认。
        </p>
        <div className="form-actions">
          {!submission && (
            <Button
              type="button"
              icon={Upload}
              disabled={busy}
              onClick={() => file.current?.click()}
            >
              选择文件上传
            </Button>
          )}
          <Button primary disabled={busy}>
            {busy ? '正在保存…' : submission ? '保存提交记录' : '保存链接'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
