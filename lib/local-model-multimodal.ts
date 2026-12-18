export interface LocalMultimodalSupport {
  vision: boolean;
  audio: boolean;
}

export function supportsMultimodalInput(support: LocalMultimodalSupport | undefined): boolean {
  return support?.vision === true || support?.audio === true;
}
