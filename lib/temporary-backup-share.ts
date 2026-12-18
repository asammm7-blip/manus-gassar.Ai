import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

let temporaryFileSequence = 0;

const ORPHAN_BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TEMPORARY_BACKUP_FILENAME = /^gassar-backup-\d+(?:-\d+)?\.json$/;

export class BackupTemporaryFileCleanupError extends Error {
  constructor(
    public readonly shareUiResolved: boolean,
    public readonly cleanupPhase: 'share' | 'orphan-recovery' = 'share',
  ) {
    super(
      cleanupPhase === 'orphan-recovery'
        ? 'تعذر حذف ملف تصدير مؤقت قديم؛ أُوقف التصدير ولم يُنشأ ملف جديد.'
        : shareUiResolved
          ? 'انتهت واجهة المشاركة، لكن تعذر حذف ملف النسخة المؤقتة من مساحة التطبيق.'
          : 'تعذر إكمال المشاركة أو حذف ملف النسخة المؤقتة من مساحة التطبيق.',
    );
    this.name = 'BackupTemporaryFileCleanupError';
  }
}

async function cleanupOrphanedTemporaryBackups(): Promise<void> {
  const cutoff = Date.now() - ORPHAN_BACKUP_MAX_AGE_MS;
  const roots = [...new Set([FileSystem.cacheDirectory, FileSystem.documentDirectory]
    .filter((root): root is string => Boolean(root)))];

  for (const root of roots) {
    const separator = root.endsWith('/') ? '' : '/';
    let entries: string[];
    try {
      const rootInfo = await FileSystem.getInfoAsync(root);
      if (!rootInfo.exists || !rootInfo.isDirectory) continue;
      entries = await FileSystem.readDirectoryAsync(root);
    } catch {
      throw new BackupTemporaryFileCleanupError(false, 'orphan-recovery');
    }

    for (const name of entries) {
      if (!TEMPORARY_BACKUP_FILENAME.test(name) || name.includes('/') || name.includes('\\')) continue;
      const uri = `${root}${separator}${name}`;
      let info: Awaited<ReturnType<typeof FileSystem.getInfoAsync>>;
      try {
        info = await FileSystem.getInfoAsync(uri);
      } catch {
        throw new BackupTemporaryFileCleanupError(false, 'orphan-recovery');
      }
      if (!info.exists || info.isDirectory || !Number.isFinite(info.modificationTime) || info.modificationTime <= 0) {
        continue;
      }
      if (info.modificationTime * 1000 >= cutoff) continue;

      try {
        await FileSystem.deleteAsync(uri, { idempotent: true });
      } catch {
        throw new BackupTemporaryFileCleanupError(false, 'orphan-recovery');
      }
    }
  }
}

export async function shareTemporaryBackupText(text: string, encrypted: boolean): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('ميزة مشاركة الملفات غير متاحة على هذا الجهاز حالياً.');
  }

  const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!root) throw new Error('التخزين غير متاح');

  await cleanupOrphanedTemporaryBackups();

  const separator = root.endsWith('/') ? '' : '/';
  const filename = `gassar-backup-${Date.now()}-${++temporaryFileSequence}.json`;
  const uri = `${root}${separator}${filename}`;
  let shareUiResolved = false;
  let operationFailed = false;
  let operationError: unknown;

  try {
    await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || info.size <= 0) {
      throw new Error('لم يتم إنشاء ملف النسخة الاحتياطية بصورة سليمة.');
    }
    await Sharing.shareAsync(uri, {
      mimeType: 'application/json',
      dialogTitle: encrypted ? 'مشاركة النسخة المشفرة' : 'مشاركة النسخة الاحتياطية',
    });
    shareUiResolved = true;
  } catch (error) {
    operationFailed = true;
    operationError = error;
  }

  try {
    // Expo Sharing settles when its native share UI completes, so the URI remains
    // readable by the receiving activity until that handoff has finished.
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    throw new BackupTemporaryFileCleanupError(shareUiResolved);
  }

  if (operationFailed) throw operationError;
}
