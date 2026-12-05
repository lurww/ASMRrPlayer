import { useEffect, useState } from 'react';
import { NAV_ITEMS, type NavSection } from '@shared/types';
import { useThemeStore } from '../stores/themeStore';

interface SidebarProps {
  activeSection: NavSection;
  onSectionChange: (section: NavSection) => void;
}

/** Material 3 Navigation Rail 图标 */
function NavIcon({ name, active }: { name: string; active?: boolean }) {
  const color = active ? 'currentColor' : 'currentColor';
  const common = {
    width: 24,
    height: 24,
    fill: name === 'library' || name === 'stats' ? color : 'none',
    stroke: color,
    strokeWidth: name === 'library' || name === 'stats' ? 0 : 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const
  };

  switch (name) {
    case 'library':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path d="M4 20V4h4v16H4zm6 0V4h4v16h-4zm6 0V4h4v16h-4z" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case 'playlist':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path d="M4 6h16M4 12h16M4 18h10" />
        </svg>
      );
    case 'slice':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <circle cx="6" cy="7" r="2.5" />
          <circle cx="6" cy="17" r="2.5" />
          <path d="M8 9 20 18M8 15 20 6" />
        </svg>
      );
    case 'download':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path d="M12 4v12m0 0-4-4m4 4 4-4M4 20h16" />
        </svg>
      );
    case 'history':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <path d="M3 12a9 9 0 1 0 3-6.7" />
          <path d="M3 4v5h5" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'stats':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <rect x="3" y="12" width="4" height="8" rx="1" />
          <rect x="10" y="4" width="4" height="16" rx="1" />
          <rect x="17" y="9" width="4" height="11" rx="1" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common} viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Sidebar({ activeSection, onSectionChange }: SidebarProps) {
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggleTheme);
  // 版本号统一读 package.json（经主进程 app.getVersion），不在 UI 里硬编码
  const [version, setVersion] = useState('');

  useEffect(() => {
    let alive = true;
    window.electronAPI?.app.getVersion()
      .then((v) => { if (alive) setVersion(v); })
      .catch(() => { /* 读不到就不显示版本号 */ });
    return () => { alive = false; };
  }, []);

  return (
    <aside className="w-64 h-full flex-shrink-0 flex flex-col bg-surface-container-low">
      {/* Logo */}
      <div className="p-6 flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center shadow-sm">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--on-primary)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
            <path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z" />
          </svg>
        </div>
        <div>
          <h1 className="text-base font-semibold text-on-surface leading-tight">ASMRrPlayer</h1>
          <p className="text-[11px] text-on-surface-variant leading-tight mt-0.5">ASMR 播放器</p>
        </div>
      </div>

      {/* 导航 */}
      <nav className="flex-1 px-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSectionChange(item.id)}
              className={`w-full flex items-center gap-4 px-4 py-3 rounded-full text-left transition-all duration-200 group ${
                isActive
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              <span className={`flex items-center justify-center w-6 h-6 ${isActive ? 'text-on-primary-container' : ''}`}>
                <NavIcon name={item.icon} active={isActive} />
              </span>
              <span className={`text-sm ${isActive ? 'font-semibold' : 'font-medium'}`}>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* 主题切换 */}
      <div className="px-3 pb-3">
        <button
          onClick={toggleTheme}
          className="w-full flex items-center gap-4 px-4 py-3 rounded-full text-left transition-all duration-200 text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
          title={theme === 'dark' ? '切换到亮色主题' : '切换到暗色主题'}
        >
          <span className="flex items-center justify-center w-6 h-6">
            {theme === 'dark' ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </span>
          <span className="text-sm font-medium">{theme === 'dark' ? '亮色主题' : '暗色主题'}</span>
        </button>
      </div>

      {/* 版本 */}
      <div className="p-5 text-[11px] text-on-surface-variant/60 text-center border-t border-outline-variant/30">
        ASMRrPlayer{version ? ` · v${version}` : ''}
      </div>
    </aside>
  );
}
