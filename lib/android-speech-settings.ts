import { Linking, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';

/**
 * Opens the Android voice-input screen where users can enable the recognition
 * engine and download the Arabic offline language pack. On other platforms, it
 * falls back to the app settings screen.
 */
export async function openSpeechRecognitionSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.VOICE_INPUT_SETTINGS);
      return;
    } catch {
      // Some OEMs do not expose this activity; fall back to app settings.
    }
  }
  await Linking.openSettings();
}
