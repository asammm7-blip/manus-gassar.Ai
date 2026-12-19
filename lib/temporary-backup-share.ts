import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

let temporaryFileSequence = 0;

const ORPHAN_BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TEMPORARY_BACKUP_FILENAME = /^(?:gassar-backup-\d+(?:-\d+)?\.json|gassar-portable-backup-\d+(?:-\d+)?\.zip)$/;

type CleanupPhase = 'share' | 'orphan-recovery';
type TemporaryBackupFormat = 'json' | 'portable-zip';

export class BackupTemporaryFileCleanupError extends Error {
  constructor(
    public readonly shareUiResolved: boolean,
    public readonly cleanupPhase: CleanupPhase = 'share',
    public readonly originalError?: unknown,
  ) {
    super(
      cleanupPhase === 'orphan-recovery'
        ? 'تعذر حذف ملف تصدير مؤقت قديم؛ أُوقف التصدير ولم يُنشأ ملف جديد.'
        : originalError !== undefined
          ? 'تعذر إكمال إنشاء النسخة أو مشاركتها، وتعذر حذف الملف المؤقت من مساحة التطبيق.'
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
      // Expo returns exists=false when the listed file disappears before this check.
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

async function shareTemporaryBackupFile(
  contents: string,
  format: TemporaryBackupFormat,
  encrypted = false,
): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('ميزة مشاركة الملفات غير متاحة على هذا الجهاز حالياً.');
  }

  const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!root) throw new Error('التخزين غير متاح');

  await cleanupOrphanedTemporaryBackups();

  const separator = root.endsWith('/') ? '' : '/';
  const isPortableArchive = format === 'portable-zip';
  const prefix = isPortableArchive ? 'gassar-portable-backup' : 'gassar-backup';
  const extension = isPortableArchive ? 'zip' : 'json';
  const filename = `${prefix}-${Date.now()}-${++temporaryFileSequence}.${extension}`;
  const uri = `${root}${separator}${filename}`;
  const encoding = isPortableArchive ? FileSystem.EncodingType.Base64 : FileSystem.EncodingType.UTF8;
  const mimeType = isPortableArchive ? 'application/zip' : 'application/json';
  const dialogTitle = isPortableArchive
    ? 'مشاركة النسخة المحمولة مع المرفقات'
    : encrypted ? 'مشاركة النسخة المشفرة' : 'مشاركة النسخة الاحتياطية';
  let shareUiResolved = false;
  let operationFailed = false;
  let operationError: unknown;

  try {
    await FileSystem.writeAsStringAsync(uri, contents, { encoding });
    const info = await FileSystem.getInfoAsync(uri);
    if (!info.exists || !info.size) {
      throw new Error('لم يتم إنشاء ملف النسخة الاحتياطية بصورة سليمة.');
    }
    await Sharing.shareAsync(uri, { mimeType, dialogTitle });
    shareUiResolved = true;
  } catch (error) {
    operationFailed = true;
    operationError = error;
  }

  try {
    // Keep the URI readable until the native share UI settles, then remove only our temp file.
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    throw new BackupTemporaryFileCleanupError(
      shareUiResolved,
      'share',
      operationFailed ? operationError : undefined,
    );
  }

  if (operationFailed) throw operationError;
}

export async function shareTemporaryBackupText(text: string, encrypted: boolean): Promise<void> {
  return shareTemporaryBackupFile(text, 'json', encrypted);
}

export async function shareTemporaryBackupArchive(archiveBase64: string): Promise<void> {
  return shareTemporaryBackupFile(archiveBase64, 'portable-zip');
}
