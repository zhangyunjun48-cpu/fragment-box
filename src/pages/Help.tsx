import { Link } from 'react-router-dom';
import { ArrowRight, Play } from 'lucide-react';
import { Button, Panel } from '../components';

export function Help({ onTour }: { onTour: () => void }) {
  return (
    <>
      <div className="page-heading">
        <h1>使用说明</h1>
        <Button primary icon={Play} onClick={onTour}>
          重新打开引导
        </Button>
      </div>
      <div className="help-layout">
        <Panel title="从通知到行动" className="help-workflow">
          <p className="first-note">先留住原文，再核对行动，最后整理材料和提交记录。</p>
          <ol className="help-steps">
            <li>
              <h3>收集通知</h3>
              <p>
                在今日行动点击「收集通知」，粘贴正文或公开网页链接，也可导入文件。保存后进入收件箱的「待核对」。需要登录的网页可直接粘贴正文。
              </p>
              <Link className="text-button" to="/">
                去今日行动 <ArrowRight size={15} />
              </Link>
            </li>
            <li>
              <h3>核对原文</h3>
              <p>
                在收件箱对照原文检查日期、时刻、地点、任务和材料，补充遗漏并去掉无关候选。没有日期的通知可以保留，不必补一个猜测日期。确认后建立活动。
              </p>
              <Link className="text-button" to="/inbox">
                去收件箱 <ArrowRight size={15} />
              </Link>
            </li>
            <li>
              <h3>推进活动</h3>
              <p>
                在活动工作台完成任务、准备材料、记录提交。活动阶段、任务完成和材料准备是独立状态，需要分别确认；完成后可归档。
              </p>
              <Link className="text-button" to="/activities">
                去活动工作台 <ArrowRight size={15} />
              </Link>
            </li>
          </ol>
        </Panel>
        <Panel title="材料准备的两步" className="help-materials">
          <div className="help-material-step">
            <span>1</span>
            <div>
              <h3>关联文件或链接</h3>
              <p>上传只代表「已关联」，把证据放到对应材料下。</p>
            </div>
          </div>
          <div className="help-material-step">
            <span>2</span>
            <div>
              <h3>标记已准备</h3>
              <p>确认材料完整后，点击「标记已准备」，才会计入准备度。</p>
            </div>
          </div>
          <p className="form-note">
            今日行动圆环显示所选活动的必交材料；统计页汇总所有活动。可选或不适用材料不计入分母。删除关联证据后，请自行核对准备状态。
          </p>
        </Panel>
        <Panel title="常见操作" className="help-faq">
          <HelpItem title="待核对、已核对、已归档分别是什么？">
            待核对是还需检查原文的通知；已核对表示已确认处理；已归档用于收起无需继续核对的通知。「全部」可以查看所有通知。通知分类与活动阶段分别管理。
          </HelpItem>
          <HelpItem title="个人空间和演示空间有什么区别？">
            两个空间的数据互相独立。演示操作前先确认页面顶部显示「演示数据」。切换空间后，任务、材料、统计与备份都以当前空间为准。
          </HelpItem>
          <HelpItem title="怎样判断通知是否面向我？">
            在“来源与设置 →
            我的身份”填写自己确定的身份、学历、学院和年级。对象初筛显示符合、不匹配或待判断，并可定位原文；缺失或矛盾条件留给人工核对。明确不匹配的默认不能建立活动，确需参与可先选择“仍需参与”。活动始终需要核对后建立，已有活动不会随身份改变被删除。
          </HelpItem>
          <HelpItem title="如何快捷清理无关通知？">
            手机左滑通知，点击露出的删除按钮；电脑可使用行内删除、多选批量删除，或在列表中按
            Delete。删除会移入回收站，10
            秒内可撤销，也可随时从回收站恢复。已建立活动的通知不能快捷删除，可归档通知或前往工作台。删除过的网页不会在下一轮抓取中自动重现。
          </HelpItem>
          <HelpItem title="如何备份和恢复？">
            打开「来源与设置 →
            备份与数据」导出备份。恢复时先选择备份、校验内容，再确认覆盖当前空间。恢复前会自动保存快照，可下载留存。备份不包含
            AI Key。
          </HelpItem>
          <HelpItem title="信息来源什么时候会自动更新？">
            在「来源与设置 →
            信息来源」启用来源后可手动更新。自动更新还需单独开启，仅在服务运行期间按所设间隔执行；可查看最近成功时间与错误提示。
          </HelpItem>
          <HelpItem title="没有 AI Key 能使用吗？">
            可以。规则提取和人工核对默认可用。AI 辅助是可选功能，需要在设置填写自己的 DeepSeek
            Key，并在发送通知正文前确认授权。不要把 Key 写入通知或附件。
          </HelpItem>
          <HelpItem title="如何删除文件或链接？">
            在活动的关联证据或成果库中点击删除，确认后移除证据及关联文件。删除不会自动更改人工标记的材料准备状态。
          </HelpItem>
        </Panel>
      </div>
    </>
  );
}

function HelpItem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="help-disclosure">
      <summary>{title}</summary>
      <div className="help-answer">
        <p>{children}</p>
      </div>
    </details>
  );
}
