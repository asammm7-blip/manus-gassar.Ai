import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';

export type AttachmentProgress = {
  current: number;
  total: number;
  name: string;
  stage: 'reading' | 'ready' | 'skipped';
};

type ThemeProps = { isDark: boolean };

function useSpinner(active: boolean) {
  const rotation = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      rotation.stopAnimation();
      rotation.setValue(0);
      return undefined;
    }
    const animation = Animated.loop(
      Animated.timing(rotation, { toValue: 1, duration: 1400, useNativeDriver: true }),
    );
    animation.start();
    return () => {
      animation.stop();
      rotation.setValue(0);
    };
  }, [active, rotation]);

  return rotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
}

export function AttachmentProcessingBubble({ progress, isDark }: { progress: AttachmentProgress | null; } & ThemeProps) {
  const spin = useSpinner(Boolean(progress && progress.stage === 'reading'));
  if (!progress) return null;

  const total = Math.max(1, progress.total);
  const current = Math.min(total, Math.max(0, progress.current));
  const percentage = Math.min(100, Math.max(0, (current / total) * 100));
  const isReading = progress.stage === 'reading';
  const status = isReading
    ? `جاري فحص ${progress.name}`
    : progress.stage === 'skipped'
      ? `تم استبعاد ${progress.name}`
      : `تم تجهيز ${progress.name}`;

  return (
    <View style={[styles.bubble, styles.attachmentBubble, { backgroundColor: isDark ? '#17243A' : '#F4F7FF', borderColor: isDark ? '#2B4774' : '#D5E2FF' }]}>
      <Animated.View style={{ transform: [{ rotate: spin }] }}>
        <MaterialIcons name="attach-file" size={18} color="#4285F4" />
      </Animated.View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: isDark ? '#E7EEFF' : '#1E3A6D' }]}>تحليل المرفق وتجهيز سياقه</Text>
        <Text style={[styles.subtitle, { color: isDark ? '#AABBD8' : '#62718A' }]} numberOfLines={1}>{status}</Text>
        <View style={[styles.track, { backgroundColor: isDark ? '#2A3B5D' : '#DDE8FF' }]}>
          <View style={[styles.fill, { width: `${percentage}%` }]} />
        </View>
      </View>
      <Text style={styles.percent}>{Math.round(percentage)}%</Text>
    </View>
  );
}

export function ThinkingProgressBubble({ isDark }: ThemeProps) {
  const spin = useSpinner(true);
  return (
    <View style={[styles.bubble, styles.thinkingBubble, { backgroundColor: isDark ? '#211D3A' : '#FAF7FF', borderColor: isDark ? '#493B76' : '#E6DAFF' }]}>
      <Animated.View style={{ transform: [{ rotate: spin }] }}>
        <MaterialIcons name="auto-awesome" size={18} color="#7C4DFF" />
      </Animated.View>
      <View style={styles.body}>
        <Text style={[styles.title, { color: isDark ? '#EEE8FF' : '#4D347A' }]}>جاري توليد الرد</Text>
        <Text style={[styles.subtitle, { color: isDark ? '#C6BAE8' : '#75628F' }]}>النموذج يعالج السؤال الآن…</Text>
      </View>
      <View style={styles.dots} accessibilityLabel="التوليد جارٍ">
        <View style={styles.dot} />
        <View style={[styles.dot, { opacity: 0.65 }]} />
        <View style={[styles.dot, { opacity: 0.35 }]} />
      </View>
    </View>
  );
}

export function ReasoningBubble({ reasoning, isDark }: { reasoning?: string | null; } & ThemeProps) {
  const [expanded, setExpanded] = useState(false);
  const cleanReasoning = reasoning?.trim();
  if (!cleanReasoning) return null;

  return (
    <View style={[styles.bubble, styles.reasoningBubble, { backgroundColor: isDark ? '#211D3A' : '#FAF7FF', borderColor: isDark ? '#493B76' : '#E6DAFF' }]}>
      <MaterialIcons name="psychology" size={18} color="#7C4DFF" />
      <View style={styles.body}>
        <TouchableOpacity
          onPress={() => setExpanded((value) => !value)}
          style={styles.thinkingHeader}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'طي تفكير النموذج' : 'توسيع تفكير النموذج'}
          accessibilityState={{ expanded }}
        >
          <Text style={[styles.title, { color: isDark ? '#EEE8FF' : '#4D347A' }]}>تفكير النموذج</Text>
          <MaterialIcons name={expanded ? 'expand-less' : 'expand-more'} size={18} color="#7C4DFF" />
        </TouchableOpacity>
        {expanded && (
          <Text selectable style={[styles.reasoningText, { color: isDark ? '#E7DFFF' : '#4D347A' }]}>{cleanReasoning}</Text>
        )}
        {!expanded && <Text style={[styles.subtitle, { color: isDark ? '#C6BAE8' : '#75628F' }]}>اضغط لعرض خطوات التفكير</Text>}
      </View>
    </View>
  );
}

/** Compatibility wrapper for callers that still need to render a group of stages. */
export function ProcessingBubbles({ isThinking, attachmentProgress, reasoning, isDark }: {
  isThinking: boolean;
  attachmentProgress: AttachmentProgress | null;
  reasoning?: string;
  isDark: boolean;
}) {
  if (!isThinking && !attachmentProgress && !reasoning) return null;
  return (
    <View style={styles.container}>
      <AttachmentProcessingBubble progress={attachmentProgress} isDark={isDark} />
      {isThinking && <ThinkingProgressBubble isDark={isDark} />}
      <ReasoningBubble reasoning={reasoning} isDark={isDark} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8, paddingHorizontal: 4, paddingBottom: 10 },
  bubble: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 10 },
  attachmentBubble: { minHeight: 68 },
  thinkingBubble: { minHeight: 58 },
  reasoningBubble: { alignItems: 'flex-start', minHeight: 56 },
  body: { flex: 1, gap: 3 },
  title: { fontSize: 12, fontWeight: '800' },
  subtitle: { fontSize: 11, lineHeight: 16 },
  reasoningText: { fontSize: 12, lineHeight: 19, marginTop: 7 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', borderRadius: 2, backgroundColor: '#4285F4' },
  percent: { color: '#4285F4', fontSize: 11, fontWeight: '800', minWidth: 32, textAlign: 'right' },
  thinkingHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dots: { flexDirection: 'row', gap: 3, alignItems: 'center' },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#7C4DFF' },
});
