/**
 * A local GGUF filename is not reliable evidence of vision capability.
 * Keep projector configuration available for every installed local model;
 * the native runtime performs the authoritative compatibility check.
 */
export function shouldOfferProjectorLink(source: 'local' | 'cloud' | 'mock' | undefined): boolean {
  return source !== 'cloud' && source !== 'mock';
}
