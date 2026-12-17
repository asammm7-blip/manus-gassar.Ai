import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

let temporaryFileSequence = 0;

export class BackupTemporaryFileCleanupError extends Error {
  constructor(public readonly shareUiResolved: boolean) {
    super(
      shareUiResolved
        ? 'انتهت واجهة المشاركة، لكن تعذر حذف ملف النسخة المؤقتة من مساحة التطبيق.'
        : 'تعذر إكمال المشاركة أو حذف ملف النسخة المؤقتة من مساحة التطبيق.',
    );
    this.name = 'BackupTemporaryFileCleanupError';
  }
}

export async function shareTemporaryBackupText(text: string, encrypted: boolean): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('ميزة مشاركة الملفات غير متاحة على هذا الجهاز حالياً.');
  }

  const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
  if (!root) throw new Error('التخزين غير متاح');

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
