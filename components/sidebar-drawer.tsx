import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  TouchableWithoutFeedback,
  FlatList,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext, Conversation } from '@/lib/chat-context';
import { selectConversations } from '@/src/chat/chat-data';

const { width } = Dimensions.get('window');
const DRAWER_WIDTH = width * 0.82;

interface SidebarDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onNewChat: () => void;
}

export function SidebarDrawer({ isOpen, onClose, onNewChat }: SidebarDrawerProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state } = useChatContext();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'recent' | 'favorite' | 'archived'>('recent');
  const [isMounted, setIsMounted] = useState(isOpen);
  const conversations = useMemo(() => isMounted
    ? selectConversations(state.store, { query, queryScope: 'title', favorite: filter === 'favorite', archived: filter === 'archived' })
    : [], [filter, isMounted, query, state.store]);
  const translateX = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const latestOpenRef = useRef(isOpen);

  const isDark = colors.background === '#0D0D1A';

  useEffect(() => {
    latestOpenRef.current = isOpen;
    if (isOpen) {
      setIsMounted(true);
      Animated.parallel([
        Animated.timing(translateX, {
          toValue: 0,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(translateX, {
          toValue: -DRAWER_WIDTH,
          duration: 250,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished && !latestOpenRef.current) setIsMounted(false);
      });
    }
  }, [isOpen, opacity, translateX]);

  if (!isMounted) return null;

  const renderConvItem = ({ item }: { item: Conversation }) => (
    <TouchableOpacity
      style={[styles.convItem, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}
      onPress={() => {
        onClose();
        router.push(`/chat/${item.id}` as any);
      }}
      activeOpacity={0.7}
    >
      <MaterialIcons name="chat-bubble-outline" size={18} color={isDark ? '#9AA0A6' : '#5F6368'} />
      <Text style={[styles.convTitle, { color: isDark ? '#E8EAED' : '#202124' }]} numberOfLines={1}>
        {item.title || 'محادثة جديدة'}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: isOpen ? 'auto' : 'none' }]}>
      {/* Overlay */}
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View style={[styles.overlay, { opacity }]} />
      </TouchableWithoutFeedback>

      {/* Drawer */}
      <Animated.View
        style={[
          styles.drawer,
          {
            backgroundColor: isDark ? '#111122' : '#F8F9FA',
            transform: [{ translateX }],
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        {/* Header */}
        <View style={styles.drawerHeader}>
          <View style={styles.logoRow}>
            <LinearGradient
              colors={['#4285F4', '#7C4DFF']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.logoGradient}
            >
              <Text style={styles.logoText}>G</Text>
            </LinearGradient>
            <Text style={[styles.appName, { color: isDark ? '#E8EAED' : '#202124' }]}>Gassar.AI</Text>
          </View>
          <TouchableOpacity style={styles.closeButton} onPress={onClose} activeOpacity={0.7}>
            <MaterialIcons name="close" size={22} color={isDark ? '#9AA0A6' : '#5F6368'} />
          </TouchableOpacity>
        </View>

        {/* New Chat Button */}
        <TouchableOpacity
          style={[styles.newChatBtn, { backgroundColor: isDark ? '#1A1A2E' : '#EEF2FF', borderColor: isDark ? '#2D2D44' : '#C5CAE9' }]}
          onPress={() => {
            onClose();
            onNewChat();
          }}
          activeOpacity={0.7}
        >
          <MaterialIcons name="add" size={20} color="#4285F4" />
          <Text style={[styles.newChatText, { color: '#4285F4' }]}>محادثة جديدة</Text>
        </TouchableOpacity>

        {/* Conversations */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>المحادثات الأخيرة</Text>
          <TextInput value={query} onChangeText={setQuery} placeholder="بحث باسم المحادثة" placeholderTextColor={colors.muted} accessibilityLabel="بحث باسم المحادثة" style={{ color: colors.foreground, padding: 12 }} />
          <View style={{ flexDirection: 'row' }}>{(['recent', 'favorite', 'archived'] as const).map(f => <TouchableOpacity key={f} onPress={() => setFilter(f)} accessibilityState={{ selected: filter === f }} style={{ padding: 10 }}><Text style={{ color: filter === f ? '#4285F4' : colors.muted }}>{f === 'recent' ? 'الأخيرة' : f === 'favorite' ? 'المفضلة' : 'الأرشيف'}</Text></TouchableOpacity>)}</View>
          {!state.hydrated ? (
            <View style={styles.emptyState} accessibilityRole="progressbar">
              {state.error ? (
                <Text style={[styles.emptyText, { color: '#B3261E' }]}>{state.error}</Text>
              ) : (
                <>
                  <ActivityIndicator size="small" color="#4285F4" />
                  <Text style={[styles.emptyText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>جاري استعادة المحادثات…</Text>
                </>
              )}
            </View>
          ) : conversations.length > 0 ? (
            <FlatList
              data={conversations}
              renderItem={renderConvItem}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              style={styles.convList}
            />
          ) : (
            <Text style={[styles.emptyText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              {query.trim()
                ? 'لم نعثر على محادثات بهذا الاسم'
                : filter === 'favorite'
                  ? 'لا توجد محادثات مفضلة'
                  : filter === 'archived'
                    ? 'لا توجد محادثات مؤرشفة'
                    : 'لا توجد محادثات بعد'}
            </Text>
          )}
        </View>

        {/* Bottom Menu */}
        <View style={[styles.bottomMenu, { borderTopColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => { onClose(); router.push('/models' as any); }}
            activeOpacity={0.7}
          >
            <MaterialIcons name="memory" size={22} color={isDark ? '#9AA0A6' : '#5F6368'} />
            <Text style={[styles.menuItemText, { color: isDark ? '#E8EAED' : '#202124' }]}>النماذج</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.menuItem, styles.localServerMenuItem, { backgroundColor: isDark ? '#1A1830' : '#F3F0FF' }]}
            onPress={() => { onClose(); router.push('/local-server' as any); }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="فتح خادم النموذج المحلي"
          >
            <View style={styles.localServerIcon}>
              <MaterialIcons name="router" size={20} color="#7C4DFF" />
            </View>
            <View style={styles.localServerCopy}>
              <Text style={[styles.menuItemText, { color: isDark ? '#E8EAED' : '#202124' }]}>الخادم المحلي</Text>
              <Text style={[styles.localServerHint, { color: isDark ? '#B9A8FF' : '#6E56B3' }]}>تشغيل النموذج والربط</Text>
            </View>
            <MaterialIcons name="chevron-left" size={18} color="#7C4DFF" />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.menuItem}
            onPress={() => { onClose(); router.push('/settings' as any); }}
            activeOpacity={0.7}
          >
            <MaterialIcons name="settings" size={22} color={isDark ? '#9AA0A6' : '#5F6368'} />
            <Text style={[styles.menuItemText, { color: isDark ? '#E8EAED' : '#202124' }]}>الإعدادات</Text>
          </TouchableOpacity>

          {/* Connection Mode */}
          <View style={[styles.connectionRow, { backgroundColor: isDark ? '#1A1A2E' : '#EEF2FF', borderColor: isDark ? '#2D2D44' : '#C5CAE9' }]}>
            <MaterialIcons
              name="wifi"
              size={18}
              color="#4285F4"
            />
            <Text style={[styles.connectionText, { color: '#4285F4' }]}>
              {state.connectionMode === 'offline' ? 'وضع محلي' : state.connectionMode === 'auto' ? 'تلقائي حسب النموذج' : 'وضع سحابي'}
            </Text>
          </View>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  drawer: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: DRAWER_WIDTH,
    shadowColor: '#000',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 16,
  },
  drawerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoGradient: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: 'bold',
  },
  appName: {
    fontSize: 20,
    fontWeight: '700',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 1,
  },
  newChatText: {
    fontSize: 15,
    fontWeight: '600',
  },
  section: {
    flex: 1,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  convList: {
    flex: 1,
  },
  convItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
  },
  convTitle: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    marginTop: 16,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 16,
  },
  bottomMenu: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 4,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  localServerMenuItem: {
    borderWidth: 1,
    borderColor: 'rgba(124, 77, 255, 0.24)',
    paddingVertical: 10,
  },
  localServerIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(124, 77, 255, 0.14)',
  },
  localServerCopy: {
    flex: 1,
    gap: 2,
  },
  localServerHint: {
    fontSize: 11,
    fontWeight: '500',
  },
  menuItemText: {
    fontSize: 15,
    fontWeight: '500',
  },
  connectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 4,
    marginBottom: 8,
  },
  connectionText: {
    fontSize: 13,
    fontWeight: '500',
  },
});
