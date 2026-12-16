import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
describe('fflate module import', () => { it('loads', () => expect(unzipSync(zipSync({ x: new Uint8Array([1]) })).x).toEqual(new Uint8Array([1]))); });
