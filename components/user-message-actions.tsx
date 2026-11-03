import React from 'react';
import { Share, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';

interface UserMessageActionsProps {
  content: string;
  isDark: boolean;
  onEdit: () => void;
}

export function UserMessageActions({ content, isDark, onEdit }: UserMessageActionsProps) {
  const muted = isDark ? '#A7B0C0' : '#687076';
  const surface = isDark ? '#20263A' : '#F1F5FA';
  return (
    <View style={styles.container}>
      <TouchableOpacity accessibilityLabel="تعديل السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={onEdit}>
        <MaterialIcons name="edit" size={16} color={muted} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="نسخ السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={() => void Clipboard.setStringAsync(content)}>
        <MaterialIcons name="content-copy" size={16} color={muted} />
      </TouchableOpacity>
      <TouchableOpacity accessibilityLabel="مشاركة السؤال" style={[styles.action, { backgroundColor: surface }]} onPress={() => void Share.share({ message: content })}>
        <MaterialIcons name="share" size={16} color={muted} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2, marginRight: 4 },
  action: { width: 30, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
