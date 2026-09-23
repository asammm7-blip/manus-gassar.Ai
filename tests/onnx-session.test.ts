import { describe, expect, it } from 'vitest';
import { base64ToBytes, summarizeInference } from '../src/ml/helpers';

describe('OnnxSession helpers', () => {
  it('يحّول Base64 إلى bytes صحيحة دون Node Buffer', () => {
    expect(Array.from(base64ToBytes('SGVsbG8='))).toEqual([72, 101, 108, 108, 111]);
    expect(Array.from(base64ToBytes('')).length).toBe(0);
  });

  it('يتجاهل المسافات في Base64 القادمة من FileSystem', () => {
    expect(Array.from(base64ToBytes('U29tZSB0ZXh0\n'))).toEqual(
      Array.from(new TextEncoder().encode('Some text')),
    );
  });

  it('يلخص مخرجات Tensor الرقمية بشكل قابل للعرض', () => {
    const summary = summarizeInference({
      outputName: 'output',
      outputType: 'float32',
      outputShape: [1, 3],
      values: new Float32Array([0.25, -1, 2]),
    });
    expect(summary).toContain('output');
    expect(summary).toContain('0.2500');
    expect(summary).toContain('[1×3]');
  });

  it('يعرض مخرجات Tensor النصية كما هي', () => {
    expect(
      summarizeInference({
        outputName: 'text',
        outputType: 'string',
        outputShape: [2],
        values: ['مرحبا', 'Gassar.AI'],
      }),
    ).toBe('مرحبا Gassar.AI');
  });
});
