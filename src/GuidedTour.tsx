import { ArrowRight, Check, FileText, Layers, ListChecks } from 'lucide-react';
import { Button, Modal } from './components';

// This preference belongs to the browser, independently of either data space.
export const tourStorageKey = 'fragment-tour-v1';
const steps = [
  {
    title: '收集一篇通知',
    icon: FileText,
    screen: '今日行动 · 收集通知',
    description: '把群消息、网页链接或通知文件放进收件箱，原文会保留下来，方便随时回看。',
    items: ['粘贴通知正文或网页链接', '也可导入通知文件', '保存后进入「待核对」'],
  },
  {
    title: '核对时间与材料',
    icon: ListChecks,
    screen: '收件箱 · 原文核对',
    description: '对照原文确认日期、时刻和材料。规则提取只是候选，检查、补充后再建立活动。',
    items: ['检查提取结果与原文是否一致', '补充遗漏，排除历史日期', '确认后生成活动与任务'],
  },
  {
    title: '去活动工作台处理',
    icon: Layers,
    screen: '活动工作台 · 材料与提交',
    description: '按任务推进活动，关联材料文件并记录提交。今日行动与统计会随你的操作更新。',
    items: ['关联文件或链接，保留证据', '核对后再点「标记已准备」', '记录提交，完成后归档'],
  },
];

export function GuidedTour({
  step,
  onStep,
  onFinish,
}: {
  step: number;
  onStep: (step: number) => void;
  onFinish: (result: 'completed' | 'skipped') => void;
}) {
  const current = steps[step],
    Icon = current.icon;
  return (
    <Modal title="三步开始使用碎片匣" onClose={() => onFinish('skipped')}>
      <div className="guided-tour">
        <ol className="tour-progress" aria-label="引导进度">
          {steps.map((s, i) => (
            <li
              key={s.title}
              aria-current={i === step ? 'step' : undefined}
              className={i <= step ? 'reached' : ''}
            >
              <span>{i < step ? <Check size={15} /> : i + 1}</span>
              <span>{s.title}</span>
            </li>
          ))}
        </ol>
        <div className="tour-step" key={step} aria-live="polite" aria-atomic="true">
          <div className="tour-preview" aria-hidden="true">
            <div className="tour-preview-title">
              <Icon size={22} />
              <strong>{current.screen}</strong>
            </div>
            {current.items.map((item, i) => (
              <div className="tour-preview-row" key={item}>
                <span>{i + 1}</span>
                {item}
              </div>
            ))}
          </div>
          <p className="tour-step-count">第 {step + 1} 步 / 共 3 步</p>
          <h3>{current.title}</h3>
          <p>{current.description}</p>
        </div>
        <div className="tour-actions">
          <button className="text-button" onClick={() => onFinish('skipped')}>
            跳过引导
          </button>
          <div className="button-row">
            {step > 0 && <Button onClick={() => onStep(step - 1)}>上一步</Button>}
            <Button primary onClick={() => (step === 2 ? onFinish('completed') : onStep(step + 1))}>
              {step === 2 ? '开始使用' : '下一步'}
              <ArrowRight size={17} />
            </Button>
          </div>
        </div>
        <p className="form-note">随时可在「使用说明」或「来源与设置」重新打开引导。</p>
      </div>
    </Modal>
  );
}
