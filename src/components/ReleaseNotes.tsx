// Release 更新内容的轻量渲染：只处理标题 / 列表 / 粗体 / 行内代码 / 链接，
// 不引入完整 Markdown 依赖，避免更新提示里出现一堆 # 和 **。
import type { ReactNode } from 'react';

function inline(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-semibold text-on-surface">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="rounded bg-surface-container px-1 py-0.5 font-mono text-[11px] text-on-surface">
          {part.slice(1, -1)}
        </code>
      );
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (link) {
      return (
        <a key={i} href={link[2]} target="_blank" rel="noopener" className="text-primary hover:underline">
          {link[1]}
        </a>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

export default function ReleaseNotes({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const body: ReactNode[] = [];

  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      body.push(<div key={idx} className="h-1.5" />);
      return;
    }
    if (line.startsWith('### ')) {
      body.push(
        <p key={idx} className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-primary">
          {inline(line.slice(4))}
        </p>
      );
      return;
    }
    if (line.startsWith('## ')) {
      body.push(<p key={idx} className="text-sm font-semibold text-on-surface">{inline(line.slice(3))}</p>);
      return;
    }
    if (line.startsWith('# ')) {
      body.push(<p key={idx} className="text-base font-bold text-on-surface">{inline(line.slice(2))}</p>);
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      body.push(
        <div key={idx} className="flex gap-2">
          <span className="mt-[7px] h-1 w-1 flex-shrink-0 rounded-full bg-primary/70" />
          <span className="min-w-0">{inline(line.slice(2))}</span>
        </div>
      );
      return;
    }
    if (/^\d+\.\s+/.test(line)) {
      body.push(
        <div key={idx} className="flex gap-2">
          <span className="flex-shrink-0 text-primary/80">{line.match(/^\d+/)?.[0]}.</span>
          <span className="min-w-0">{inline(line.replace(/^\d+\.\s+/, ''))}</span>
        </div>
      );
      return;
    }
    if (/^---+$/.test(line)) {
      body.push(<hr key={idx} className="border-outline-variant/50" />);
      return;
    }
    body.push(<p key={idx}>{inline(line)}</p>);
  });

  return <div className="space-y-0.5 text-xs leading-relaxed text-on-surface-variant">{body}</div>;
}
