import { decodeBase64String } from '@/lib/portable-backup-files';
import { describe, expect, it } from 'vitest';
describe('portable backup file module import', () => { it('loads', () => expect(decodeBase64String('AQI=')).toEqual(new Uint8Array([1, 2]))); });
