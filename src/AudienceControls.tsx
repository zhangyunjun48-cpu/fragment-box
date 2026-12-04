import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Panel, Field, Segments, Badge } from './components';
import { useApp } from './state';
import { request, patch } from './api';
import { audienceLabels } from '../shared/audience';
import type { AudienceAssessment, AudienceProfile, Notice } from '../shared/types';
import { missingIdentity } from '../shared/identity';

export function IdentitySettings() {
  const { data, run, busy, workspace } = useApp();
  const current = data!.audienceProfile;
  const [draft, setDraft] = useState<AudienceProfile>(current),
    [tags, setTags] = useState(current.tags.join('、'));
  const change = (key: keyof AudienceProfile, value: unknown) =>
    setDraft((old) => ({ ...old, [key]: value }));
  return (
    <Panel title="我的参与身份">
      <p className="first-note">
        用于判断通知面向对象。身份类别必填；学生还需填写学历、学院和入学年份。其他信息可选。此配置保存在当前
        {workspace === 'demo' ? '演示' : '个人'}空间，供已授权使用此空间的人共同核对。
      </p>
      {current.version !== draft.version && (
        <div className="inline-notice" role="status">
          身份配置已在其他页面修改。
          <Button
            small
            onClick={() => {
              setDraft(current);
              setTags(current.tags.join('、'));
            }}
          >
            载入最新配置
          </Button>
        </div>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const saved = await run(
            () =>
              request<AudienceProfile>('/audience-profile', {
                method: 'PUT',
                body: JSON.stringify({
                  ...draft,
                  tags: [
                    ...new Set(
                      tags
                        .split(/[、,，\n]/)
                        .map((t) => t.trim())
                        .filter(Boolean),
                    ),
                  ],
                }),
              }),
            '身份已保存，对象判断已更新',
          );
          if (saved) {
            setDraft(saved);
            setTags(saved.tags.join('、'));
          }
        }}
      >
        <div className="identity-fields">
          <Field label="身份类别">
            <select
              aria-label="身份类别"
              required
              value={draft.role}
              onChange={(e) => change('role', e.target.value)}
            >
              <option value="">未填写</option>
              <option value="student">学生</option>
              <option value="staff">教职工</option>
              <option value="alumni">校友</option>
              <option value="other">其他</option>
            </select>
          </Field>
          <Field label="学历层次">
            <select
              aria-label="学历层次"
              required={draft.role === 'student'}
              value={draft.education}
              onChange={(e) => change('education', e.target.value)}
            >
              <option value="">未填写</option>
              <option value="undergraduate">本科生</option>
              <option value="master">硕士研究生</option>
              <option value="doctor">博士研究生</option>
            </select>
          </Field>
          <Field label="学院">
            <input
              value={draft.college}
              required={draft.role === 'student'}
              maxLength={80}
              placeholder="例如：软件学院"
              onChange={(e) => change('college', e.target.value)}
            />
          </Field>
          <Field label="专业">
            <input
              value={draft.major}
              maxLength={80}
              placeholder="例如：软件工程"
              onChange={(e) => change('major', e.target.value)}
            />
          </Field>
          <Field label="入学年份">
            <input
              type="number"
              required={draft.role === 'student'}
              min={1900}
              max={2100}
              value={draft.entryYear ?? ''}
              placeholder="例如：2024"
              onChange={(e) => change('entryYear', e.target.value ? Number(e.target.value) : null)}
            />
          </Field>
          <Field label="毕业年份">
            <input
              type="number"
              min={1900}
              max={2100}
              value={draft.graduationYear ?? ''}
              placeholder="例如：2028"
              onChange={(e) =>
                change('graduationYear', e.target.value ? Number(e.target.value) : null)
              }
            />
          </Field>
          <Field label="校区">
            <input
              value={draft.campus}
              maxLength={80}
              placeholder="例如：青岛校区"
              onChange={(e) => change('campus', e.target.value)}
            />
          </Field>
          <Field label="特殊身份标签">
            <input
              value={tags}
              maxLength={800}
              placeholder="例如：团员、学生干部；用顿号分隔"
              onChange={(e) => setTags(e.target.value)}
            />
          </Field>
        </div>
        <p className="form-note">
          只填写自己确定的信息。对象初筛不等于报名资格审核；“优先”条件不会直接排除你。更改身份不会删除或修改已有活动。
        </p>
        <div className="form-actions">
          <Button
            primary
            disabled={
              busy || current.version !== draft.version || missingIdentity(draft).length > 0
            }
          >
            保存参与身份
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function AudienceDecision({
  notice,
  assessment,
  linked,
  onLocate,
}: {
  notice: Notice;
  assessment: AudienceAssessment;
  linked: boolean;
  onLocate: (evidence: AudienceAssessment['evidence'][number]) => void;
}) {
  const { run, busy } = useApp();
  const decision =
    notice.audienceOverride?.contentRevision === notice.contentRevision
      ? notice.audienceOverride.decision
      : 'auto';
  return (
    <div className={`audience-decision ${assessment.status}`}>
      <div className="audience-heading">
        <strong>对象初筛</strong>
        <Badge tone={assessment.status === 'matched' ? 'blue' : 'warm'}>
          {assessment.manual ? '人工指定 · ' : ''}
          {audienceLabels[assessment.status]}
        </Badge>
        <Link className="text-button" to="/settings?tab=identity">
          设置身份
        </Link>
      </div>
      <ul>
        {assessment.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      {assessment.staleOverride && (
        <p className="form-note">正文已更新，旧的人工参与决定已失效，请重新核对。</p>
      )}
      {assessment.evidence.map((e) => (
        <button
          key={e.start}
          className="audience-evidence"
          onClick={() => onLocate(e)}
          title="定位对象原文"
        >
          {e.text}
          <span>定位原文</span>
        </button>
      ))}
      {linked ? (
        <p className="form-note">
          此通知已建立活动。对象判断变化不会修改已有活动，可前往工作台处理。
        </p>
      ) : (
        <Segments
          label="是否作为活动"
          value={decision}
          options={[
            { value: 'auto', label: '按身份判断' },
            { value: 'include', label: '仍需参与' },
            { value: 'exclude', label: '不作为活动' },
          ]}
          onChange={(value) => {
            if (busy) return;
            void run(
              () =>
                patch('notices', notice, {
                  audienceOverride:
                    value === 'auto'
                      ? null
                      : { decision: value, contentRevision: notice.contentRevision },
                }),
              '参与决定已保存，活动仍需核对后建立',
            );
          }}
        />
      )}
    </div>
  );
}
