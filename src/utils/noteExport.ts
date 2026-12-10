import type { ChatMessage, MistakeItem, Subject } from '../types/models';

export function formatConversationAsMarkdown(params: {
  title: string;
  sectionLabel: string;
  messages: ChatMessage[];
  exportedAt?: Date;
}): string {
  const dateStr = (params.exportedAt ?? new Date()).toLocaleString('zh-CN', {
    hour12: false,
  });
  const lines: string[] = [
    `# ${params.title}`,
    '',
    `- 来源模块：${params.sectionLabel}`,
    `- 导出时间：${dateStr}`,
    '',
    '---',
    '',
  ];

  params.messages.forEach((msg, index) => {
    const timeStr = new Date(msg.createdAt).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const roleLabel = msg.role === 'user' ? '我的提问' : 'AI 解答';
    lines.push(`## ${index + 1}. ${roleLabel}（${timeStr}）`);
    lines.push('');

    if (msg.attachments && msg.attachments.length > 0) {
      const names = msg.attachments.map((a) => `\`${a.name}\``).join('、');
      lines.push(`> 附带资料：${names}`);
      lines.push('');
    } else if (msg.imageDataUrl) {
      lines.push('> 附带题目图片（本地已存档）');
      lines.push('');
    }

    if (msg.reasoning) {
      lines.push('<details>');
      lines.push('<summary>思考过程</summary>');
      lines.push('');
      lines.push(msg.reasoning.trim());
      lines.push('');
      lines.push('</details>');
      lines.push('');
    }

    lines.push(msg.content.trim());
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n').trim() + '\n';
}

export function formatSingleNoteAsMarkdown(params: {
  title: string;
  content: string;
  question?: string;
  reasoning?: string;
}): string {
  const lines: string[] = [`# ${params.title}`, ''];
  if (params.question) {
    lines.push('## 题目 / 提问', '', params.question.trim(), '');
  }
  if (params.reasoning) {
    lines.push('## 思考过程', '', params.reasoning.trim(), '');
  }
  lines.push('## 详细笔记', '', params.content.trim(), '');
  return lines.join('\n');
}

export function formatMistakesAsMarkdown(params: {
  mistakes: MistakeItem[];
  subjects: Subject[];
  filterLabel?: string;
}): string {
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));
  const lines: string[] = [
    `# 考研错题复盘清单${params.filterLabel ? `（${params.filterLabel}）` : ''}`,
    '',
    `- 错题总数：${params.mistakes.length} 道`,
    `- 导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    '',
    '---',
    '',
  ];

  params.mistakes.forEach((m, idx) => {
    const subjName = subjectMap.get(m.subjectId)?.shortName ?? '其他';
    lines.push(`## ${idx + 1}. [${subjName}] ${m.title}`);
    lines.push('');
    lines.push(`- 错因归类：\`${m.errorReason}\``);
    lines.push('');
    if (m.questionText.trim()) {
      lines.push('**题目描述**');
      lines.push('');
      lines.push(m.questionText.trim());
      lines.push('');
    }
    if (m.answerNote.trim()) {
      lines.push('**复盘解析**');
      lines.push('');
      lines.push(m.answerNote.trim());
      lines.push('');
    }
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n').trim() + '\n';
}
