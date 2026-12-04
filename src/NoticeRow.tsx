import { useRef, useState } from 'react';
import { FileText, Layers, Star, Trash2, Undo2 } from 'lucide-react';
import type { Notice, AudienceAssessment } from '../shared/types';
import { readingLabels } from '../shared/types';
import { audienceLabels } from '../shared/audience';
import { Badge } from './components';

export function NoticeRow({
  notice,
  assessment,
  active,
  linked,
  checked,
  selecting,
  busy,
  trash,
  open,
  onOpen,
  onSelect,
  onAction,
  onCheck,
  onDeleteKey,
}: {
  notice: Notice;
  assessment?: AudienceAssessment;
  active: boolean;
  linked: boolean;
  checked: boolean;
  selecting: boolean;
  busy: boolean;
  trash: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  onSelect: () => void;
  onAction: () => void;
  onCheck: (checked: boolean) => void;
  onDeleteKey: () => void;
}) {
  const [offset, setOffset] = useState<number | null>(null);
  const gesture = useRef<{
      x: number;
      y: number;
      base: number;
      offset: number;
      dragging: boolean;
    } | null>(null),
    suppress = useRef(false);
  const protectedRow = linked && !trash;
  return (
    <div
      className={`notice-row ${open ? 'swipe-open' : ''} ${selecting ? 'selecting' : ''} ${trash ? 'in-trash' : ''}`}
      data-notice-id={notice.id}
      role="listitem"
      onKeyDown={(e) => {
        if (
          e.key === 'Delete' &&
          !trash &&
          !busy &&
          !protectedRow &&
          !(e.target as HTMLElement).closest(
            'input:not([type=checkbox]), textarea, select, [contenteditable=true]',
          )
        ) {
          e.preventDefault();
          onDeleteKey();
        }
      }}
    >
      {!trash && !protectedRow && (
        <button
          className="swipe-delete"
          aria-label={`滑动删除通知：${notice.title}`}
          aria-hidden={!open && offset === null}
          tabIndex={open ? 0 : -1}
          disabled={busy}
          onClick={onAction}
        >
          <Trash2 size={18} />
          删除
        </button>
      )}
      <div
        className={`notice-row-surface ${offset !== null ? 'dragging' : ''}`}
        style={{
          transform: `translateX(${offset ?? (open && !protectedRow && !trash ? -80 : 0)}px)`,
        }}
        onPointerDown={(e) => {
          if (
            !e.isPrimary ||
            !['touch', 'pen'].includes(e.pointerType) ||
            !matchMedia('(max-width: 760px)').matches ||
            selecting ||
            trash ||
            protectedRow ||
            busy ||
            (e.target as HTMLElement).closest('input, .notice-row-action')
          )
            return;
          gesture.current = {
            x: e.clientX,
            y: e.clientY,
            base: open ? -80 : 0,
            offset: open ? -80 : 0,
            dragging: false,
          };
        }}
        onPointerMove={(e) => {
          const g = gesture.current;
          if (!g) return;
          const dx = e.clientX - g.x,
            dy = e.clientY - g.y;
          if (!g.dragging && Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) {
            gesture.current = null;
            return;
          }
          if (!g.dragging && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            g.dragging = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          if (g.dragging) {
            suppress.current = true;
            g.offset = Math.max(-80, Math.min(0, g.base + dx));
            setOffset(g.offset);
          }
        }}
        onPointerUp={() => {
          const g = gesture.current;
          if (g?.dragging) {
            onOpen(g.offset <= -40);
            setOffset(null);
            setTimeout(() => {
              suppress.current = false;
            }, 0);
          }
          gesture.current = null;
        }}
        onPointerCancel={() => {
          gesture.current = null;
          setOffset(null);
          suppress.current = false;
        }}
        onClickCapture={(e) => {
          if (suppress.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        <label className="notice-select">
          <input
            type="checkbox"
            aria-label={`选择通知：${notice.title}`}
            checked={checked}
            disabled={busy || protectedRow}
            onChange={(e) => onCheck(e.target.checked)}
          />
          <span className="sr-only">选择通知</span>
        </label>
        <button
          className={`notice-card ${active ? 'selected' : ''}`}
          onClick={() => {
            if (open) onOpen(false);
            else onSelect();
          }}
        >
          <FileText size={21} strokeWidth={1.5} />
          <div>
            <strong>{notice.title}</strong>
            <div className="notice-meta">
              <Badge tone="blue">{notice.category}</Badge>
              <Badge tone={notice.readingStatus === 'pending' ? 'warm' : 'neutral'}>
                {trash ? '回收站' : readingLabels[notice.readingStatus]}
              </Badge>
              {notice.starred && <Star size={13} fill="currentColor" />}
            </div>
            {assessment && (
              <span className={`audience-label ${assessment.status}`}>
                {assessment.manual ? '人工指定 · ' : ''}
                {audienceLabels[assessment.status]}
              </span>
            )}
            {protectedRow && (
              <span className="notice-linked">
                <Layers size={12} />
                已建立活动
              </span>
            )}
          </div>
          <time>{notice.capturedAt.slice(5, 10).replace('-', '.')}</time>
        </button>
        <button
          className="icon-button notice-row-action"
          aria-label={`${trash ? '恢复' : '删除'}通知：${notice.title}`}
          title={
            protectedRow ? '已建立活动，请归档通知或前往工作台' : trash ? '恢复通知' : '移入回收站'
          }
          disabled={busy || protectedRow}
          onClick={onAction}
        >
          {trash ? <Undo2 size={17} /> : <Trash2 size={17} />}
        </button>
      </div>
    </div>
  );
}
