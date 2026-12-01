import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import type { ConnectionMode } from '@/src/chat/connection-mode';

interface ConnectionModeDropdownProps {
  visible: boolean;
  value: ConnectionMode;
  width?: number;
  onClose: () => void;
  onSelect: (mode: ConnectionMode) => Promise<void>;
}

const OPTIONS: { value: ConnectionMode; label: string; description: string; icon: 'auto-awesome' | 'cloud' | 'cloud-off' }[] = [
  { value: 'auto', label: 'تلقائي', description: 'يختار أوفلاين للنموذج المحلي وأونلاين للسحابي', icon: 'auto-awesome' },
  { value: 'online', label: 'أونلاين', description: 'استخدام الاتصال والخدمات السحابية', icon: 'cloud' },
  { value: 'offline', label: 'أوفلاين', description: 'استخدام نموذج GGUF المحلي فقط', icon: 'cloud-off' },
];

export function ConnectionModeDropdown({ visible, value, width = 300, onClose, onSelect }: ConnectionModeDropdownProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isDark = colors.background === '#0D0D1A';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} activeOpacity={1} />
        <View style={[styles.sheet, { width, marginBottom: insets.bottom + 8, backgroundColor: isDark ? '#111C31' : '#FFFFFF', borderColor: isDark ? '#2A3B5D' : '#E2E8F0' }]}> 
          <View style={styles.handle} />
          {OPTIONS.map((option) => {
            const selected = option.value === value;
            return (
              <TouchableOpacity
                key={option.value}
                style={[styles.option, { backgroundColor: selected ? (isDark ? '#1C355B' : '#EEF4FF') : 'transparent' }]}
                onPress={() => void onSelect(option.value)}
                activeOpacity={0.75}
              >
                <View style={[styles.icon, { backgroundColor: selected ? '#4285F4' : (isDark ? '#243553' : '#F1F5F9') }]}>
                  <MaterialIcons name={option.icon} size={18} color={selected ? '#FFFFFF' : '#4285F4'} />
                </View>
                <View style={styles.copy}>
                  <Text style={[styles.label, { color: isDark ? '#F4F7FF' : '#17233B' }]}>{option.label}</Text>
                  <Text style={[styles.description, { color: isDark ? '#A7B5CC' : '#687076' }]} numberOfLines={2}>{option.description}</Text>
                </View>
                {selected && <MaterialIcons name="check-circle" size={21} color="#4285F4" />}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(9,18,35,0.3)' },
  sheet: { maxWidth: '92%', borderWidth: 1, borderRadius: 26, padding: 8, shadowColor: '#15233B', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.18, shadowRadius: 18, elevation: 12 },
  handle: { alignSelf: 'center', width: 34, height: 4, borderRadius: 2, backgroundColor: '#AEBACC', marginBottom: 4 },
  option: { width: '100%', minHeight: 68, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  label: { fontSize: 14, fontWeight: '800', lineHeight: 20, includeFontPadding: false },
  description: { width: '100%', fontSize: 11, lineHeight: 16, marginTop: 3, textAlign: 'right', flexShrink: 1 },
});
