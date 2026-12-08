import React from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import type { ModelLoadingState } from '@/lib/local-model-manager';

interface ModelLoadingModalProps {
  state: ModelLoadingState;
  visible?: boolean;
  progress?: number;
  message?: string;
  modelName?: string;
}

export function ModelLoadingModal({ state, visible, progress, message, modelName }: ModelLoadingModalProps) {
  const isVisible = visible ?? ['selecting', 'loading', 'initializing'].includes(state.status);
  if (!isVisible) return null;
  const value = Math.max(0, Math.min(100, Math.round(progress ?? state.progress)));
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => undefined}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.icon}><MaterialIcons name="memory" size={29} color="#4285F4" /></View>
          <Text style={styles.title}>تهيئة النموذج</Text>
          <Text style={styles.modelName} numberOfLines={1}>{modelName || state.selectedModel?.name || 'النموذج النشط'}</Text>
          <Text style={styles.message}>{message || state.message || 'جاري تحميل الأوزان وتهيئة الذاكرة…'}</Text>
          <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(5, value)}%` }]} /></View>
          <Text style={styles.percent}>{value}%</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,12,25,0.58)', padding: 24 },
  card: { width: '100%', maxWidth: 390, borderRadius: 24, padding: 24, alignItems: 'center', backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20, elevation: 12 },
  icon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#E8F0FE', alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { color: '#17233B', fontSize: 19, fontWeight: '800' },
  modelName: { color: '#4285F4', fontSize: 13, fontWeight: '700', marginTop: 6, maxWidth: '100%' },
  message: { color: '#687076', fontSize: 13, textAlign: 'center', marginTop: 8, marginBottom: 18 },
  track: { width: '100%', height: 9, borderRadius: 5, overflow: 'hidden', backgroundColor: '#E6ECF5' },
  fill: { height: '100%', borderRadius: 5, backgroundColor: '#4285F4' },
  percent: { color: '#4285F4', fontSize: 13, fontWeight: '800', marginTop: 10 },
});
