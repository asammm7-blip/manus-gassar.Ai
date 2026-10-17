import React from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { MaterialIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface AssistantMessageActionsProps {
  content: string;
  feedback?: 'up' | 'down' | null;
  versions?: string[];
  activeVersion?: number;
  isDark: boolean;
  onFeedback: (feedback: 'up' | 'down' | null) => void;
  onRegenerate: () => void;
  onVersionChange: (version: number) => void;
}

export function AssistantMessageActions({
  content,
  feedback,
  versions = [content],
  activeVersion = versions.length - 1,
  isDark,
  onFeedback,
  onRegenerate,
  onVersionChange,
}: AssistantMessageActionsProps) {
  const muted = isDark ? '#A7B0C0' : '#687076';
  const active = '#4285F4';
  const surface = isDark ? '#20263A' : '#F1F5FA';

  const speakResponse = async () => {
    const [savedRate, savedVoice, savedVolume] = await Promise.all([
      AsyncStorage.getItem('gassar_tts_rate'),
      AsyncStorage.getItem('gassar_tts_voice'),
      AsyncStorage.getItem('gassar_tts_volume'),
    ]);
    const rate = Number(savedRate);
    const volume = Number(savedVolume);
    const options: Speech.SpeechOptions = {
      language: 'ar-SA',
      rate: Number.isFinite(rate) && rate > 0 ? rate : 0.95,
      volume: Number.isFinite(volume) && volume >= 0 && volume <= 1 ? volume : 1,
    };
    if (savedVoice && savedVoice !== 'default') options.voice = savedVoice;
    await Speech.stop();
    Speech.speak(content, options);
  };

  return (
    <View style={styles.container}>
      <View style={styles.actionsRow}>
        <TouchableOpacity accessibilityLabel="إعجاب" style={[styles.action, feedback === 'up' && { backgroundColor: `${active}22` }]} onPress={() => onFeedback(feedback === 'up' ? null : 'up')}>
          <MaterialIcons name={feedback === 'up' ? 'thumb-up' : 'thumb-up-off-alt'} size={18} color={feedback === 'up' ? active : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="لم يعجبني" style={[styles.action, feedback === 'down' && { backgroundColor: '#EA433522' }]} onPress={() => onFeedback(feedback === 'down' ? null : 'down')}>
          <MaterialIcons name={feedback === 'down' ? 'thumb-down' : 'thumb-down-off-alt'} size={18} color={feedback === 'down' ? '#EA4335' : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="نسخ الرد" style={styles.action} onPress={() => void Clipboard.setStringAsync(content)}>
          <MaterialIcons name="content-copy" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="قراءة الرد بصوت عال" style={styles.action} onPress={() => void speakResponse()}>
          <MaterialIcons name="volume-up" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="مشاركة الرد" style={styles.action} onPress={() => void Share.share({ message: content })}>
          <MaterialIcons name="share" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="إعادة توليد الرد" style={styles.action} onPress={onRegenerate}>
          <MaterialIcons name="refresh" size={18} color={muted} />
        </TouchableOpacity>
      </View>
      {versions.length > 1 && (
        <View style={styles.versionRow}>
          <TouchableOpacity disabled={activeVersion <= 0} onPress={() => onVersionChange(activeVersion - 1)} style={[styles.versionButton, { backgroundColor: surface, opacity: activeVersion <= 0 ? 0.35 : 1 }]}>
            <MaterialIcons name="chevron-right" size={18} color={muted} />
          </TouchableOpacity>
          <Text style={[styles.versionText, { color: muted }]}>{activeVersion + 1} / {versions.length}</Text>
          <TouchableOpacity disabled={activeVersion >= versions.length - 1} onPress={() => onVersionChange(activeVersion + 1)} style={[styles.versionButton, { backgroundColor: surface, opacity: activeVersion >= versions.length - 1 ? 0.35 : 1 }]}>
            <MaterialIcons name="chevron-left" size={18} color={muted} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 8, gap: 8 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: { width: 34, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  versionButton: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  versionText: { fontSize: 11, minWidth: 34, textAlign: 'center' },
});
