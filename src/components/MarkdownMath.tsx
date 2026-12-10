import { useRef, useState, type ComponentPropsWithoutRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Check, Copy } from 'lucide-react';
import { hapticLight } from '../utils/haptics';
import { showGlobalToast } from '../utils/toastBus';

const RAW_MATH_ENVS = new Set([
  'aligned',
  'align',
  'align*',
  'gather',
  'gather*',
  'cases',
  'dcases',
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'array',
  'split',
  'equation',
  'equation*',
]);

function isEscaped(text: string, index: number): boolean {
  let slashCount = 0;
  for (let k = index - 1; k >= 0 && text[k] === '\\'; k--) {
    slashCount++;
  }
  return slashCount % 2 === 1;
}

function getCurrentLinePrefix(out: string): string {
  const lastNl = out.lastIndexOf('\n');
  return lastNl === -1 ? out : out.slice(lastNl + 1);
}

function hasUnclosedBoldOnLine(line: string): boolean {
  let count = 0;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '*' && line[i + 1] === '*' && !isEscaped(line, i)) {
      count++;
      i++;
    }
  }
  return count % 2 === 1;
}

function detectListBlockIndent(out: string): string {
  // Check recent non-empty lines back to the start of the current paragraph/list item
  const lines = out.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (l.trim() === '') break;
    const listMatch = l.match(/^(\s*)(?:[-*+]|\d+\.)\s+/);
    if (listMatch) {
      // Cap at 3 spaces so Markdown never treats it as an indented code block
      return listMatch[1].length >= 2 ? '   ' : '  ';
    }
  }
  return '';
}

function appendDisplayMathBlock(
  out: string,
  body: string,
  trailingBoldCleanup: boolean,
): { nextOut: string; consumedTrailingBold: boolean } {
  let result = out;
  const currentLine = getCurrentLinePrefix(result);
  const unclosedBold = hasUnclosedBoldOnLine(currentLine);

  if (unclosedBold) {
    // If current line only has `**` and spaces, drop the dangling `**`; otherwise close it cleanly
    const lastBoldIdx = result.lastIndexOf('**');
    const afterBold = result.slice(lastBoldIdx + 2);
    if (afterBold.trim() === '') {
      result = result.slice(0, lastBoldIdx);
    } else {
      result = `${result.trimEnd()}**`;
    }
  }

  const trimmedBody = body.trim();
  if (!trimmedBody) {
    return { nextOut: result, consumedTrailingBold: unclosedBold && trailingBoldCleanup };
  }

  const listIndent = detectListBlockIndent(result);
  const blockIndent = listIndent;

  // Ensure blank line before block math (keeping list continuity when inside a list item)
  result = result.replace(/[ \t]+$/, '');
  if (result.length > 0) {
    if (result.endsWith('\n\n')) {
      // already separated
    } else if (result.endsWith('\n')) {
      result += '\n';
    } else {
      result += '\n\n';
    }
  }

  const indentedBody = trimmedBody
    .split('\n')
    .map((line) => (line.trim() ? `${blockIndent}${line.trimEnd()}` : ''))
    .join('\n');

  result += `${blockIndent}$$\n${indentedBody}\n${blockIndent}$$`;

  return {
    nextOut: result,
    consumedTrailingBold: unclosedBold && trailingBoldCleanup,
  };
}

/**
 * Normalizes math syntax (`$$...$$`, `\[...\]`, `\(...\)`, and bare `\begin{aligned}...\end{aligned}`)
 * so that `remark-math@6` + `rehype-katex` consistently renders inline and display equations
 * while preserving fenced and inline code blocks untouched.
 */
