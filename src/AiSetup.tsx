import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useApp } from './state';
import { post } from './api';
import { Button, Field, Modal } from './components';

export function AiKeyForm({ onSaved }: { onSaved?: () => void }) {
  const { data, run, busy } = useApp();
  const [key, setKey] = useState(''),
    [remember, setRemember] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const saved = await run(() => post('/ai/settings', { key, remember }), 'AI 设置已保存');
        if (saved) {
          setKey('');
          onSaved?.();
        }
      }}
    >
      <Field label="API Key">
        <input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          placeholder="输入新的 DeepSeek API Key"
          maxLength={500}
        />
      </Field>
      <label className="checkbox-label">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        在服务端记住此 Key
      </label>
      <p className="form-note">
        默认仅保存于当前浏览器会话对应的服务内存。新隐私窗口或新会话不会继承临时
        Key。勾选后写入服务端数据目录的明文密钥文件；不会进入备份或日志。已有持久密钥：
        {data!.aiRemembered ? '有' : '无'}。
      </p>
      <div className="button-row">
        <Button primary icon={KeyRound} disabled={busy || !key.trim()}>
          保存 Key
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(
              () => post('/ai/settings', { key: '', remember: false }),
              '当前会话和服务端记住的 Key 已清除；环境变量配置不受影响',
            )
          }
        >
          清除服务端配置
        </Button>
      </div>
    </form>
  );
}

export function AiConfigPrompt() {
  const { data } = useApp();
  const [open, setOpen] = useState(false);
  if (data!.aiConfigured) return null;
  return (
    <>
      <div className="ai-config-prompt">
        <div>
          <strong>本地规则提取已启用</strong>
          <p>配置 Key 后可使用 AI 摘要与增强提取，每次发送正文前仍需同意。</p>
        </div>
        <Button small icon={KeyRound} onClick={() => setOpen(true)}>
          配置 AI 增强
        </Button>
      </div>
      {open && (
        <Modal title="配置 AI 增强" onClose={() => setOpen(false)}>
          <AiKeyForm onSaved={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}
