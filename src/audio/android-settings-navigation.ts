export async function openAndroidSettingsWithFallback(
  actions: string[],
  startActivity: (action: string) => Promise<unknown>,
  openFallbackSettings: () => Promise<unknown>,
): Promise<void> {
  for (const action of actions) {
    try {
      await startActivity(action);
      return;
    } catch {
      // OEMs may omit individual settings activities; try the next safe setting.
    }
  }
  await openFallbackSettings();
}
