/**
 * Removes a model from the durable registry before deleting its app-owned
 * files. A failed registry write restores the exact in-memory map order and
 * leaves the files untouched. Cleanup failures after commit are surfaced;
 * the registry remains authoritative and no deleted file is referenced.
 */
export async function removeModelRecordTransaction<T>(
  models: Map<string, T>,
  modelId: string,
  persist: () => Promise<void>,
  deleteOwnedFiles: (model: T) => Promise<void>,
): Promise<boolean> {
  const model = models.get(modelId);
  if (!model) return false;

  const previousEntries = Array.from(models.entries());
  models.delete(modelId);
  try {
    await persist();
  } catch (error) {
    models.clear();
    previousEntries.forEach(([id, value]) => models.set(id, value));
    throw error;
  }

  await deleteOwnedFiles(model);
  return true;
}