export function normalizeMathMarkdown(raw: string): string {
  if (!raw) return raw;
  const text = raw.replace(/\r\n/g, '\n');
  if (
    !text.includes('$$') &&
    !text.includes('\\[') &&
    !text.includes('\\(') &&
    !text.includes('\\begin{')
  ) {
    return text;
  }

  let out = '';
  let i = 0;
  const len = text.length;

  while (i < len) {
    const atLineStart = i === 0 || text[i - 1] === '\n';

    // 1. Preserve fenced code blocks untouched
    if (atLineStart) {
      const restOfLineEnd = text.indexOf('\n', i);
      const lineEnd = restOfLineEnd === -1 ? len : restOfLineEnd;
      const line = text.slice(i, lineEnd);
      const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
      if (fenceMatch) {
        const markerChar = fenceMatch[1][0];
        const markerLen = fenceMatch[1].length;
        out += line;
        i = lineEnd;
        if (i < len) {
          out += '\n';
          i++;
        }
        while (i < len) {
          const nextNl = text.indexOf('\n', i);
          const curEnd = nextNl === -1 ? len : nextNl;
          const curLine = text.slice(i, curEnd);
          out += curLine;
          i = curEnd;
          if (i < len) {
            out += '\n';
            i++;
          }
          const closeRe = new RegExp(`^\\s*${markerChar === '`' ? '`' : '~'}{${markerLen},}\\s*$`);
          if (closeRe.test(curLine)) {
            break;
          }
        }
        continue;
      }
    }

    // 2. Preserve inline code spans (`...`) untouched
    if (text[i] === '`' && !isEscaped(text, i)) {
      let ticks = 0;
      while (i + ticks < len && text[i + ticks] === '`') ticks++;
      const delimiter = '`'.repeat(ticks);
      const closeIdx = text.indexOf(delimiter, i + ticks);
      if (closeIdx !== -1 && !text.slice(i + ticks, closeIdx).includes('\n\n')) {
        out += text.slice(i, closeIdx + ticks);
        i = closeIdx + ticks;
        continue;
      }
      out += delimiter;
      i += ticks;
      continue;
    }

    // 3. Display math block `$$ ... $$`
    if (text[i] === '$' && text[i + 1] === '$' && !isEscaped(text, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < len - 1) {
        if (text[j] === '$' && text[j + 1] === '$' && !isEscaped(text, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const body = text.slice(i + 2, closeIdx);
        const afterPos = closeIdx + 2;
        const hasImmediateBold = text.slice(afterPos).startsWith('**');
        const { nextOut, consumedTrailingBold } = appendDisplayMathBlock(
          out,
          body,
          hasImmediateBold,
        );
        out = nextOut;
        i = afterPos + (consumedTrailingBold ? 2 : 0);
        // Ensure separation from following non-empty text
        if (i < len && text[i] !== '\n') {
          const remaining = text.slice(i);
          if (remaining.trim().length > 0) {
            out += '\n\n';
            while (i < len && (text[i] === ' ' || text[i] === '\t')) i++;
          }
        } else if (i < len && text[i] === '\n' && text[i + 1] !== '\n') {
          const nextLineEnd = text.indexOf('\n', i + 1);
          const nextLine = text.slice(i + 1, nextLineEnd === -1 ? len : nextLineEnd);
          if (nextLine.trim().length > 0) {
            out += '\n\n';
            i++;
          }
        }
        continue;
      }
    }

    // 4. Preserve existing inline math `$ ... $` so internal `\[` or `\\[` is never touched
    if (text[i] === '$' && text[i + 1] !== '$' && !isEscaped(text, i)) {
      let closeIdx = -1;
      let j = i + 1;
      while (j < len) {
        if (text[j] === '\n' && text[j + 1] === '\n') break;
        if (text[j] === '$' && text[j + 1] !== '$' && !isEscaped(text, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1 && closeIdx > i + 1) {
        out += text.slice(i, closeIdx + 1);
        i = closeIdx + 1;
        continue;
      }
    }

    // 5. LaTeX display math `\[ ... \]` (single-line, inline-embedded, or multiline)
    if (text[i] === '\\' && text[i + 1] === '[' && !isEscaped(text, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < len - 1) {
        if (text[j] === '\\' && text[j + 1] === ']' && !isEscaped(text, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const body = text.slice(i + 2, closeIdx);
        const afterPos = closeIdx + 2;
        const hasImmediateBold = text.slice(afterPos).startsWith('**');
        const { nextOut, consumedTrailingBold } = appendDisplayMathBlock(
          out,
          body,
          hasImmediateBold,
        );
        out = nextOut;
        i = afterPos + (consumedTrailingBold ? 2 : 0);
        if (i < len && text[i] !== '\n') {
          const remaining = text.slice(i);
          if (remaining.trim().length > 0) {
            out += '\n\n';
            while (i < len && (text[i] === ' ' || text[i] === '\t')) i++;
          }
        } else if (i < len && text[i] === '\n' && text[i + 1] !== '\n') {
          const nextLineEnd = text.indexOf('\n', i + 1);
          const nextLine = text.slice(i + 1, nextLineEnd === -1 ? len : nextLineEnd);
          if (nextLine.trim().length > 0) {
            out += '\n\n';
            i++;
          }
        }
        continue;
      }
    }

    // 6. LaTeX inline math `\( ... \)`
    if (text[i] === '\\' && text[i + 1] === '(' && !isEscaped(text, i)) {
      let closeIdx = -1;
      let j = i + 2;
      while (j < len - 1) {
        if (text[j] === '\\' && text[j + 1] === ')' && !isEscaped(text, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = text
          .slice(i + 2, closeIdx)
          .trim()
          .replace(/\s*\n\s*/g, ' ');
        if (inner) {
          out += `$${inner}$`;
        }
        i = closeIdx + 2;
        continue;
      }
    }

    // 7. Bare LaTeX math environment `\begin{aligned}...\end{aligned}` outside math delimiters
    if (text[i] === '\\' && text.startsWith('\\begin{', i) && !isEscaped(text, i)) {
      const envEndBrace = text.indexOf('}', i + 7);
      if (envEndBrace !== -1) {
        const envName = text.slice(i + 7, envEndBrace).trim();
        if (RAW_MATH_ENVS.has(envName)) {
          const endTag = `\\end{${envName}}`;
          const endIdx = text.indexOf(endTag, envEndBrace + 1);
          if (endIdx !== -1) {
            const fullEnv = text.slice(i, endIdx + endTag.length);
            const afterPos = endIdx + endTag.length;
            const hasImmediateBold = text.slice(afterPos).startsWith('**');
            const { nextOut, consumedTrailingBold } = appendDisplayMathBlock(
              out,
              fullEnv,
              hasImmediateBold,
            );
            out = nextOut;
            i = afterPos + (consumedTrailingBold ? 2 : 0);
            if (i < len && text[i] !== '\n' && text.slice(i).trim().length > 0) {
              out += '\n\n';
              while (i < len && (text[i] === ' ' || text[i] === '\t')) i++;
            }
            continue;
          }
        }
      }
    }

    out += text[i];
    i++;
  }

  return out;
}

function CodeBlockPre({ children, ...props }: ComponentPropsWithoutRef<'pre'>) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const raw = preRef.current?.innerText ?? preRef.current?.textContent ?? '';
    const text = raw.replace(/\n$/, '');
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Fallback ignored if clipboard unavailable
    }
    setCopied(true);
    void hapticLight();
    showGlobalToast('代码已复制', 'success');
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="group relative my-2">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="复制代码"
        className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-800/80 px-2 py-1 text-[10px] font-medium text-zinc-200 backdrop-blur-md transition hover:bg-zinc-700/90 active:scale-95"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-emerald-400" />
            <span>✓</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            <span>复制</span>
          </>
        )}
      </button>
      <pre ref={preRef} {...props}>
        {children}
      </pre>
    </div>
  );
}

interface MarkdownMathProps {
  content: string;
  className?: string;
}

export function MarkdownMath({ content, className = '' }: MarkdownMathProps) {
  const normalized = normalizeMathMarkdown(content);

  return (
    <div className={`markdown-math text-sm ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={{
          pre: CodeBlockPre,
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-xl border border-slate-200/80 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                {children}
              </table>
            </div>
          ),
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
