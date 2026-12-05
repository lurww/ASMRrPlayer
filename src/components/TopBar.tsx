import { useState } from 'react';
import { useDiscoverStore } from '../stores/discoverStore';
import type { AsmrOneAuth } from '../env.d';

interface TopBarProps {
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  title?: string;
  placeholder?: string;
}

export default function TopBar({ searchQuery: externalQuery, onSearchChange, title = '本地库', placeholder }: TopBarProps) {
  const auth = useDiscoverStore((s) => s.auth);
  const [internalQuery, setInternalQuery] = useState('');
  const query = externalQuery ?? internalQuery;

  const handleChange = (v: string) => {
    setInternalQuery(v);
    onSearchChange?.(v);
  };

  return (
    <header className="h-16 flex items-center gap-4 px-6 bg-surface-container-low border-b border-outline-variant/30">
      {/* 页面标题 */}
      <h2 className="text-lg font-semibold text-on-surface min-w-[100px]">{title}</h2>

      {/* 搜索栏 */}
      <div className="flex-1 max-w-xl mx-auto">
        <div className="m3-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
            className="text-on-surface-variant flex-shrink-0"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => handleChange(e.target.value)}
            placeholder={placeholder ?? (onSearchChange ? '搜索标题、艺术家、专辑...' : '')}
            className="w-full"
            disabled={!onSearchChange}
          />
          {query && (
            <button
              onClick={() => handleChange('')}
              className="text-on-surface-variant hover:text-on-surface flex-shrink-0 p-0.5"
              title="清除"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* 用户登录状态 */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <UserStatus auth={auth} />
      </div>
    </header>
  );
}

function UserStatus({ auth }: { auth: AsmrOneAuth | null }) {
  const handleClick = () => {
    window.dispatchEvent(new CustomEvent('navigate:settings'));
  };

  if (auth?.token) {
    return (
      <button
        onClick={handleClick}
        className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors text-xs"
        title="点击管理账号"
      >
        <span className="w-5 h-5 rounded-full bg-primary text-on-primary text-[10px] font-semibold flex items-center justify-center">
          {auth.username.slice(0, 1).toUpperCase()}
        </span>
        <span className="max-w-[120px] truncate">{auth.username}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
    );
  }

  return (
    <button
      onClick={handleClick}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-outline-variant text-on-surface-variant hover:border-primary hover:text-primary transition-colors text-xs"
      title="登录 asmr.one"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" />
      </svg>
      登录
    </button>
  );
}
