import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

type AttachmentProgress = {
  current: number;
  total: number;
  name: string;
  stage: 'reading' | 'ready' | 'skipped';
};

export function ProcessingBubbles({
  isThinking,
  attachmentProgress,
  reasoning,
  isDark,
}: {
  isThinking: boolean;
  attachmentProgress: AttachmentProgress | null;
  reasoning?: string;
  isDark: boolean;
}) {
  const [thinkingExpanded, setThinkingExpanded] = useState(false);
  const rotation = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isThinking && !attachmentProgress) return;
    const animation = Animated.loop(
      Animated.timing(rotation, { toValue: 1, duration: 1400, useNativeDriver: true }),
    );
    animation.start();
    return () => {
      animation.stop();
      rotation.setValue(0);
    };
  }, [attachmentProgress, isThinking, rotation]);

  if (!isThinking && !attachmentProgress && !reasoning) return null;
  const spin = rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const current = attachmentProgress ? Math.max(0, attachmentProgress.current) : 0;
  const total = attachmentProgress ? Math.max(1, attachmentProgress.total) : 1;
  const progress = Math.min(100, Math.max(6, (current / total) * 100));

  return (
    <View style={styles.container}>
      {attachmentProgress && (
        <View style={[styles.bubble, { backgroundColor: isDark ? '#17243A' : '#F4F7FF', borderColor: isDark ? '#2B4774' : '#D5E2FF' }]}>
          <Animated.View style={{ transform: [{ rotate: spin }] }}>
            <MaterialIcons name="attach-file" size={18} color="#4285F4" />
          </Animated.View>
          <View style={styles.body}>
            <Text style={[styles.title, { color: isDark ? '#E7EEFF' : '#1E3A6D' }]}>تحليل المرفق وتجهيز سياقه</Text>
            <Text style={[styles.subtitle, { color: isDark ? '#AABBD8' : '#62718A' }]} numberOfLines={1}>
              {attachmentProgress.stage === 'reading' ? `جاري فحص ${attachmentProgress.name}` : attachmentProgress.stage === 'skipped' ? `تم استبعاد ${attachmentProgress.name}` : `تم تجهيز ${attachmentProgress.name}`}
            </Text>
            <View style={[styles.track, { backgroundColor: isDark ? '#2A3B5D' : '#DDE8FF' }]}>
              <View style={[styles.fill, { width: `${progress}%` }]} />
            </View>
          </View>
          <Text style={[styles.percent, { color: '#4285F4' }]}>{Math.round(progress)}%</Text>
        </View>
      )}
      {isThinking && (
        <View style={[styles.bubble, { backgroundColor: isDark ? '#211D3A' : '#FAF7FF', borderColor: isDark ? '#493B76' : '#E6DAFF' }]}>
          <Animated.View style={{ transform: [{ rotate: spin }] }}>
            <MaterialIcons name="auto-awesome" size={18} color="#7C4DFF" />
          </Animated.View>
          <View style={styles.body}>
            <TouchableOpacity onPress={() => setThinkingExpanded((value) => !value)} style={styles.thinkingHeader} accessibilityLabel={thinkingExpanded ? 'طي فقاعة التفكير' : 'توسيع فقاعة التفكير'}>
              <Text style={[styles.title, { color: isDark ? '#EEE8FF' : '#4D347A' }]}>تفكير النموذج</Text>
              <MaterialIcons name={thinkingExpanded ? 'expand-less' : 'expand-more'} size={18} color="#7C4DFF" />
            </TouchableOpacity>
            {thinkingExpanded && <Text style={[styles.subtitle, { color: isDark ? '#C6BAE8' : '#75628F' }]}>جاري تحليل السؤال والسياق والمرفقات قبل إنشاء الرد…</Text>}
            {!thinkingExpanded && <Text style={[styles.subtitle, { color: isDark ? '#C6BAE8' : '#75628F' }]}>اضغط لعرض التفاصيل</Text>}
          </View>
          <View style={styles.dots}><View style={styles.dot} /><View style={[styles.dot, { opacity: 0.65 }]} /><View style={[styles.dot, { opacity: 0.35 }]} /></View>
        </View>
      )}
      {reasoning && (
        <View style={[styles.bubble, { backgroundColor: isDark ? '#211D3A' : '#FAF7FF', borderColor: isDark ? '#493B76' : '#E6DAFF' }]}>
          <MaterialIcons name="psychology" size={18} color="#7C4DFF" />
          <View style={styles.body}>
            <TouchableOpacity onPress={() => setThinkingExpanded((value) => !value)} style={styles.thinkingHeader} accessibilityLabel={thinkingExpanded ? 'طي reasoning' : 'عرض reasoning'}>
              <Text style={[styles.title, { color: isDark ? '#EEE8FF' : '#4D347A' }]}>تفكير النموذج الفعلي</Text>
              <MaterialIcons name={thinkingExpanded ? 'expand-less' : 'expand-more'} size={18} color="#7C4DFF" />
            </TouchableOpacity>
            {thinkingExpanded && <Text selectable style={[styles.reasoningText, { color: isDark ? '#E7DFFF' : '#4D347A' }]}>{reasoning}</Text>}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, paddingHorizontal: 4, paddingBottom: 10 },
  bubble: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 10 },
  body: { flex: 1, gap: 3 },
  title: { fontSize: 12, fontWeight: '800' },
  subtitle: { fontSize: 11, lineHeight: 16 },
  reasoningText: { fontSize: 12, lineHeight: 19, marginTop: 6 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', borderRadius: 2, backgroundColor: '#4285F4' },
  percent: { fontSize: 11, fontWeight: '800', minWidth: 32, textAlign: 'right' },
  thinkingHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dots: { flexDirection: 'row', gap: 3, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#7C4DFF' },
});
