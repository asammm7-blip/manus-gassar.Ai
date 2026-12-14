import React from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialIcons } from '@expo/vector-icons';
import { parseMarkdownParts, type TableAlignment } from '@/src/chat/markdown-parser';

type Props = {
  content: string;
  isDark: boolean;
  color: string;
  fontSize: number;
  lineHeight: number;
  fontFamily?: string;
};

function tableCellStyle(alignment: TableAlignment) {
  return { textAlign: alignment, writingDirection: alignment === 'right' ? 'rtl' as const : 'ltr' as const };
}

export function MarkdownMessage({ content, isDark, color, fontSize, lineHeight, fontFamily }: Props) {
  const parts = parseMarkdownParts(content);
  return (
    <View style={styles.container}>
      {parts.map((part, index) => part.kind === 'code' ? (
        <View
          key={`code-${index}`}
          style={[styles.codeBlock, { backgroundColor: isDark ? '#111827' : '#F4F6FA', borderColor: isDark ? '#374151' : '#D9E1EE' }]}
          accessibilityLabel={`كتلة شيفرة بلغة ${part.language || 'code'}`}
        >
          <View style={[styles.codeHeader, { borderBottomColor: isDark ? '#374151' : '#D9E1EE' }]}>
            <Text style={[styles.codeLanguage, { color: isDark ? '#AFC0E8' : '#53627A' }]}>{part.language || 'code'}</Text>
            <TouchableOpacity
              style={styles.copyButton}
              accessibilityRole="button"
              accessibilityLabel="نسخ كتلة الشيفرة"
              accessibilityHint="ينسخ النص البرمجي كما يظهر"
              onPress={() => void Clipboard.setStringAsync(part.value).then(() => Alert.alert('تم النسخ', 'تم نسخ كتلة الشيفرة')).catch(() => Alert.alert('خطأ', 'تعذر نسخ كتلة الشيفرة'))}
            >
              <MaterialIcons name="content-copy" size={15} color="#4285F4" />
              <Text style={styles.copyText}>نسخ</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            horizontal
            nestedScrollEnabled
            showsHorizontalScrollIndicator
            accessibilityLabel="تمرير كتلة الشيفرة أفقياً"
            contentContainerStyle={styles.codeScrollContent}
          >
            <Text selectable style={[styles.codeText, { color: isDark ? '#DCE6FF' : '#24324A' }]}>{part.value}</Text>
          </ScrollView>
        </View>
      ) : part.kind === 'table' ? (
        <ScrollView key={`table-${index}`} horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScrollContent}>
          <View style={[styles.table, { borderColor: isDark ? '#374151' : '#D9E1EE' }]}>
            <View style={[styles.tableRow, { backgroundColor: isDark ? '#1F2937' : '#EEF2FF' }]}>
              {part.headers.map((cell, cellIndex) => (
                <Text key={`header-${cellIndex}`} selectable style={[styles.tableCell, styles.tableHeaderText, tableCellStyle(part.alignments[cellIndex]), { color: isDark ? '#E5EDFF' : '#24324A', borderColor: isDark ? '#374151' : '#D9E1EE' }]}>{cell}</Text>
              ))}
            </View>
            {part.rows.map((row, rowIndex) => (
              <View key={`row-${rowIndex}`} style={[styles.tableRow, rowIndex % 2 === 1 && { backgroundColor: isDark ? '#172033' : '#FAFBFF' }]}>
                {row.map((cell, cellIndex) => (
                  <Text key={`cell-${rowIndex}-${cellIndex}`} selectable style={[styles.tableCell, tableCellStyle(part.alignments[cellIndex]), { color, fontSize, lineHeight, fontFamily, borderColor: isDark ? '#374151' : '#D9E1EE' }]}>{cell}</Text>
                ))}
              </View>
            ))}
          </View>
        </ScrollView>
      ) : part.value ? (
        <Text key={`text-${index}`} selectable style={{ color, fontSize, lineHeight, fontFamily, writingDirection: 'rtl', textAlign: 'right' }}>{part.value}</Text>
      ) : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, width: '100%' },
  codeBlock: { borderWidth: 1, borderRadius: 12, overflow: 'hidden', width: '100%' },
  codeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 7, borderBottomWidth: 1 },
  codeLanguage: { fontSize: 10, fontWeight: '800', fontFamily: 'monospace' },
  copyButton: { minWidth: 44, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 7, backgroundColor: '#4285F411' },
  copyText: { color: '#4285F4', fontSize: 10, fontWeight: '800' },
  codeScrollContent: { minWidth: '100%' },
  codeText: { paddingHorizontal: 11, paddingVertical: 10, fontFamily: 'monospace', fontSize: 12, lineHeight: 18, writingDirection: 'ltr', textAlign: 'left' },
  tableScrollContent: { minWidth: '100%' },
  table: { minWidth: '100%', borderWidth: 1, borderRadius: 10, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  tableCell: { minWidth: 112, maxWidth: 260, paddingHorizontal: 10, paddingVertical: 8, borderRightWidth: 1, borderBottomWidth: 1 },
  tableHeaderText: { fontSize: 12, fontWeight: '800' },
});
