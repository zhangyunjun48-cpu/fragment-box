import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  Inbox as InboxIcon,
  Layers,
  CalendarDays,
  Award,
  ChartNoAxesColumn,
  Settings,
  Menu,
  Plus,
  X,
  ArrowRight,
  RotateCw,
  Check,
  ChevronDown,
  CircleHelp,
} from 'lucide-react';
import { useApp } from './state';
import { Button, CaptureDialog } from './components';
import { ProductLogo } from './ProductLogo';
import { Dashboard } from './pages/Dashboard';
import { Inbox } from './pages/Inbox';
import { Activities } from './pages/Activities';
import { CalendarPage, Library, Statistics } from './pages/Overview';
import { SettingsPage } from './pages/Settings';
import { Help } from './pages/Help';
import { GuidedTour, tourStorageKey } from './GuidedTour';
import { GlobalSearch } from './GlobalSearch';
import { IdentitySettings } from './AudienceControls';
import { identityComplete } from '../shared/identity';
const destinations = [
  { path: '/', label: '今日行动', icon: Home },
  { path: '/inbox', label: '收件箱', icon: InboxIcon },
  { path: '/activities', label: '活动工作台', icon: Layers },
  { path: '/calendar', label: '日历', icon: CalendarDays },
  { path: '/library', label: '成果库', icon: Award },
  { path: '/statistics', label: '统计', icon: ChartNoAxesColumn },
];
function Loader({ onReady }: { onReady: () => void }) {
  const label = 'fragment-box',
    glyphs = ['<', '>', '{', '}', '/', '0', '1', '_', '[', ']'];
  const [show, setShow] = useState(
      () =>
        new URLSearchParams(window.location.search).get('intro') === '1' ||
        !sessionStorage.getItem('fragment-intro'),
    ),
    [leaving, setLeaving] = useState(false),
    [letters, setLetters] = useState(() =>
      [...label].map((_, i) => glyphs[(i * 3) % glyphs.length]),
    );
  const finish = () => {
    sessionStorage.setItem('fragment-intro', '1');
    setLeaving(true);
    setTimeout(() => setShow(false), 550);
  };
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.app-shell');
    if (shell) shell.inert = show;
    if (!show) onReady();
    return () => {
      if (shell) shell.inert = false;
    };
  }, [show, onReady]);
  useEffect(() => {
    if (!show) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sessionStorage.setItem('fragment-intro', '1');
      setShow(false);
      return;
    }
    const start = performance.now();
    const timer = setInterval(() => {
      const elapsed = performance.now() - start;
      setLetters(
        [...label].map((letter, i) =>
          elapsed >= 480 + (label.length - 1 - i) * 55
            ? letter
            : glyphs[(Math.floor(elapsed / 60) + i * 3) % glyphs.length],
        ),
      );
      if (elapsed >= 480 + (label.length - 1) * 55) clearInterval(timer);
    }, 60);
    const done = setTimeout(finish, 2100);
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
    };
    window.addEventListener('keydown', escape);
    return () => {
      clearInterval(timer);
      clearTimeout(done);
      window.removeEventListener('keydown', escape);
    };
  }, []);
  if (!show) return null;
  return (
    <div
      className={`brand-loader ${leaving ? 'leaving' : ''}`}
      role="status"
      aria-label="正在载入 fragment-box"
    >
      <div className="loading-wordmark" aria-label={label}>
        {letters.map((letter, i) => (
          <span
            key={i}
            data-final-char={label[i]}
            aria-hidden="true"
            style={
              {
                '--hop-height': `${2 + (i / (label.length - 1)) * 10}px`,
                animationDelay: `${(label.length - 1 - i) * 65}ms`,
              } as React.CSSProperties
            }
          >
            <span className="loading-glyph">{letter}</span>
          </span>
        ))}
      </div>
      <button className="loader-skip" onClick={finish}>
        跳过
      </button>
    </div>
  );
}
export function App() {
  const { data, loading, error, reload, workspace, switchWorkspace, busy, toast, clearToast } =
    useApp();
  const [capture, setCapture] = useState(false),
    [menu, setMenu] = useState(false),
    [introReady, setIntroReady] = useState(false),
    [tourStep, setTourStep] = useState<number | null>(null);
  const loaderReady = useCallback(() => setIntroReady(true), []);
  const identityReady = !!data && identityComplete(data.audienceProfile);
  useEffect(() => {
    if (introReady && identityReady && !loading && !localStorage.getItem(tourStorageKey))
      setTourStep(0);
  }, [introReady, identityReady, loading]);
  function finishTour(result: 'completed' | 'skipped') {
    localStorage.setItem(tourStorageKey, result);
    setTourStep(null);
  }
  const location = useLocation(),
    navigate = useNavigate();
  useEffect(() => {
    setMenu(false);
    const name =
      destinations.find((d) =>
        d.path === '/' ? location.pathname === '/' : location.pathname.startsWith(d.path),
      )?.label ||
      (location.pathname.startsWith('/settings')
        ? '来源与设置'
        : location.pathname === '/help'
          ? '使用说明'
          : '碎片匣');
    document.title = `${name} · 碎片匣`;
  }, [location.pathname]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const pending = data?.notices.filter((n) => n.readingStatus === 'pending').length || 0;
  return (
    <>
      <a className="skip-link" href="#main">
        跳到主要内容
      </a>
      <div className="app-shell">
        {menu && (
          <button className="nav-scrim" aria-label="关闭导航" onClick={() => setMenu(false)} />
        )}
        <aside className={`sidebar ${menu ? 'open' : ''}`} aria-label="主导航">
          <NavLink to="/" className="wordmark">
            <ProductLogo />
            <strong>碎片匣</strong>
          </NavLink>
          <div className="workspace-picker">
            <span>{workspace === 'demo' ? '演示空间' : '个人空间'}</span>
            <ChevronDown size={16} />
            <select
              aria-label="选择数据空间"
              disabled={busy}
              value={workspace}
              onChange={(e) => switchWorkspace(e.target.value as 'real' | 'demo')}
            >
              <option value="real">个人空间</option>
              <option value="demo">演示空间</option>
            </select>
          </div>
          <nav>
            {destinations.map(({ path, label, icon: Icon }) => (
              <NavLink
                end={path === '/'}
                key={path}
                to={path}
                className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
              >
                <Icon size={21} strokeWidth={1.7} />
                <span>{label}</span>
                {path === '/inbox' && pending > 0 && <span className="nav-count">{pending}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="nav-utilities">
            <NavLink
              to="/help"
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <CircleHelp size={21} strokeWidth={1.7} />
              <span>使用说明</span>
            </NavLink>
            <NavLink
              to="/settings"
              className={({ isActive }) => `nav-item settings-link ${isActive ? 'active' : ''}`}
            >
              <Settings size={21} strokeWidth={1.7} />
              <span>来源与设置</span>
            </NavLink>
          </div>
        </aside>
        <div className="workspace">
          <header className="topbar">
            <button
              className="icon-button menu-button"
              aria-label="打开导航"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <Menu size={23} />
            </button>
            <NavLink to="/" className="mobile-brand">
              <ProductLogo />
              <strong>碎片匣</strong>
            </NavLink>
            <GlobalSearch disabled={!identityReady} />
            <button
              className={`space-badge ${workspace === 'demo' ? 'demo' : ''}`}
              disabled={busy}
              onClick={() => switchWorkspace(workspace === 'demo' ? 'real' : 'demo')}
            >
              {workspace === 'demo' ? '演示数据' : '个人数据'}
              <span className="status-dot" />
            </button>
            <NavLink
              to="/help"
              className="icon-button help-shortcut"
              aria-label="使用说明"
              title="使用说明"
            >
              <CircleHelp size={21} />
            </NavLink>
            <button
              className="icon-button add-mobile"
              aria-label="收集通知"
              disabled={!identityReady}
              onClick={() => setCapture(true)}
            >
              <Plus size={22} />
            </button>
          </header>
          <main id="main" className="main-content" tabIndex={-1}>
            {error && (
              <div className="error-banner" role="alert">
                <span>{error}</span>
                <Button small icon={RotateCw} onClick={() => void reload()}>
                  重试
                </Button>
              </div>
            )}
            {loading && !data ? (
              <div className="skeleton" aria-label="正在读取本地数据">
                <div />
                <div />
                <div />
              </div>
            ) : data && !identityReady ? (
              <div className="identity-onboarding" key={workspace}>
                <div className="page-heading">
                  <h1>先设置参与身份</h1>
                </div>
                <p>
                  保存基础身份后，对象初筛才能判断通知是否与你有关。只填写确定的信息；原文未说明的资格仍需人工核对。
                </p>
                <IdentitySettings />
              </div>
            ) : data ? (
              <div className="route-view" key={`${workspace}:${location.pathname}`}>
                <Routes>
                  <Route path="/" element={<Dashboard onCapture={() => setCapture(true)} />} />
                  <Route path="/inbox" element={<Inbox onCapture={() => setCapture(true)} />} />
                  <Route path="/activities" element={<Activities />} />
                  <Route path="/activities/:id" element={<Activities />} />
                  <Route path="/calendar" element={<CalendarPage />} />
                  <Route path="/library" element={<Library />} />
                  <Route path="/statistics" element={<Statistics />} />
                  <Route
                    path="/settings"
                    element={<SettingsPage onTour={() => setTourStep(0)} />}
                  />
                  <Route path="/help" element={<Help onTour={() => setTourStep(0)} />} />
                  <Route
                    path="*"
                    element={
                      <div className="empty">
                        <h1>页面不存在</h1>
                        <Button onClick={() => navigate('/')}>回到今日行动</Button>
                      </div>
                    }
                  />
                </Routes>
              </div>
            ) : !error ? (
              <div className="empty">正在连接本地服务…</div>
            ) : null}
          </main>
        </div>
      </div>
      {capture && identityReady && <CaptureDialog onClose={() => setCapture(false)} />}
      <Loader onReady={loaderReady} />
      {introReady && identityReady && tourStep !== null && (
        <GuidedTour step={tourStep} onStep={setTourStep} onFinish={finishTour} />
      )}
      {toast && (
        <div className="toast" role="alert">
          <Check size={18} />
          <span>{toast}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={clearToast}>
            <X size={17} />
          </button>
        </div>
      )}
    </>
  );
}
