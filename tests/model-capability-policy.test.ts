import { describe, expect, it } from 'vitest';
import { shouldOfferProjectorLink } from '../lib/model-capability-policy';

describe('projector configuration visibility', () => {
  it('offers projector linking for local models even when vision is not inferred from the filename', () => {
    expect(shouldOfferProjectorLink('local')).toBe(true);
    expect(shouldOfferProjectorLink(undefined)).toBe(true);
  });

  it('does not offer local projector files for cloud catalog entries or mock models', () => {
    expect(shouldOfferProjectorLink('cloud')).toBe(false);
    expect(shouldOfferProjectorLink('mock')).toBe(false);
  });
});
