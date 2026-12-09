import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

interface MarkdownMathProps {
  content: string;
  className?: string;
}

export function MarkdownMath({ content, className = '' }: MarkdownMathProps) {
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
        {content}
      </ReactMarkdown>
    </div>
  );
}
