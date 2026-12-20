/**
 * Orders the user-visible active-model unload lifecycle.
 *
 * The chat operation must be cancelled first, then llama.rn must release its
 * native context, and only after that may the app clear the selected-model
 * state and persisted preference. Keeping this sequence explicit prevents a
 * stale active model from accepting another request after native unload.
 */
export async function unloadActiveLocalModel(operations: {
  cancelGeneration: () => Promise<void>;
  deactivateModel: () => Promise<void>;
  clearActiveModel: () => Promise<void>;
}): Promise<void> {
  await operations.cancelGeneration();
  await operations.deactivateModel();
  await operations.clearActiveModel();
}

/**
 * Releases multimodal resources without skipping the base llama.rn context.
 * A projector can fail independently during teardown; the base context still
 * must be released to avoid retaining a large native allocation.
 */
export async function releaseLocalModelContext(context: {
  releaseMultimodal?: () => Promise<void>;
  release: () => Promise<void>;
}): Promise<void> {
  let multimodalError: unknown;
  try {
    await context.releaseMultimodal?.();
  } catch (error) {
    multimodalError = error;
  }

  await context.release();
  if (multimodalError) throw multimodalError;
}
