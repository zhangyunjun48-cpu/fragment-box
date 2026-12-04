import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useApp } from './state';
import { request } from './api';

export function GlobalSearch({ disabled = false }: { disabled?: boolean }) {
  const { data, workspace } = useApp(),
    navigate = useNavigate();
  const [query, setQuery] = useState(''),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(-1),
    [ids, setIds] = useState<string[]>([]),
    [composing, setComposing] = useState(false),
    [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    container = useRef<HTMLFormElement>(null),
    listId = useId();
  useEffect(() => {
    if (active >= 0)
      document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, listId]);
  const q = query.trim().toLocaleLowerCase();
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!disabled && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        setOpen(true);
      }
    };
    const outside = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', shortcut);
    document.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('keydown', shortcut);
      document.removeEventListener('pointerdown', outside);
    };
  }, [disabled]);
  useEffect(() => {
    setQuery('');
    setOpen(false);
    setIds([]);
  }, [workspace]);
  useEffect(() => {
    setActive(-1);
    setIds([]);
    if (!q || composing || disabled) {
      setLoading(false);
      return;
    }
    let valid = true;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      void request<{ ids: string[] }>(`/notices/search?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      })
        .then((r) => {
          if (valid) setIds(r.ids);
        })
        .catch(() => {
          if (valid) setIds([]);
        })
        .finally(() => {
          if (valid) setLoading(false);
        });
    }, 180);
    return () => {
      valid = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, composing, disabled, workspace]);
  const all = () => {
    setOpen(false);
    setActive(-1);
    navigate(`/inbox?status=all&q=${encodeURIComponent(query.trim())}`);
  };
  const notices = data?.notices || [],
    activities = data?.activities || [];
  const results: { key: string; title: string; detail: string; url: string; rank: number }[] =
    q && !composing
      ? [
          ...notices
            .filter(
              (n) =>
                ids.includes(n.id) ||
                [n.title, n.content, ...n.tags].join(' ').toLocaleLowerCase().includes(q),
            )
            .map((n) => ({
              key: n.id,
              title: n.title,
              detail: `${n.readingStatus === 'archived' ? '已归档通知' : '通知'} · ${n.content.replace(/\s+/g, ' ').slice(Math.max(0, n.content.toLocaleLowerCase().indexOf(q) - 12), Math.max(0, n.content.toLocaleLowerCase().indexOf(q) - 12) + 70)}`,
              url: `/inbox?status=all&notice=${n.id}`,
              rank: n.title.toLocaleLowerCase().includes(q) ? 0 : 2,
            })),
          ...(data?.tasks || [])
            .filter(
              (t) =>
                t.title.toLocaleLowerCase().includes(q) &&
                activities.some((a) => a.id === t.activityId),
            )
            .map((t) => ({
              key: t.id,
              title: t.title,
              detail: '任务',
              url: `/activities/${t.activityId}?tab=tasks`,
              rank: 1,
            })),
          ...(data?.requirements || [])
            .filter(
              (r) =>
                r.name.toLocaleLowerCase().includes(q) &&
                activities.some((a) => a.id === r.activityId),
            )
            .map((r) => ({
              key: r.id,
              title: r.name,
              detail: '材料',
              url: `/activities/${r.activityId}?tab=materials`,
              rank: 1,
            })),
        ]
          .sort((a, b) => a.rank - b.rank)
          .slice(0, 8)
      : [];
  const choose = (url: string) => {
    setOpen(false);
    setActive(-1);
    navigate(url);
    input.current?.blur();
  };
  return (
    <form
      ref={container}
      className="global-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!composing && q) active >= 0 && results[active] ? choose(results[active].url) : all();
      }}
    >
      <Search size={19} />
      <input
        ref={input}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && !!q && !composing}
        aria-controls={listId}
        aria-activedescendant={active >= 0 && results[active] ? `${listId}-${active}` : undefined}
        aria-label="搜索通知正文、任务与材料"
        placeholder="搜索通知、任务与材料"
        disabled={disabled}
        value={query}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(e) => {
          if (composing || e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
            setActive(-1);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setActive((i) =>
              results.length
                ? i < 0
                  ? e.key === 'ArrowDown'
                    ? 0
                    : results.length - 1
                  : (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
                : -1,
            );
          }
        }}
      />
      <kbd title="聚焦搜索">Ctrl K</kbd>
      {open && q && !composing && !disabled && (
        <div className="search-results">
          <div id={listId} role="listbox" aria-label="搜索建议">
            {results.map((r, i) => (
              <button
                key={r.key}
                id={`${listId}-${i}`}
                type="button"
                role="option"
                aria-selected={active === i}
                onClick={() => choose(r.url)}
                onPointerMove={() => setActive(i)}
              >
                <strong>{r.title}</strong>
                <span>{r.detail}</span>
              </button>
            ))}
          </div>
          {!results.length && (
            <p role="status">{loading ? '正在搜索…' : '没有匹配的通知、任务或材料'}</p>
          )}
          <button type="button" className="search-all" onClick={all}>
            查看全部匹配 · 含已归档通知
          </button>
        </div>
      )}
    </form>
  );
}
