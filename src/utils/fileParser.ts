import JSZip from 'jszip';
import type { FileAttachment } from '../types/models';
import { compressImageToDataUrl } from './nativeBridge';
import { createId } from './stats';

export const MAX_EXTRACTED_CHARS = 24_000;

export const ACCEPTED_UPLOAD_TYPES =
  'image/*,.pdf,.docx,.txt,.md,.markdown,.csv,.json,.tex,.py,.c,.cpp,.h,.m,.js,.ts,.html,.xml,.log,.yaml,.yml';

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'json',
  'tex',
  'py',
  'c',
  'cpp',
  'h',
  'm',
  'js',
  'ts',
  'tsx',
  'jsx',
  'html',
  'xml',
  'log',
  'yaml',
  'yml',
]);

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

export function truncateExtractedText(raw: string): { text: string; truncated: boolean } {
  const cleaned = raw.replace(/\r\n/g, '\n').trim();
  if (cleaned.length <= MAX_EXTRACTED_CHARS) {
    return { text: cleaned, truncated: false };
  }
  return {
    text: `${cleaned.slice(0, MAX_EXTRACTED_CHARS)}\n\n[...文件内容过长，已自动截取前 ${MAX_EXTRACTED_CHARS} 字...]`,
    truncated: true,
  };
}

export async function extractDocxText(buffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('无法读取 Word 文档正文（缺少 word/document.xml）');
  }
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(docXml, 'application/xml');
  const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));
  const lines: string[] = [];

  for (const p of paragraphs) {
    const runs = Array.from(p.getElementsByTagName('w:t'));
    const text = runs.map((node) => node.textContent ?? '').join('');
    if (text.trim()) {
      lines.push(text.trim());
    }
  }
  return lines.join('\n');
}

export async function extractPdfText(
  buffer: ArrayBuffer,
): Promise<{ text: string; pageCount: number }> {
  const [pdfjsLib, workerUrlMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrlMod.default;

  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const maxPages = Math.min(pdf.numPages, 40);
  const sections: string[] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (pageText) {
      sections.push(`--- 第 ${pageNum} 页 ---\n${pageText}`);
    }
  }

  return {
    text: sections.join('\n\n'),
    pageCount: pdf.numPages,
  };
}

export async function parseUploadedFile(file: File): Promise<FileAttachment> {
  const ext = getFileExtension(file.name);
  const isImage =
    file.type.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'].includes(ext);

  if (isImage) {
    const dataUrl = await compressImageToDataUrl(file);
    return {
      id: createId('att'),
      name: file.name || '题目图片.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      kind: 'image',
      dataUrl,
    };
  }

  if (ext === 'pdf' || file.type === 'application/pdf') {
    const buffer = await file.arrayBuffer();
    const { text, pageCount } = await extractPdfText(buffer);
    if (!text.trim()) {
      throw new Error(
        `「${file.name}」未提取到可选文字（可能是纯扫描图片 PDF），建议截图或拍照上传让视觉模型讲解。`,
      );
    }
    const { text: safeText, truncated } = truncateExtractedText(text);
    return {
      id: createId('att'),
      name: file.name,
      mimeType: 'application/pdf',
      size: file.size,
      kind: 'document',
      extractedText: safeText,
      pageCount,
      truncated,
    };
  }

  if (
    ext === 'docx' ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const buffer = await file.arrayBuffer();
    const raw = await extractDocxText(buffer);
    if (!raw.trim()) {
      throw new Error(`「${file.name}」正文为空，无法提取文字内容。`);
    }
    const { text: safeText, truncated } = truncateExtractedText(raw);
    return {
      id: createId('att'),
      name: file.name,
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: file.size,
      kind: 'document',
      extractedText: safeText,
      truncated,
    };
  }

  if (TEXT_EXTENSIONS.has(ext) || file.type.startsWith('text/')) {
    const raw = await file.text();
    if (!raw.trim()) {
      throw new Error(`「${file.name}」文件内容为空。`);
    }
    const { text: safeText, truncated } = truncateExtractedText(raw);
    return {
      id: createId('att'),
      name: file.name,
      mimeType: file.type || 'text/plain',
      size: file.size,
      kind: 'document',
      extractedText: safeText,
      truncated,
    };
  }

  throw new Error(
    `暂不支持「.${ext || '未知'}」格式。目前支持：图片（JPG/PNG/WebP）、PDF、Word（.docx）以及 TXT/Markdown/CSV/代码等文本文件。`,
  );
}
