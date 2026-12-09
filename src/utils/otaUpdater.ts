import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import type { OtaConfig } from '../types/models';
import { createDefaultOtaConfig } from '../db/seedData';

export interface OtaManifest {
  version: string;
  url: string;
  checksum?: string;
  notes?: string;
  publishedAt?: string;
}

export interface OtaCheckResult {
  currentVersion: string;
  remoteVersion: string;
  hasUpdate: boolean;
  manifest: OtaManifest;
  resolvedBundleUrl: string;
}

export function getBundledAppVersion(): string {
  try {
    return typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

export function compareVersions(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function applyMirrorUrl(rawUrl: string, config: OtaConfig): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (!config.useChinaMirror) return trimmed;
  const prefix = config.mirrorPrefix.trim();
  if (!prefix) return trimmed;
  if (!trimmed.startsWith('https://github.com/') && !trimmed.startsWith('https://raw.githubusercontent.com/')) {
    return trimmed;
  }
  if (trimmed.startsWith(prefix)) return trimmed;
  const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
  return `${normalizedPrefix}${trimmed}`;
}

export async function notifyOtaAppReady(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Safe ignore if updater is unavailable
  }
}

export async function getRunningVersion(): Promise<{
  version: string;
  isOtaBundle: boolean;
}> {
  const bundled = getBundledAppVersion();
  if (!Capacitor.isNativePlatform()) {
    return { version: bundled, isOtaBundle: false };
  }
  try {
    const info = await CapacitorUpdater.current();
    const activeVer = info?.bundle?.version;
    if (activeVer && activeVer !== 'builtin') {
      return { version: activeVer, isOtaBundle: true };
    }
    return { version: bundled, isOtaBundle: false };
  } catch {
    return { version: bundled, isOtaBundle: false };
  }
}

async function fetchJsonWithFallback(urls: string[]): Promise<{ data: unknown; usedUrl: string }> {
  let lastError: Error | null = null;
  for (const url of urls) {
    if (!url) continue;
    try {
      const bustUrl = `${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`;
      if (Capacitor.isNativePlatform()) {
        const res = await CapacitorHttp.get({
          url: bustUrl,
          headers: { Accept: 'application/json' },
          connectTimeout: 8000,
          readTimeout: 8000,
        });
        if (res.status >= 200 && res.status < 300) {
          const parsed = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
          return { data: parsed, usedUrl: url };
        }
        lastError = new Error(`HTTP ${res.status}`);
      } else {
        const res = await fetch(bustUrl, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          return { data: await res.json(), usedUrl: url };
        }
        lastError = new Error(`HTTP ${res.status}`);
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('网络请求失败');
    }
  }
  throw lastError ?? new Error('无法获取更新清单');
}

export async function checkOtaUpdate(
  rawConfig?: OtaConfig,
): Promise<OtaCheckResult> {
  const config: OtaConfig = { ...createDefaultOtaConfig(), ...rawConfig };
  const baseManifestUrl = config.manifestUrl.trim();
  if (!baseManifestUrl) {
    throw new Error('请先填写云端更新清单地址（version.json）');
  }

  const mirroredManifest = applyMirrorUrl(baseManifestUrl, config);
  const candidateUrls =
    mirroredManifest !== baseManifestUrl
      ? [mirroredManifest, baseManifestUrl]
      : [baseManifestUrl];

  let payload: unknown;
  let usedMirror = false;
  try {
    const res = await fetchJsonWithFallback(candidateUrls);
    payload = res.data;
    usedMirror = res.usedUrl === mirroredManifest && mirroredManifest !== baseManifestUrl;
  } catch (err) {
    throw new Error(
      `检查更新失败（${(err as Error)?.message || '网络错误'}）。若使用 GitHub Releases，请确认仓库已设为公开（Public）且已发布过一次 ota-latest。`,
    );
  }

  const manifest = payload as Partial<OtaManifest>;
  if (!manifest?.version || !manifest?.url) {
    throw new Error('更新清单格式无效（缺少 version 或 url 字段）');
  }

  const { version: currentVersion } = await getRunningVersion();
  const hasUpdate = compareVersions(manifest.version, currentVersion) > 0;
  const resolvedBundleUrl = usedMirror
    ? applyMirrorUrl(manifest.url, config)
    : applyMirrorUrl(manifest.url, config);

  return {
    currentVersion,
    remoteVersion: manifest.version,
    hasUpdate,
    manifest: {
      version: manifest.version,
      url: manifest.url,
      checksum: manifest.checksum,
      notes: manifest.notes,
      publishedAt: manifest.publishedAt,
    },
    resolvedBundleUrl,
  };
}

export async function downloadAndApplyOtaUpdate(
  checkResult: OtaCheckResult,
  rawConfig?: OtaConfig,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('网页浏览器预览模式无需热更新，刷新网页即可看到最新代码；该功能用于安卓 App 端。');
  }

  const checksum = checkResult.manifest.checksum?.trim() ?? '';
  if (!checksum) {
    throw new Error('云端更新清单缺少 SHA-256 校验码（checksum），请等待云端重新生成 version.json');
  }

  const config: OtaConfig = { ...createDefaultOtaConfig(), ...rawConfig };
  const rawUrl = checkResult.manifest.url;
  const candidates: string[] = [];
  const pushUnique = (u: string) => {
    if (u && !candidates.includes(u)) candidates.push(u);
  };

  if (config.useChinaMirror) {
    pushUnique(applyMirrorUrl(rawUrl, config));
    for (const fallbackMirror of ['https://ghfast.top/', 'https://gh-proxy.com/', 'https://gh-proxy.org/']) {
      if (rawUrl.startsWith('https://github.com/')) {
        pushUnique(`${fallbackMirror}${rawUrl}`);
      }
    }
  }
  pushUnique(rawUrl);

  let bundle = null;
  let lastErr: Error | null = null;
  for (const url of candidates) {
    try {
      bundle = await CapacitorUpdater.download({
        url,
        version: checkResult.remoteVersion,
        checksum,
      });
      if (bundle?.id) break;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('下载更新包失败');
    }
  }

  if (!bundle?.id) {
    throw lastErr ?? new Error('下载热更新包失败，请检查网络或切换镜像开关后重试');
  }

  await CapacitorUpdater.set({ id: bundle.id });
}

export async function resetToBuiltinVersion(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await CapacitorUpdater.reset();
}
