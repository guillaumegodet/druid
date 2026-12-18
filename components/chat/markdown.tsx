import React from 'react';

/**
 * Minimal markdown rendering of the assistant's answers (bold, italic, code, links, lists, headings), shared
 * by the modes of the chat widget. Deliberately dependency-free: the models only produce a simple subset of
 * markdown. Builds React elements (never innerHTML).
 */

const INLINE_RE = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\))/g;

function renderInline(text: string): React.ReactNode[] {
  return text.split(INLINE_RE).filter(Boolean).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={i} className="px-1 py-0.5 rounded-sm bg-ink/10 dark:bg-white/10 text-[12px]">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) {
      return (
        <a
          key={i}
          href={link[2]}
          target="_blank"
          rel="noreferrer"
          className="font-semibold underline decoration-accent decoration-2 underline-offset-2 hover:text-accent-strong"
        >
          {link[1]}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const isFence = (l: string) => l.trim().startsWith('```');
const isListItem = (l: string) => /^\s*([-*•]|\d+[.)])\s+/.test(l);
const isHeading = (l: string) => /^#{1,4}\s+/.test(l);

export function renderMarkdown(text: string): React.ReactNode {
  const blocks: React.ReactNode[] = [];
  const lines = text.split('\n');
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isFence(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !isFence(lines[i])) code.push(lines[i++]);
      i++; // closing fence (or end of text if the stream is in progress)
      blocks.push(
        <pre key={key++} className="my-1.5 p-2.5 rounded-xl bg-ink/90 text-[#f5f2ea] text-[12px] overflow-x-auto">
          <code>{code.join('\n')}</code>
        </pre>
      );
      continue;
    }
    if (isListItem(line)) {
      const items: string[] = [];
      while (i < lines.length && isListItem(lines[i])) {
        items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      }
      blocks.push(
        <ul key={key++} className="my-1 pl-4 list-disc space-y-0.5">
          {items.map((it, j) => <li key={j}>{renderInline(it)}</li>)}
        </ul>
      );
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      blocks.push(<p key={key++} className="mt-2 mb-1 font-bold">{renderInline(heading[1])}</p>);
      i++;
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !isListItem(lines[i]) && !isHeading(lines[i]) && !isFence(lines[i])) {
      para.push(lines[i++]);
    }
    blocks.push(<p key={key++} className="my-1">{renderInline(para.join(' '))}</p>);
  }
  return <>{blocks}</>;
}
