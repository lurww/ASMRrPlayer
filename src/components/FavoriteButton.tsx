// 收藏星标按钮（单曲 / 专辑共用）
import type { MouseEvent } from 'react';

interface FavoriteButtonProps {
  active: boolean;
  onToggle: () => void;
  className?: string;
  size?: number;
}

export default function FavoriteButton({
  active,
  onToggle,
  className = '',
  size = 16,
}: FavoriteButtonProps) {
  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    onToggle();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      title={active ? '取消收藏' : '收藏'}
      aria-label={active ? '取消收藏' : '收藏'}
      className={`flex items-center justify-center transition-colors ${
        active ? 'text-primary' : 'text-on-surface-variant hover:text-primary'
      } ${className}`}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={active ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17.6l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9z" />
      </svg>
    </button>
  );
}
