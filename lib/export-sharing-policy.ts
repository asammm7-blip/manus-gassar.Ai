/** Fail explicitly instead of returning an export URI as if sharing had completed. */
export function assertConversationSharingAvailable(available: boolean): void {
  if (!available) throw new Error('مشاركة الملفات غير متاحة على هذا الجهاز؛ تم إلغاء عملية المشاركة.');
}
