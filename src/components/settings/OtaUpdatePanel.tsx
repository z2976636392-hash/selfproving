import { useEffect, useState } from 'react';
import { CloudDownload, RefreshCw } from 'lucide-react';
import { db } from '../../db/database';
import { createDefaultOtaConfig } from '../../db/seedData';
import type { AppSettings } from '../../types/models';
import { isNativePlatform } from '../../utils/nativeBridge';
import {
  checkOtaUpdate,
  downloadAndApplyOtaUpdate,
  resetToBuiltinVersion,
  type OtaCheckResult,
} from '../../utils/otaUpdater';

interface OtaUpdatePanelProps {
  settings: AppSettings;
  runningVersion: string;
  isOtaBundle: boolean;
}

export function OtaUpdatePanel({
  settings,
  runningVersion,
  isOtaBundle,
}: OtaUpdatePanelProps) {
  const mergedOta = { ...createDefaultOtaConfig(), ...settings.otaConfig };
  const [otaManifestUrl, setOtaManifestUrl] = useState(mergedOta.manifestUrl);
  const [otaAutoCheck, setOtaAutoCheck] = useState(mergedOta.autoCheck);
  const [otaUseMirror, setOtaUseMirror] = useState(mergedOta.useChinaMirror);
  const [otaMirrorPrefix, setOtaMirrorPrefix] = useState(mergedOta.mirrorPrefix);
  const [checkingOta, setCheckingOta] = useState(false);
  const [applyingOta, setApplyingOta] = useState(false);
  const [pendingOtaResult, setPendingOtaResult] = useState<OtaCheckResult | null>(null);
  const [otaMsg, setOtaMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const nextOta = { ...createDefaultOtaConfig(), ...settings.otaConfig };
    setOtaManifestUrl(nextOta.manifestUrl);
    setOtaAutoCheck(nextOta.autoCheck);
    setOtaUseMirror(nextOta.useChinaMirror);
    setOtaMirrorPrefix(nextOta.mirrorPrefix);
  }, [settings.otaConfig]);

  const handleSaveOtaConfig = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const otaConfig = {
      manifestUrl: otaManifestUrl.trim(),
      autoCheck: otaAutoCheck,
      useChinaMirror: otaUseMirror,
      mirrorPrefix: otaMirrorPrefix.trim(),
    };
    await db.settings.update('main', { otaConfig });
    setOtaMsg({ type: 'ok', text: '云端更新配置已保存' });
    return otaConfig;
  };

  const handleCheckOta = async () => {
    setCheckingOta(true);
    setOtaMsg(null);
    setPendingOtaResult(null);
    try {
      const otaConfig = await handleSaveOtaConfig();
      const res = await checkOtaUpdate(otaConfig);
      if (res.hasUpdate) {
        setPendingOtaResult(res);
        setOtaMsg({
          type: 'ok',
          text: `发现新版本 v${res.remoteVersion}（当前 v${res.currentVersion}）${res.manifest.notes ? `：${res.manifest.notes}` : ''}`,
        });
      } else {
        setOtaMsg({
          type: 'ok',
          text: `当前已是最新版本（v${res.currentVersion}，云端 v${res.remoteVersion}）`,
        });
      }
    } catch (err) {
      setOtaMsg({
        type: 'err',
        text: (err as Error)?.message || '检查更新失败',
      });
    } finally {
      setCheckingOta(false);
    }
  };

  const handleApplyOta = async () => {
    if (!pendingOtaResult) return;
    setApplyingOta(true);
    setOtaMsg({ type: 'ok', text: `正在下载 v${pendingOtaResult.remoteVersion} 更新包...` });
    try {
      const otaConfig = {
        manifestUrl: otaManifestUrl.trim(),
        autoCheck: otaAutoCheck,
        useChinaMirror: otaUseMirror,
        mirrorPrefix: otaMirrorPrefix.trim(),
      };
      await downloadAndApplyOtaUpdate(pendingOtaResult, otaConfig);
    } catch (err) {
      setOtaMsg({
        type: 'err',
        text: (err as Error)?.message || '热更新下载失败',
      });
      setApplyingOta(false);
    }
  };

  const handleResetBuiltinOta = async () => {
    if (!window.confirm('确定回滚到安装包内置版本吗？（你的学习数据不会丢失）')) return;
    await resetToBuiltinVersion();
  };

  return (
    <div className="space-y-3">
      {/* Current Version & Quick Update */}
      <section className="apple-card rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-medium text-zinc-400">当前运行版本</div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-xl font-extrabold text-zinc-900 tabular-nums">
                v{runningVersion}
              </span>
              <span className="rounded-full bg-[#0F4C81]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F4C81]">
                {isOtaBundle ? 'OTA 热更包' : 'APK 内置'}
              </span>
            </div>
          </div>
          <CloudDownload className="h-6 w-6 text-zinc-300" />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-zinc-500">
          前端代码推送至云端后，点下方即可将新版网页包下载到手机本地，免重装 APK 且更新完仍支持完全离线使用。
        </p>

        {otaMsg && (
          <div
            className={`mt-3 rounded-xl px-3 py-2 text-xs ${
              otaMsg.type === 'ok'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            {otaMsg.text}
          </div>
        )}

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={checkingOta || applyingOta}
            onClick={() => void handleCheckOta()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingOta ? 'animate-spin' : ''}`} />
            {checkingOta ? '检查中...' : '检查新版本'}
          </button>
          {pendingOtaResult && (
            <button
              type="button"
              disabled={applyingOta}
              onClick={() => void handleApplyOta()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              <CloudDownload className="h-3.5 w-3.5" />
              {applyingOta ? '下载更新中...' : `立即热更 v${pendingOtaResult.remoteVersion}`}
            </button>
          )}
        </div>

        {isNativePlatform() && isOtaBundle && (
          <button
            type="button"
            onClick={() => void handleResetBuiltinOta()}
            className="mt-2 w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] py-2 text-[11px] font-medium text-zinc-600"
          >
            回滚到安装包内置版本
          </button>
        )}
      </section>

      {/* OTA Manifest & Mirror Settings */}
      <section className="apple-card rounded-2xl p-4">
        <h2 className="text-sm font-bold text-zinc-900">更新源与加速设置</h2>
        <form onSubmit={handleSaveOtaConfig} className="mt-3 space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">
              更新清单地址（version.json）
            </label>
            <input
              type="url"
              value={otaManifestUrl}
              onChange={(e) => setOtaManifestUrl(e.target.value)}
              placeholder="https://github.com/你的账号/仓库/releases/download/ota-latest/version.json"
              className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-0.5 text-xs text-zinc-600">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={otaAutoCheck}
                onChange={(e) => setOtaAutoCheck(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
              />
              启动时自动检查
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={otaUseMirror}
                onChange={(e) => setOtaUseMirror(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0F4C81]"
              />
              国内 GitHub 加速镜像
            </label>
          </div>

          {otaUseMirror && (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-zinc-500">
                加速镜像前缀（留空则直连）
              </label>
              <input
                type="url"
                value={otaMirrorPrefix}
                onChange={(e) => setOtaMirrorPrefix(e.target.value)}
                placeholder="https://ghfast.top/"
                className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>
          )}

          <button
            type="submit"
            className="w-full rounded-xl border border-black/[0.08] bg-[#F9F9F7] py-2 text-xs font-semibold text-zinc-700"
          >
            保存更新源配置
          </button>
        </form>
      </section>
    </div>
  );
}
