import React, { useEffect, useRef, useState } from 'react';
import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';
import { getTtsSettings, speakResponse, stopSpeaking } from '@/lib/tts-service';

interface AssistantMessageActionsProps {
  content: string;
  feedback?: 'up' | 'down' | null;
  versions?: string[];
  activeVersion?: number;
  isDark: boolean;
  onFeedback: (feedback: 'up' | 'down' | null) => void;
  onRegenerate: () => void;
  onVersionChange: (version: number) => void;
  isLatest?: boolean;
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
  isLatest = false,
}: AssistantMessageActionsProps) {
  const muted = isDark ? '#A7B0C0' : '#687076';
  const active = '#4285F4';
  const surface = isDark ? '#20263A' : '#F1F5FA';
  const [isSpeaking, setIsSpeaking] = useState(false);
  const lastAutoReadRef = useRef('');

  const handleSpeak = async () => {
    if (isSpeaking) {
      await stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    const settings = await getTtsSettings();
    if (!settings.enabled) return;
    setIsSpeaking(true);
    try {
      await speakResponse(content, settings);
    } finally {
      setIsSpeaking(false);
    }
  };

  useEffect(() => {
    if (!isLatest || !content.trim() || content === lastAutoReadRef.current) return;
    let cancelled = false;
    void getTtsSettings().then((settings) => {
      if (cancelled || !settings.enabled || !settings.autoRead) return;
      lastAutoReadRef.current = content;
      setIsSpeaking(true);
      void speakResponse(content, settings).finally(() => {
        if (!cancelled) setIsSpeaking(false);
      });
    });
    return () => { cancelled = true; };
  }, [content, isLatest]);

  useEffect(() => () => { void stopSpeaking(); }, []);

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
        <TouchableOpacity accessibilityLabel={isSpeaking ? 'إيقاف قراءة الرد' : 'قراءة الرد بصوت عال'} style={styles.action} onPress={() => void handleSpeak()}>
          <MaterialIcons name={isSpeaking ? 'stop' : 'volume-up'} size={18} color={isSpeaking ? active : muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="مشاركة الرد" style={styles.action} onPress={() => void Share.share({ message: content })}>
          <MaterialIcons name="share" size={18} color={muted} />
        </TouchableOpacity>
        <TouchableOpacity accessibilityLabel="إعادة توليد الرد" style={styles.action} onPress={onRegenerate}>
          <MaterialIcons name="refresh" size={18} color={muted} />
        </TouchableOpacity>
      </View>
      {versions.length > 0 && (
        <View style={styles.versionRow}>
          <TouchableOpacity disabled={activeVersion <= 0} onPress={() => onVersionChange(activeVersion - 1)} style={[styles.versionButton, { backgroundColor: surface, opacity: activeVersion <= 0 ? 0.35 : 1 }]}>
            <MaterialIcons name="chevron-right" size={18} color={muted} />
          </TouchableOpacity>
          <Text style={[styles.versionText, { color: muted }]}>{`الإجابة ${activeVersion + 1} / ${versions.length}`}</Text>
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
