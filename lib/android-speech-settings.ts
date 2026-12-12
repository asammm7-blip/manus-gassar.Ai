import { Linking, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { openAndroidSettingsWithFallback } from '@/src/audio/android-settings-navigation';

/**
 * Opens the Android voice-input screen where users can enable the recognition
 * engine and download the Arabic offline language pack. On other platforms, it
 * falls back to the app settings screen.
 */
export async function openSpeechRecognitionSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    await openAndroidSettingsWithFallback(
      ['android.settings.VOICE_INPUT_SETTINGS', 'android.settings.INPUT_METHOD_SETTINGS'],
      action => IntentLauncher.startActivityAsync(action),
      () => Linking.openSettings(),
    );
    return;
  }
  await Linking.openSettings();
}
