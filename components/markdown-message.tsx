import React from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';

type Props = {
  content: string;
  isDark: boolean;
  color: string;
  fontSize: number;
  lineHeight: number;
  fontFamily?: string;
};

export function MarkdownMessage({ content, isDark, color, fontSize, lineHeight, fontFamily }: Props) {
  const parts: { kind: 'text' | 'code'; value: string; language?: string }[] = [];
  const pattern = /```([^\n`]*)\n([\s\S]*?)```/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) {
    if (match.index > cursor) parts.push({ kind: 'text', value: content.slice(cursor, match.index) });
    parts.push({ kind: 'code', language: match[1].trim() || undefined, value: match[2].replace(/\n$/, '') });
    cursor = match.index + match[0].length;
  }
  if (cursor < content.length || parts.length === 0) parts.push({ kind: 'text', value: content.slice(cursor) });

  return (
    <View style={styles.container}>
      {parts.map((part, index) => part.kind === 'code' ? (
        <View key={`code-${index}`} style={[styles.codeBlock, { backgroundColor: isDark ? '#111827' : '#F4F6FA', borderColor: isDark ? '#374151' : '#D9E1EE' }]}>
          <View style={styles.codeHeader}>
            <Text style={[styles.codeLanguage, { color: isDark ? '#AFC0E8' : '#53627A' }]}>{part.language || 'code'}</Text>
            <TouchableOpacity
              style={styles.copyButton}
              accessibilityLabel="نسخ كتلة الكود"
              onPress={() => void Clipboard.setStringAsync(part.value).then(() => Alert.alert('تم النسخ', 'تم نسخ كتلة الكود')).catch(() => Alert.alert('خطأ', 'تعذر نسخ كتلة الكود'))}
            >
              <MaterialIcons name="content-copy" size={15} color="#4285F4" />
              <Text style={styles.copyText}>نسخ</Text>
            </TouchableOpacity>
          </View>
          <Text selectable style={[styles.codeText, { color: isDark ? '#DCE6FF' : '#24324A' }]}>{part.value}</Text>
        </View>
      ) : part.value ? (
        <Text key={`text-${index}`} selectable style={{ color, fontSize, lineHeight, fontFamily, writingDirection: 'rtl', textAlign: 'right' }}>{part.value}</Text>
      ) : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, width: '100%' },
  codeBlock: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', width: '100%' },
  codeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: '#7C4DFF33' },
  codeLanguage: { fontSize: 10, fontWeight: '800', fontFamily: 'monospace' },
  copyButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, backgroundColor: '#4285F411' },
  copyText: { color: '#4285F4', fontSize: 10, fontWeight: '800' },
  codeText: { paddingHorizontal: 11, paddingVertical: 10, fontFamily: 'monospace', fontSize: 12, lineHeight: 18, writingDirection: 'ltr', textAlign: 'left' },
});
