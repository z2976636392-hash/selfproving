import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

/**
 * Normalizes display math blocks (`$$...$$` and `\[...\]`) so that
 * `remark-math@6` always parses them as block-level `mathFlow` (rendered with
 * KaTeX `displayMode: true` and `.katex-display`) instead of downgrading
 * single-line `$$...$$` to inline math or throwing parse errors on multiline
 * blocks that share a line with `$$`.
 */
export function normalizeMathMarkdown(raw: string): string {
  if (!raw || (!raw.includes('$$') && !raw.includes('\\['))) {
    return raw;
  }

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceMarker = '';
  let inMathBlock = false;
  let mathIndent = '';

  const pushBlankIfNeeded = () => {
    if (out.length > 0 && out[out.length - 1].trim() !== '') {
      out.push('');
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Preserve fenced code blocks untouched
    if (!inMathBlock) {
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        if (!inFence) {
          inFence = true;
          fenceMarker = fenceMatch[1][0];
        } else if (trimmed.startsWith(fenceMarker.repeat(3))) {
          inFence = false;
          fenceMarker = '';
        }
        out.push(line);
        continue;
      }
      if (inFence) {
        out.push(line);
        continue;
      }
    }

    // Inside an open multiline $$ block
    if (inMathBlock) {
      if (trimmed === '$$') {
        out.push(`${mathIndent}$$`);
        inMathBlock = false;
        mathIndent = '';
        if (i + 1 < lines.length && lines[i + 1].trim() !== '') {
          out.push('');
        }
      } else if (trimmed.endsWith('$$') && !trimmed.endsWith('\\$$')) {
        const body = trimmed.slice(0, -2).trimEnd();
        if (body) out.push(`${mathIndent}${body}`);
        out.push(`${mathIndent}$$`);
        inMathBlock = false;
        mathIndent = '';
        if (i + 1 < lines.length && lines[i + 1].trim() !== '') {
          out.push('');
        }
      } else {
        out.push(line);
      }
      continue;
    }

    // Leading whitespace of current line (cap at 3 spaces so Markdown never turns it into an indented code block)
    const indentMatch = line.match(/^(\s*)/);
    const rawIndent = indentMatch ? indentMatch[1] : '';
    const safeIndent = rawIndent.length >= 4 ? '  ' : rawIndent;

    // Case 1: Single-line display math `$$...$$`
    const singleLineDollar = trimmed.match(/^\$\$(.+?)\$\$$/);
    if (singleLineDollar) {
      const expr = singleLineDollar[1].trim();
      pushBlankIfNeeded();
      out.push(`${safeIndent}$$`);
      out.push(`${safeIndent}${expr}`);
      out.push(`${safeIndent}$$`);
      if (i + 1 < lines.length && lines[i + 1].trim() !== '') {
        out.push('');
      }
      continue;
    }

    // Case 2: Single-line LaTeX display math `\[...\]`
    const singleLineBracket = trimmed.match(/^\\\[(.+?)\\\]$/);
    if (singleLineBracket) {
      const expr = singleLineBracket[1].trim();
      pushBlankIfNeeded();
      out.push(`${safeIndent}$$`);
      out.push(`${safeIndent}${expr}`);
      out.push(`${safeIndent}$$`);
      if (i + 1 < lines.length && lines[i + 1].trim() !== '') {
        out.push('');
      }
      continue;
    }

    // Case 3: Opening `$$` with content on the same line (multiline block)
    if (trimmed.startsWith('$$') && !trimmed.slice(2).includes('$$')) {
      const rest = trimmed.slice(2).trim();
      pushBlankIfNeeded();
      out.push(`${safeIndent}$$`);
      if (rest) out.push(`${safeIndent}${rest}`);
      inMathBlock = true;
      mathIndent = safeIndent;
      continue;
    }

    out.push(line);
  }

  return out.join('\n');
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
        rehypePlugins={[rehypeKatex]}
        components={{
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
