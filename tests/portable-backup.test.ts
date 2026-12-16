import { describe, expect, it } from 'vitest';
import { emptyEnvelope } from '@/src/chat/chat-repository';
import {
  createPortableBackupArchive,
  parsePortableBackupArchive,
  resolvePortableAttachmentUris,
} from '@/src/chat/portable-backup';

const data = {
  ...emptyEnvelope(),
  conversations: [{
    id: 'c1', title: 'محادثة', messages: [{
      id: 'm1', role: 'user' as const, content: 'راجع هذا الملف', timestamp: 1,
      attachments: [{ type: 'file' as const, name: 'report.pdf', data: { uri: 'file:///private/report.pdf', mimeType: 'application/pdf', size: 4 } }],
    }],
    branches: [{
      id: 'b1', label: 'فرع', createdAt: 2, messages: [{
        id: 'm2', role: 'user' as const, content: 'الصورة', timestamp: 2,
        attachments: [{ type: 'image' as const, name: 'photo.png', data: { uri: 'file:///private/photo.png', mimeType: 'image/png', size: 3 } }],
      }],
    }],
    model: null, createdAt: 1, updatedAt: 2,
  }],
};

describe('portable attachment backup archive', () => {
  it('packages attachment bytes and resolves references in conversations and branches', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const restored = parsePortableBackupArchive(archive);
    expect(restored.files).toHaveLength(2);
    expect(restored.data.conversations[0].messages[0].attachments?.[0].data.uri).toBe('gassar-attachment://file-000001');
    expect(restored.data.conversations[0].branches?.[0].messages[0].attachments?.[0].data.uri).toBe('gassar-attachment://file-000002');
    const resolved = resolvePortableAttachmentUris(restored.data, new Map([
      ['file-000001', 'file:///app/gassar-attachments/report.pdf'],
      ['file-000002', 'file:///app/gassar-attachments/photo.png'],
    ]));
    expect(resolved.conversations[0].messages[0].attachments?.[0].data.uri).toBe('file:///app/gassar-attachments/report.pdf');
    expect(resolved.conversations[0].branches?.[0].messages[0].attachments?.[0].data.uri).toBe('file:///app/gassar-attachments/photo.png');
  });

  it('rejects missing source files rather than creating a partial backup', () => {
    expect(() => createPortableBackupArchive(data, [])).toThrow('غير متوفر');
  });

  it('rejects archives with corrupted attachment bytes', () => {
    const archive = createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    const restored = parsePortableBackupArchive(archive);
    expect(restored.files[0].bytes).toEqual(new Uint8Array([1, 2, 3, 4]));
    const corrupt = new Uint8Array(archive);
    corrupt[corrupt.length - 1] ^= 0xff;
    expect(() => parsePortableBackupArchive(corrupt)).toThrow();
  });

  it('does not modify the original attachment references', () => {
    const before = data.conversations[0].messages[0].attachments?.[0].data.uri;
    createPortableBackupArchive(data, [
      { uri: 'file:///private/report.pdf', name: 'report.pdf', mimeType: 'application/pdf', bytes: new Uint8Array([1, 2, 3, 4]) },
      { uri: 'file:///private/photo.png', name: 'photo.png', mimeType: 'image/png', bytes: new Uint8Array([5, 6, 7]) },
    ]);
    expect(data.conversations[0].messages[0].attachments?.[0].data.uri).toBe(before);
  });
});
