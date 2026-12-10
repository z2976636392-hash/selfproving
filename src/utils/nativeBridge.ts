import { Capacitor } from '@capacitor/core';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export async function initNativeStatusBar(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#0F4C81' });
  } catch {
    // Ignore on platforms where status bar styling is unavailable
  }
}

export function compressImageToDataUrl(
  fileOrUrl: File | string,
  maxWidth = 1080,
  quality = 0.72,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const loadImage = (src: string) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('图片加载失败，请重试'));
      img.src = src;
    };

    if (typeof fileOrUrl === 'string') {
      loadImage(fileOrUrl);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        loadImage(reader.result);
      } else {
        reject(new Error('无法读取图片文件'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(fileOrUrl);
  });
}

export async function captureNativePhoto(
  mode: 'prompt' | 'camera' | 'photos' = 'prompt',
): Promise<string | null> {
  if (!isNativePlatform()) return null;
  const source =
    mode === 'camera'
      ? CameraSource.Camera
      : mode === 'photos'
        ? CameraSource.Photos
        : CameraSource.Prompt;
  try {
    const photo = await Camera.getPhoto({
      quality: 78,
      allowEditing: false,
      resultType: CameraResultType.DataUrl,
      source,
      promptLabelHeader: '添加题目图片',
      promptLabelPhoto: '从相册选择',
      promptLabelPicture: '拍照录题',
      promptLabelCancel: '取消',
    });
    if (!photo.dataUrl) return null;
    return await compressImageToDataUrl(photo.dataUrl);
  } catch {
    return null;
  }
}

export async function exportTextFile(
  filename: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8',
  shareTitle = 'selfproving 导出笔记',
): Promise<{ method: 'share' | 'download' }> {
  if (isNativePlatform()) {
    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    await Share.share({
      title: shareTitle,
      text: filename,
      url: writeResult.uri,
      dialogTitle: shareTitle,
    });
    return { method: 'share' };
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { method: 'download' };
}

export async function exportJsonBackupFile(
  filename: string,
  jsonContent: string,
): Promise<{ method: 'share' | 'download' }> {
  return exportTextFile(
    filename,
    jsonContent,
    'application/json;charset=utf-8',
    'selfproving 数据备份',
  );
}
