import { useRef, useState } from 'react';
import { Download, HardDrive, RotateCcw, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  db,
  exportDatabaseBackup,
  importDatabaseBackup,
  resetDatabaseToDefaults,
} from '../../db/database';
import { getTodayDateKey } from '../../db/seedData';
import type { Chapter, Flashcard, MistakeItem } from '../../types/models';
import {
  compressImageToDataUrl,
  exportJsonBackupFile,
} from '../../utils/nativeBridge';
import {
  compressOversizedStoredImages,
  pruneChatImages,
  type StorageFootprintStats,
} from '../../utils/storageCleaner';
import { formatBytes } from '../../utils/stats';

interface BackupStoragePanelProps {
  chapters: Chapter[];
  mistakes: MistakeItem[];
  flashcards: Flashcard[];
  storageFootprint: StorageFootprintStats;
  onNotify: (msg: string) => void;
}

export function BackupStoragePanel({
  chapters,
  mistakes,
  flashcards,
  storageFootprint,
  onNotify,
}: BackupStoragePanelProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [includeImagesInExport, setIncludeImagesInExport] = useState(true);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [storageFeedback, setStorageFeedback] = useState<string | null>(null);

  const handleExportBackup = async () => {
    try {
      const payload = await exportDatabaseBackup(db, {
        includeImages: includeImagesInExport,
      });
      const json = JSON.stringify(payload, null, 2);
      const filename = `selfproving-backup-${getTodayDateKey()}.json`;
      const res = await exportJsonBackupFile(filename, json);
      onNotify(
        res.method === 'share'
          ? '已调起系统分享导出备份文件'
          : `已下载备份文件：${filename}`,
      );
    } catch (err) {
      onNotify(`导出失败：${(err as Error)?.message || '未知错误'}`);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const { counts } = await importDatabaseBackup(parsed, db);
      onNotify(
        `恢复成功：${counts.subjects} 个科目、${counts.chapters} 章、${counts.mistakes} 道错题、${counts.flashcards} 张卡片`,
      );
    } catch (err) {
      onNotify(`导入失败：${(err as Error)?.message || 'JSON 格式错误'}`);
    } finally {
      e.target.value = '';
    }
  };

  const handlePruneChatImages = async (olderThanDays: number) => {
    const label = olderThanDays === 0 ? '全部' : `${olderThanDays} 天前`;
    if (
      olderThanDays === 0 &&
      !window.confirm('确定清理全部 AI 对话附图吗？（文字记录、公式笔记与错题本图片都会完整保留）')
    ) {
      return;
    }
    setCleaningStorage(true);
    setStorageFeedback(null);
    try {
      const { updatedMessages, freedBytes } = await pruneChatImages(db, {
        olderThanDays,
      });
      setStorageFeedback(
        updatedMessages > 0
          ? `已清理 ${updatedMessages} 条${label}对话截图，释放 ${formatBytes(freedBytes)} 空间`
          : `暂无${label}对话截图需要清理`,
      );
    } finally {
      setCleaningStorage(false);
    }
  };

  const handleCompressOversizedImages = async () => {
    setCleaningStorage(true);
    setStorageFeedback(null);
    try {
      const { compressedCount, savedBytes } = await compressOversizedStoredImages(
        db,
        compressImageToDataUrl,
      );
      setStorageFeedback(
        compressedCount > 0
          ? `已无损瘦身 ${compressedCount} 张大图，共节省 ${formatBytes(savedBytes)} 空间`
          : '当前全部图片体积已很精简，无需额外压缩',
      );
    } finally {
      setCleaningStorage(false);
    }
  };

  const handleResetDefaults = async () => {
    if (!window.confirm('确定清空当前全部本地学习数据并恢复西交大机械专硕初始模板吗？')) {
      return;
    }
    await resetDatabaseToDefaults(db);
    onNotify('已恢复为初始模板数据');
  };

  return (
    <div className="space-y-3">
      {/* JSON Backup & Restore */}
      <section className="apple-card rounded-2xl p-4">
        <h2 className="text-sm font-bold text-zinc-900">全量 JSON 备份与恢复</h2>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-sm font-bold text-zinc-900 tabular-nums">
              {chapters.length}
            </div>
            <div className="text-[10px] text-zinc-400">考纲章节</div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-sm font-bold text-zinc-900 tabular-nums">
              {mistakes.length}
            </div>
            <div className="text-[10px] text-zinc-400">错题记录</div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] py-2">
            <div className="text-sm font-bold text-zinc-900 tabular-nums">
              {flashcards.length}
            </div>
            <div className="text-[10px] text-zinc-400">抽背卡片</div>
          </div>
        </div>

        <label className="mt-3 flex items-center gap-2 text-xs text-zinc-600">
          <input
            type="checkbox"
            checked={includeImagesInExport}
            onChange={(e) => setIncludeImagesInExport(e.target.checked)}
            className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
          />
          导出备份时包含错题与聊天图片
        </label>

        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportFile}
          className="hidden"
        />

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExportBackup}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white active:scale-98"
          >
            <Download className="h-3.5 w-3.5" />
            导出备份
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-black/[0.08] bg-white py-2.5 text-xs font-semibold text-zinc-700 active:scale-98"
          >
            <Upload className="h-3.5 w-3.5" />
            从 JSON 恢复
          </button>
        </div>
      </section>

      {/* Image Storage Monitor & Slimming */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <HardDrive className="h-4 w-4 text-zinc-400" />
            <h2 className="text-sm font-bold text-zinc-900">图片体积监控与瘦身</h2>
          </div>
          <span className="text-xs font-bold text-[#0F4C81] tabular-nums">
            共 {formatBytes(storageFootprint.totalBytes)}
          </span>
        </div>

        <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-zinc-100">
          {storageFootprint.totalBytes > 0 && (
            <>
              <div
                className="bg-amber-400"
                style={{
                  width: `${Math.round((storageFootprint.mistakeImageBytes / storageFootprint.totalBytes) * 100)}%`,
                }}
                title="错题图片"
              />
              <div
                className="bg-[#0F4C81]"
                style={{
                  width: `${Math.round((storageFootprint.chatImageBytes / storageFootprint.totalBytes) * 100)}%`,
                }}
                title="AI对话图片"
              />
              <div
                className="bg-emerald-500"
                style={{
                  width: `${Math.round(((storageFootprint.docTextBytes + storageFootprint.otherDataBytes) / storageFootprint.totalBytes) * 100)}%`,
                }}
                title="文字与题库数据"
              />
            </>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-1.5 text-[10px]">
          <div className="rounded-xl bg-[#F6F6F3] px-2.5 py-2">
            <div className="flex items-center gap-1 font-semibold text-zinc-700">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
              错题图 ({storageFootprint.mistakeImageCount})
            </div>
            <div className="mt-0.5 tabular-nums text-zinc-500">
              {formatBytes(storageFootprint.mistakeImageBytes)}
            </div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] px-2.5 py-2">
            <div className="flex items-center gap-1 font-semibold text-zinc-700">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0F4C81]" />
              对话图 ({storageFootprint.chatImageCount})
            </div>
            <div className="mt-0.5 tabular-nums text-zinc-500">
              {formatBytes(storageFootprint.chatImageBytes)}
            </div>
          </div>
          <div className="rounded-xl bg-[#F6F6F3] px-2.5 py-2">
            <div className="flex items-center gap-1 font-semibold text-zinc-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              文字数据
            </div>
            <div className="mt-0.5 tabular-nums text-zinc-500">
              {formatBytes(storageFootprint.docTextBytes + storageFootprint.otherDataBytes)}
            </div>
          </div>
        </div>

        {storageFeedback && (
          <div className="mt-2.5 rounded-xl bg-[#0F4C81]/8 px-3 py-2 text-[11px] font-medium text-[#0F4C81]">
            {storageFeedback}
          </div>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={cleaningStorage || storageFootprint.oversizedImageCount === 0}
            onClick={() => void handleCompressOversizedImages()}
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-black/[0.08] bg-white px-2 py-2 text-[11px] font-semibold text-zinc-800 disabled:opacity-45"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            瘦身大图 ({storageFootprint.oversizedImageCount})
          </button>
          <button
            type="button"
            disabled={cleaningStorage || storageFootprint.chatImageCount === 0}
            onClick={() =>
              void handlePruneChatImages(storageFootprint.oldChatImageCount > 0 ? 30 : 0)
            }
            className="inline-flex items-center justify-center gap-1 rounded-xl border border-black/[0.08] bg-white px-2 py-2 text-[11px] font-semibold text-zinc-800 disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0 text-amber-500" />
            {storageFootprint.oldChatImageCount > 0
              ? `清 30 天前对话图 (${storageFootprint.oldChatImageCount})`
              : `清空对话附图 (${storageFootprint.chatImageCount})`}
          </button>
        </div>
        <p className="mt-2 text-[10px] text-zinc-400">
          清理对话附图仅移除聊天中的旧照片，所有文字记录、公式笔记与错题本图片都会完整保留。
        </p>
      </section>

      {/* Danger Zone */}
      <button
        type="button"
        onClick={handleResetDefaults}
        className="apple-card inline-flex w-full items-center justify-center gap-1.5 rounded-2xl py-3 text-xs font-semibold text-rose-600 active:scale-99"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        重置为初始西交大专硕模板
      </button>
    </div>
  );
}
