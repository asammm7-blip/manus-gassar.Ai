import React, { useState } from 'react';
import { Alert, Share, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';
import { getTtsSettings, speakResponse, stopSpeaking } from '@/lib/tts-service';

interface UserMessageActionsProps {
  content: string;
  isDark: boolean;
  onEdit: () => void;
}

export function UserMessageActions({ content, isDark, onEdit }: UserMessageActionsProps) {
  const muted = isDark ? '#A7B0C0' : '#687076';
  const surface = isDark ? '#20263A' : '#F1F5FA';
  const [isSpeaking, setIsSpeaking] = useState(false);
  const handleSpeak = async () => {
    if (isSpeaking) {
      await stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    setIsSpeaking(true);
    try {
      await speakResponse(content, await getTtsSettings());
    } catch (error) {
      Alert.alert('تعذر تشغيل القراءة', `تحقق من محرك تحويل النص إلى كلام في Android.\n${String(error)}`);
    } finally {
      setIsSpeaking(false);
    }
  };
  return (
    <View style={styles.container}>
      <TouchableOpacity accessibilityLabel="تعديل السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={onEdit}>
        <MaterialIcons name="edit" size={16} color={muted} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="نسخ السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={() => void Clipboard.setStringAsync(content).catch(() => Alert.alert('خطأ', 'تعذر نسخ النص'))}>
        <MaterialIcons name="content-copy" size={16} color={muted} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="قراءة السؤال بصوت عال" style={[styles.action, { backgroundColor: surface }]} onPress={() => void handleSpeak()}>
        <MaterialIcons name={isSpeaking ? 'stop' : 'volume-up'} size={16} color={isSpeaking ? '#4285F4' : muted} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="مشاركة السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={() => void Share.share({ message: content }).catch(() => Alert.alert('خطأ', 'المشاركة غير متاحة أو لم تكتمل'))}>
        <MaterialIcons name="share" size={16} color={muted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, marginRight: 4 },
  action: { width: 30, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
