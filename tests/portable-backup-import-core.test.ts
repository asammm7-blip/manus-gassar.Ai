import { PORTABLE_BACKUP_FORMAT } from '@/src/chat/portable-backup';
import { describe, expect, it } from 'vitest';
describe('portable backup core module import', () => { it('loads', () => expect(PORTABLE_BACKUP_FORMAT).toBe('gassar-chat-portable-backup')); });
