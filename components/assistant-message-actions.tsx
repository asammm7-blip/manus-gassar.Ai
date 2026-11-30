import React, { useEffect, useRef, useState } from 'react';
import { Alert, Platform, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';
import { getTtsPlaybackState, getTtsSettings, pauseSpeaking, resumeSpeaking, speakResponseFor, subscribeTtsPlayback, stopSpeaking } from '@/lib/tts-service';

interface AssistantMessageActionsProps {
  messageId: string;
  content: string;
  feedback?: 'up' | 'down' | null;
  versions?: string[];
  activeVersion?: number;
  isDark: boolean;
  onFeedback: (feedback: 'up' | 'down' | null) => void;
  onRegenerate: () => void;
  onVersionChange: (version: number) => void;
  isLatest?: boolean;
  generationDisabled?: boolean;
  generationStatus?: 'pending' | 'complete' | 'failed' | 'cancelled';
}

export function AssistantMessageActions({
  messageId,
  content,
  feedback,
  versions = [content],
  activeVersion = versions.length - 1,
  isDark,
  onFeedback,
  onRegenerate,
  onVersionChange,
  isLatest = false,
  generationDisabled = false,
  generationStatus,
}: AssistantMessageActionsProps) {
  const muted = isDark ? '#A7B0C0' : '#687076';
  const active = '#4285F4';
  const surface = isDark ? '#20263A' : '#F1F5FA';
  const [isPaused, setIsPaused] = useState(false);
  const [autoReadEnabled, setAutoReadEnabled] = useState(false);
  const lastAutoReadRef = useRef('');
  const [playback, setPlayback] = useState(getTtsPlaybackState);
  const isSpeaking = playback.activeId === messageId && playback.status === 'speaking';

  useEffect(() => subscribeTtsPlayback(setPlayback), []);

  const handleSpeak = async () => {
    if (isSpeaking) {
      await stopSpeaking();
      return;
    }
    try {
      const settings = await getTtsSettings();
      setIsPaused(false);
      await speakResponseFor(messageId, content, settings);
    } catch (error) {
      Alert.alert('تعذر تشغيل القراءة', `تحقق من محرك تحويل النص إلى كلام في Android.\n${String(error)}`);
    } finally {
      setIsPaused(false);
    }
  };

  const handlePauseResume = async () => {
    if (!isSpeaking) return;
    if (isPaused) {
      await resumeSpeaking();
      setIsPaused(false);
    } else {
      await pauseSpeaking();
      setIsPaused(true);
    }
  };

  const handleMute = async () => {
    await stopSpeaking();
    setIsPaused(false);
  };

  useEffect(() => {
    const readKey = `${messageId}:${content}`;
    if (!isLatest || generationStatus !== 'complete' || !content.trim() || readKey === lastAutoReadRef.current) return;
    let cancelled = false;
    void getTtsSettings().then((settings) => {
      if (cancelled) return;
      setAutoReadEnabled(settings.autoRead);
      if (!settings.enabled || !settings.autoRead) return;
      lastAutoReadRef.current = readKey;
      setIsPaused(false);
      void speakResponseFor(messageId, content, settings).catch((error) => {
        if (!cancelled) Alert.alert('تعذر تشغيل القراءة التلقائية', `تحقق من محرك تحويل النص إلى كلام في Android.\n${String(error)}`);
      }).finally(() => {
        if (!cancelled) {
          setIsPaused(false);
        }
      });
    });
    return () => { cancelled = true; };
  }, [content, generationStatus, isLatest, messageId]);

  return (
    <View style={styles.container}>
      {isLatest && autoReadEnabled && isSpeaking && (
        <View style={styles.floatingSpeechControls}>
          {Platform.OS !== 'android' && (
            <TouchableOpacity accessibilityLabel={isPaused ? 'استئناف القراءة' : 'إيقاف القراءة مؤقتاً'} style={styles.floatingButton} onPress={() => void handlePauseResume()}>
              <MaterialIcons name={isPaused ? 'play-arrow' : 'pause'} size={16} color="#FFFFFF" />
            </TouchableOpacity>
          )}
          <TouchableOpacity accessibilityLabel="كتم القراءة الصوتية" style={[styles.floatingButton, styles.muteButton]} onPress={() => void handleMute()}>
            <MaterialIcons name="volume-off" size={16} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.floatingLabel}>{isPaused ? 'متوقف مؤقتاً' : 'يُقرأ الآن'}</Text>
        </View>
      )}
      <View style={styles.actionsRow}>
        <TouchableOpacity accessibilityLabel="إعجاب" style={[styles.action, feedback === 'up' && { backgroundColor: `${active}22` }]} onPress={() => onFeedback(feedback === 'up' ? null : 'up')}>
          <MaterialIcons name={feedback === 'up' ? 'thumb-up' : 'thumb-up-off-alt'} size={18} color={feedback === 'up' ? active : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="لم يعجبني" style={[styles.action, feedback === 'down' && { backgroundColor: '#EA433522' }]} onPress={() => onFeedback(feedback === 'down' ? null : 'down')}>
          <MaterialIcons name={feedback === 'down' ? 'thumb-down' : 'thumb-down-off-alt'} size={18} color={feedback === 'down' ? '#EA4335' : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="نسخ الرد" style={styles.action} onPress={() => void Clipboard.setStringAsync(content).catch(() => Alert.alert('خطأ', 'تعذر نسخ النص'))}>
          <MaterialIcons name="content-copy" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel={isSpeaking ? 'إيقاف قراءة الرد' : 'قراءة الرد بصوت عال'} style={styles.action} onPress={() => void (isSpeaking ? handleMute() : handleSpeak())}>
          <MaterialIcons name={isSpeaking ? 'stop' : 'volume-up'} size={18} color={isSpeaking ? active : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="مشاركة الرد" style={styles.action} onPress={() => void Share.share({ message: content }).catch(() => Alert.alert('خطأ', 'المشاركة غير متاحة أو لم تكتمل'))}>
          <MaterialIcons name="share" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity disabled={generationDisabled} accessibilityState={{ disabled: generationDisabled }} accessibilityLabel="إعادة توليد الرد" style={styles.action} onPress={onRegenerate}>
          <MaterialIcons name="refresh" size={18} color={muted} />
        </TouchableOpacity>
      </View>
      {versions.length > 0 && (
        <View style={styles.versionRow}>
          <TouchableOpacity disabled={generationDisabled || activeVersion <= 0} onPress={() => onVersionChange(activeVersion - 1)} style={[styles.versionButton, { backgroundColor: surface, opacity: activeVersion <= 0 ? 0.35 : 1 }]}>
            <MaterialIcons name="chevron-right" size={18} color={muted} />
          </TouchableOpacity>
          <Text style={[styles.versionText, { color: muted }]}>{`الإجابة ${activeVersion + 1} / ${versions.length}`}</Text>
          <TouchableOpacity disabled={generationDisabled || activeVersion >= versions.length - 1} onPress={() => onVersionChange(activeVersion + 1)} style={[styles.versionButton, { backgroundColor: surface, opacity: activeVersion >= versions.length - 1 ? 0.35 : 1 }]}>
            <MaterialIcons name="chevron-left" size={18} color={muted} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 8, gap: 8, position: 'relative' },
  floatingSpeechControls: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, paddingVertical: 5, borderRadius: 16, backgroundColor: '#233B70', shadowColor: '#15233B', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 5 },
  floatingButton: { width: 27, height: 27, borderRadius: 13.5, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4285F4' },
  muteButton: { backgroundColor: '#7C4DFF' },
  floatingLabel: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', marginHorizontal: 3 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  action: { width: 34, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  versionButton: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  versionText: { fontSize: 11, minWidth: 34, textAlign: 'center' },
});
