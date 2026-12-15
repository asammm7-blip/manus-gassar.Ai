export type LocalAudioFormat = 'wav' | 'mp3';

const MIME_FORMATS: Record<string, LocalAudioFormat> = {
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/x-mp3': 'mp3',
};

const EXTENSION_FORMATS: Record<string, LocalAudioFormat> = {
  wav: 'wav',
  mp3: 'mp3',
};

function decodeBase64Prefix(value: string, maxBytes: number): number[] {
  const source = value.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const output: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const character of source) {
    if (character === '=') break;
    const digit = alphabet.indexOf(character);
    if (digit < 0) continue;
    buffer = (buffer << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output.push((buffer >> bits) & 0xff);
      if (output.length >= maxBytes) break;
    }
  }
  return output;
}

function hasWavSignature(bytes: number[]): boolean {
  return bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
}

function hasMp3Signature(bytes: number[]): boolean {
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  return bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
    && ((bytes[1] >> 3) & 0x03) !== 0x01 && ((bytes[1] >> 1) & 0x03) !== 0;
}

/** Validate MIME, filename extension and the encoded file signature before passing audio to GGUF. */
export function resolveLocalAudioFormat(input: {
  name: string;
  mimeType: string;
  base64: string;
}): LocalAudioFormat {
  const mime = input.mimeType.split(';', 1)[0].trim().toLowerCase();
  const extension = input.name.split('.').pop()?.trim().toLowerCase() ?? '';
  const mimeFormat = MIME_FORMATS[mime];
  const extensionFormat = EXTENSION_FORMATS[extension];
  const bytes = decodeBase64Prefix(input.base64, 12);
  const signatureFormat = hasWavSignature(bytes) ? 'wav' : hasMp3Signature(bytes) ? 'mp3' : undefined;

  if (!mimeFormat || !extensionFormat || mimeFormat !== extensionFormat || signatureFormat !== mimeFormat) {
    throw new Error(
      `تعذر إرسال الملف الصوتي «${input.name || 'مرفق صوتي'}» إلى النموذج المحلي: يجب أن تتطابق صيغة الملف الفعلية وMIME والامتداد. الصيغ المقبولة حالياً WAV وMP3 فقط.`,
    );
  }
  return mimeFormat;
}
