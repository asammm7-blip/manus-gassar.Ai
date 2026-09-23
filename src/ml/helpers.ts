export interface TextInferenceResult {
  outputName: string;
  outputType: string;
  outputShape: readonly number[];
  values: unknown;
}

/** Convert an Expo/FileSystem Base64 string to bytes without relying on Node Buffer. */
export function base64ToBytes(value: string): Uint8Array {
  const normalized = value.replace(/\s/g, '');
  if (!normalized) return new Uint8Array(0);

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const output = new Uint8Array(Math.floor((normalized.length * 3) / 4));
  let outputIndex = 0;
  let accumulator = 0;
  let bits = 0;

  for (const character of normalized) {
    if (character === '=') break;
    const digit = alphabet.indexOf(character);
    if (digit < 0) continue;
    accumulator = (accumulator << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output[outputIndex++] = (accumulator >> bits) & 0xff;
    }
  }

  return output.slice(0, outputIndex);
}

export function summarizeInference(result: TextInferenceResult): string {
  const raw = result.values;
  if (Array.isArray(raw) && raw.every((value) => typeof value === 'string')) {
    return raw.join(' ').trim();
  }

  if (ArrayBuffer.isView(raw)) {
    const values = Array.from(raw as unknown as ArrayLike<number | bigint>).slice(0, 8);
    const formatted = values.map((value) =>
      typeof value === 'bigint' ? value.toString() : Number(value).toFixed(4),
    );
    return `المخرج ${result.outputName} (${result.outputType}, [${result.outputShape.join('×')}])\n[${formatted.join(', ')}]`;
  }

  return String(raw ?? 'لا توجد بيانات مخرجات');
}
