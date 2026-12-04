import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Database,
  Download,
  Plus,
  RefreshCw,
  Upload,
  ExternalLink,
  Check,
  Globe,
  BookOpen,
} from 'lucide-react';
import { useApp } from '../state';
import { Button, Panel, Segments, Field, Badge, Modal, ConfirmDialog } from '../components';
import { download, post, patch, request } from '../api';
import type { Source } from '../../shared/types';
import { IdentitySettings } from '../AudienceControls';
import { AiKeyForm } from '../AiSetup';
const entityLabels: Record<string, string> = {
  notices: '通知',
  extractions: '提取候选',
  activities: '活动',
  tasks: '任务',
  requirements: '材料要求',
  evidence: '文件与链接',
  sources: '信息来源',
};
export function SettingsPage({ onTour }: { onTour: () => void }) {
  const { data, run, busy, workspace, switchWorkspace, reload, notify } = useApp(),
    d = data!,
    [params, setParams] = useSearchParams(),
    tab = params.get('tab') || 'sources';
  const [add, setAdd] = useState(false),
    [edit, setEdit] = useState<Source | null>(null),
    [backup, setBackup] = useState<File | null>(null),
    [inspection, setInspection] = useState<{
      counts: Record<string, number>;
      current: Record<string, number>;
      trashCounts: { current: number; restored: number };
      restoresAudienceProfile: boolean;
    } | null>(null),
    [snapshot, setSnapshot] = useState(''),
    [restoreConfirm, setRestoreConfirm] = useState(false);
  const [font, setFont] = useState(localStorage.getItem('fragment-font-size') || '16'),
    [line, setLine] = useState(localStorage.getItem('fragment-line-height') || '1.9');
  const backupInput = useRef<HTMLInputElement>(null);
  return (
    <>
      <div className="page-heading">
        <h1>来源与设置</h1>
        <div className="button-row settings-help">
          <Link className="text-button" to="/help">
            使用说明
          </Link>
          <Button small onClick={onTour}>
            重新打开引导
          </Button>
        </div>
      </div>
      <div className="settings-tabs">
        <Segments
          label="设置分类"
          value={tab}
          onChange={(v) => setParams({ tab: v })}
          options={[
            { value: 'sources', label: '信息来源' },
            { value: 'ai', label: 'AI 辅助' },
            { value: 'backup', label: '备份与数据' },
            { value: 'reading', label: '阅读偏好' },
            { value: 'identity', label: '我的身份' },
          ]}
        />
      </div>
      {tab === 'identity' ? (
        <IdentitySettings key={workspace} />
      ) : tab === 'sources' ? (
        <Panel
          title="信息来源"
          action={
            <Button small icon={Plus} onClick={() => setAdd(true)}>
              添加来源
            </Button>
          }
        >
          <p className="form-note first-note">
            启用来源后可手动更新；自动更新只在服务运行期间执行。
          </p>
          <div className="source-list">
            {d.sources.map((source) => (
              <div className="source-row" key={source.id}>
                <div className="source-identity">
                  <Globe size={21} />
                  <div>
                    <strong>{source.name}</strong>
                    <a className="source-url" href={source.url} target="_blank" rel="noreferrer">
                      {new URL(source.url).hostname}
                      <ExternalLink size={12} />
                    </a>
                    <span className="meta">
                      {source.lastSuccessAt
                        ? `最近成功：${new Date(source.lastSuccessAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`
                        : '尚未更新'}
                    </span>
                    {source.lastError && <p className="source-error">{source.lastError}</p>}
                  </div>
                </div>
                <div className="source-controls">
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={source.enabled}
                      disabled={busy}
                      onChange={(e) =>
                        void run(
                          () => patch('sources', source, { enabled: e.target.checked }),
                          '来源状态已保存',
                        )
                      }
                    />
                    启用
                  </label>
                  <label className="checkbox-label">
                    <input
                      type="checkbox"
                      checked={source.autoUpdate}
                      disabled={busy || !source.enabled}
                      onChange={(e) =>
                        void run(
                          () => patch('sources', source, { autoUpdate: e.target.checked }),
                          '自动更新设置已保存',
                        )
                      }
                    />
                    每 {source.intervalMinutes} 分钟
                  </label>
                  <Button small onClick={() => setEdit(source)}>
                    编辑
                  </Button>
                  <Button
                    small
                    icon={RefreshCw}
                    disabled={busy || !source.enabled}
                    onClick={() =>
                      void run(async () => {
                        const result = await post(`/sources/${source.id}/run`);
                        return result;
                      }, '来源更新完成，详情见收件箱与来源状态')
                    }
                  >
                    {busy ? '更新中…' : '立即更新'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : tab === 'ai' ? (
        <div className="settings-narrow">
          <Panel
            title="DeepSeek 辅助"
            action={
              <Badge tone={d.aiConfigured ? 'blue' : 'neutral'}>
                {d.aiConfigured ? '已配置' : '未配置'}
              </Badge>
            }
          >
            <p>
              可辅助生成摘要、标签与结构化候选。每次发送通知前都会告知发送范围，结果仍需人工核对。
            </p>
            <AiKeyForm />
            <div className="inline-notice">
              无 Key、网络异常或返回格式无效时，继续使用规则提取和人工核对。
            </div>
          </Panel>
        </div>
      ) : tab === 'reading' ? (
        <div className="settings-narrow">
          <Panel title="阅读偏好">
            <div className="form-columns">
              <Field label="正文字号">
                <select
                  value={font}
                  onChange={(e) => {
                    setFont(e.target.value);
                    localStorage.setItem('fragment-font-size', e.target.value);
                  }}
                >
                  {[14, 15, 16, 17, 18, 20, 22, 24].map((v) => (
                    <option key={v} value={v}>
                      {v} px
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="正文行距">
                <select
                  value={line}
                  onChange={(e) => {
                    setLine(e.target.value);
                    localStorage.setItem('fragment-line-height', e.target.value);
                  }}
                >
                  <option value="1.6">紧凑</option>
                  <option value="1.9">舒适</option>
                  <option value="2.2">宽松</option>
                </select>
              </Field>
            </div>
            <div
              className="reading-preview"
              style={{ fontSize: Number(font), lineHeight: Number(line) }}
            >
              <strong>校园创新设计赛通知</strong>
              <p>报名截止与作品提交是两个不同的节点。核对原文后，把通知整理成下一步行动。</p>
            </div>
            <p className="form-note">
              偏好自动保存于当前浏览器。系统会遵循设备的“减少动态效果”设置。
            </p>
          </Panel>
          <Panel title="提醒的运行条件">
            <div className="metric-list">
              <div>
                <span>站内临期与逾期提示</span>
                <strong>页面打开时</strong>
              </div>
              <div>
                <span>来源自动更新</span>
                <strong>服务运行时</strong>
              </div>
              <div>
                <span>外部日历提醒</span>
                <strong>导入 ICS 后按日历设置</strong>
              </div>
            </div>
          </Panel>
        </div>
      ) : (
        <div className="backup-grid">
          <div className="main-stack">
            <Panel title="完整备份" action={<Database size={21} />}>
              <p>
                备份当前{workspace === 'demo' ? '演示' : '个人'}
                空间的通知、活动、任务、材料关系和全部附件。
              </p>
              <Button
                primary
                icon={Download}
                onClick={() => void run(() => download('/backup'), '完整备份已下载')}
              >
                导出完整备份
              </Button>
              <p className="form-note">备份不含 API Key、浏览器阅读偏好或其他空间的数据。</p>
            </Panel>
            <Panel title="恢复备份">
              <Field label="选择碎片匣 ZIP 备份">
                <input
                  type="file"
                  ref={backupInput}
                  accept=".zip"
                  disabled={busy}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    setBackup(f || null);
                    setInspection(null);
                    if (!f) return;
                    const form = new FormData();
                    form.set('file', f);
                    const result = await run(
                      () =>
                        request<{
                          counts: Record<string, number>;
                          current: Record<string, number>;
                          trashCounts: { current: number; restored: number };
                          restoresAudienceProfile: boolean;
                        }>('/backup/inspect', { method: 'POST', body: form }),
                      '备份校验通过，请核对覆盖范围',
                    );
                    if (result) setInspection(result);
                  }}
                />
              </Field>
              {inspection && (
                <>
                  <div className="restore-preview">
                    <div className="restore-row heading">
                      <span>覆盖范围</span>
                      <span>当前空间</span>
                      <span>恢复后</span>
                    </div>
                    {Object.entries(inspection.counts).map(([entity, count]) => (
                      <div className="restore-row" key={entity}>
                        <span>{entityLabels[entity]}</span>
                        <strong>{inspection.current[entity]}</strong>
                        <strong>{count}</strong>
                      </div>
                    ))}
                  </div>
                  <p className="form-note">
                    通知总数包含回收站：当前 {inspection.trashCounts.current} 条，恢复后{' '}
                    {inspection.trashCounts.restored} 条。
                    {inspection.restoresAudienceProfile
                      ? '本备份包含参与身份配置，将一同覆盖当前空间的配置。'
                      : '旧备份未包含参与身份配置，将保留当前配置。'}
                  </p>
                  <p className="form-note">
                    将覆盖当前{workspace === 'demo' ? '演示' : '个人'}
                    空间。恢复前自动保存可回退快照，损坏的备份不会写入现有数据。
                  </p>
                  <Button
                    primary
                    icon={Upload}
                    disabled={busy}
                    onClick={() => setRestoreConfirm(true)}
                  >
                    确认覆盖并恢复
                  </Button>
                </>
              )}
              {snapshot && (
                <div className="inline-notice">
                  <p>恢复已完成，恢复前快照可用于回退。</p>
                  <Button
                    small
                    icon={Download}
                    onClick={() =>
                      void run(
                        () => download(`/backup/snapshot/${snapshot}`, snapshot),
                        '回退快照已下载',
                      )
                    }
                  >
                    下载恢复前快照
                  </Button>
                </div>
              )}
            </Panel>
          </div>
          <Panel title="数据空间">
            <p>个人与演示空间分别使用独立数据库和附件目录。</p>
            <Field label="当前空间">
              <select
                value={workspace}
                disabled={busy}
                onChange={(e) => {
                  setInspection(null);
                  setBackup(null);
                  switchWorkspace(e.target.value as 'real' | 'demo');
                }}
              >
                <option value="real">个人空间</option>
                <option value="demo">演示空间</option>
              </select>
            </Field>
            <Button
              disabled={busy}
              onClick={() => {
                switchWorkspace('demo');
              }}
            >
              切换到演示空间
            </Button>
            <Button
              icon={Plus}
              disabled={busy || workspace !== 'demo'}
              onClick={() =>
                void run(() => post('/demo/import'), '演示样例已准备；已有数据不会重复导入')
              }
            >
              导入 10 条仿真通知
            </Button>
            <p className="form-note">首次使用个人空间为空。演示样例不会混入个人记录。</p>
          </Panel>
        </div>
      )}
      {restoreConfirm && (
        <ConfirmDialog
          title={`恢复备份到${workspace === 'demo' ? '演示' : '个人'}空间`}
          confirmLabel="覆盖并恢复"
          onClose={() => setRestoreConfirm(false)}
          onConfirm={async () => {
            if (!backup || !inspection) throw new Error('请重新选择备份并完成校验');
            const form = new FormData();
            form.set('file', backup);
            form.set('confirm', 'replace');
            const result = await request<{ snapshot: string }>('/backup/restore', {
              method: 'POST',
              body: form,
            });
            setSnapshot(result.snapshot);
            setInspection(null);
            setBackup(null);
            if (backupInput.current) backupInput.current.value = '';
            await reload();
            notify('备份已完整恢复，恢复前快照可下载');
          }}
        >
          <p>将覆盖当前{workspace === 'demo' ? '演示' : '个人'}空间，恢复前自动保存可回退快照。</p>
          {inspection && (
            <p className="form-note">
              回收站恢复后 {inspection.trashCounts.restored} 条；
              {inspection.restoresAudienceProfile
                ? '参与身份配置也将覆盖。'
                : '参与身份配置保持当前值。'}
            </p>
          )}
          {inspection && (
            <ul>
              {Object.entries(inspection.counts).map(([entity, count]) => (
                <li key={entity}>
                  {entityLabels[entity]}：{inspection.current[entity]} → {count}
                </li>
              ))}
            </ul>
          )}
        </ConfirmDialog>
      )}
      {(add || edit) && (
        <SourceForm
          source={edit || undefined}
          onClose={() => {
            setAdd(false);
            setEdit(null);
          }}
        />
      )}
    </>
  );
}
function SourceForm({ source, onClose }: { source?: Source; onClose: () => void }) {
  const { run, busy } = useApp(),
    [name, setName] = useState(source?.name || ''),
    [url, setUrl] = useState(source?.url || ''),
    [interval, setIntervalMinutes] = useState(source?.intervalMinutes || 240);
  return (
    <Modal title={source ? '编辑来源' : '添加信息来源'} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              source
                ? patch('sources', source, { name, url, intervalMinutes: interval })
                : post('/sources', { name, url }),
            '来源已保存',
          );
          if (saved) onClose();
        }}
      >
        <Field label="来源名称">
          <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={300} />
        </Field>
        <Field label="公开通知列表地址">
          <input
            required
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://"
          />
        </Field>
        {source && (
          <Field label="自动更新间隔（分钟）">
            <input
              type="number"
              min={15}
              max={10080}
              value={interval}
              onChange={(e) => setIntervalMinutes(Number(e.target.value))}
            />
          </Field>
        )}
        <p className="form-note">
          首版支持公开网页列表。需要登录、验证码或内网权限的来源，可改为手动粘贴正文。
        </p>
        <Button primary disabled={busy}>
          保存来源
        </Button>
      </form>
    </Modal>
  );
}
