import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  Alert,
  Linking,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useApp, AIModel } from '@/lib/chat-context';

type TabType = 'installed' | 'cloud' | 'available';

export default function ModelsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, dispatch } = useApp();
  const [activeTab, setActiveTab] = useState<TabType>('installed');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const isDark = colors.background === '#0D0D1A';

  const installedModels = state.models.filter(m => m.status === 'installed');
  const cloudModels = state.models.filter(m => m.status === 'cloud');
  const availableModels = state.models.filter(m => m.status === 'available');

  const getTabData = () => {
    switch (activeTab) {
      case 'installed': return installedModels;
      case 'cloud': return cloudModels;
      case 'available': return availableModels;
    }
  };

  const handleActivateModel = useCallback((model: AIModel) => {
    dispatch({ type: 'SET_ACTIVE_MODEL', payload: model.id });
    Alert.alert('تم التفعيل', `تم تفعيل نموذج ${model.name} بنجاح`);
  }, [dispatch]);

  const handleLoadFromFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const file = result.assets[0];
        const newModel: AIModel = {
          id: `local_${Date.now()}`,
          name: file.name.replace(/\.[^/.]+$/, ''),
          description: `نموذج محلي محمل من الجهاز - ${(file.size ? (file.size / (1024 * 1024 * 1024)).toFixed(2) : '?')} GB`,
          type: 'language',
          size: file.size ? `${(file.size / (1024 * 1024 * 1024)).toFixed(2)} GB` : 'غير معروف',
          status: 'installed',
          filePath: file.uri,
          isActive: false,
        };

        const updatedModels = [...state.models, newModel];
        dispatch({ type: 'SET_MODELS', payload: updatedModels });
        Alert.alert('تم التحميل', `تم تحميل نموذج ${newModel.name} بنجاح!`);
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في تحميل الملف. يرجى المحاولة مرة أخرى.');
    }
  }, [state.models, dispatch]);

  const handleSimulateDownload = useCallback(async (model: AIModel) => {
    if (downloadingId) return;
    
    Alert.alert(
      'تحميل النموذج',
      `هل تريد تحميل ${model.name} (${model.size || 'غير معروف'})؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'تحميل من الملفات',
          onPress: handleLoadFromFile,
        },
        {
          text: 'فتح صفحة Google AI',
          onPress: () => Linking.openURL(model.downloadUrl || 'https://ai.google.dev/gemma'),
        },
      ]
    );
  }, [downloadingId, handleLoadFromFile]);

  const handleDeleteModel = useCallback((model: AIModel) => {
    Alert.alert(
      'حذف النموذج',
      `هل تريد حذف ${model.name}؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => {
            const updatedModels = state.models.filter(m => m.id !== model.id);
            dispatch({ type: 'SET_MODELS', payload: updatedModels });
            if (state.activeModelId === model.id) {
              dispatch({ type: 'SET_ACTIVE_MODEL', payload: cloudModels[0]?.id || null });
            }
          },
        },
      ]
    );
  }, [state.models, state.activeModelId, cloudModels, dispatch]);

  const getModelTypeIcon = (type: AIModel['type']) => {
    switch (type) {
      case 'language': return 'text-fields';
      case 'multimodal': return 'auto-awesome';
      case 'embedding': return 'scatter-plot';
      case 'image': return 'image';
      default: return 'memory';
    }
  };

  const getModelTypeLabel = (type: AIModel['type']) => {
    switch (type) {
      case 'language': return 'نموذج لغوي';
      case 'multimodal': return 'متعدد الوسائط';
      case 'embedding': return 'تضمين';
      case 'image': return 'توليد صور';
      default: return 'نموذج';
    }
  };

  const renderModel = ({ item }: { item: AIModel }) => {
    const isActive = state.activeModelId === item.id;
    const isDownloading = downloadingId === item.id;

    return (
      <View style={[styles.modelCard, {
        backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF',
        borderColor: isActive ? '#4285F4' : (isDark ? '#2D2D44' : '#E8EAED'),
        borderWidth: isActive ? 2 : 1,
      }]}>
        {/* Model Header */}
        <View style={styles.modelHeader}>
          <View style={[styles.modelIconContainer, { backgroundColor: isDark ? '#16213E' : '#EEF2FF' }]}>
            <MaterialIcons name={getModelTypeIcon(item.type) as any} size={24} color="#4285F4" />
          </View>
          <View style={styles.modelInfo}>
            <View style={styles.modelNameRow}>
              <Text style={[styles.modelName, { color: isDark ? '#E8EAED' : '#202124' }]}>
                {item.name}
              </Text>
              {isActive && (
                <View style={styles.activeBadge}>
                  <Text style={styles.activeBadgeText}>نشط</Text>
                </View>
              )}
            </View>
            <Text style={[styles.modelType, { color: '#7C4DFF' }]}>
              {getModelTypeLabel(item.type)}
            </Text>
          </View>
        </View>

        {/* Model Description */}
        <Text style={[styles.modelDescription, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
          {item.description}
        </Text>

        {/* Model Size */}
        {item.size && (
          <View style={styles.modelMeta}>
            <MaterialIcons name="storage" size={14} color={isDark ? '#9AA0A6' : '#5F6368'} />
            <Text style={[styles.modelSize, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              {item.size}
            </Text>
          </View>
        )}

        {/* Download Progress */}
        {isDownloading && (
          <View style={styles.progressContainer}>
            <View style={[styles.progressBar, { backgroundColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
              <View style={[styles.progressFill, { width: `${downloadProgress}%` }]} />
            </View>
            <Text style={[styles.progressText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              {downloadProgress}%
            </Text>
          </View>
        )}

        {/* Actions */}
        <View style={styles.modelActions}>
          {item.status === 'installed' && (
            <>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: isActive ? '#4285F420' : '#7C4DFF20', borderColor: isActive ? '#4285F4' : '#7C4DFF' }]}
                onPress={() => handleActivateModel(item)}
                activeOpacity={0.7}
              >
                <MaterialIcons name={isActive ? 'check-circle' : 'play-circle-outline'} size={18} color={isActive ? '#4285F4' : '#7C4DFF'} />
                <Text style={[styles.actionBtnText, { color: isActive ? '#4285F4' : '#7C4DFF' }]}>
                  {isActive ? 'مفعّل' : 'تفعيل'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#EA433520', borderColor: '#EA4335' }]}
                onPress={() => handleDeleteModel(item)}
                activeOpacity={0.7}
              >
                <MaterialIcons name="delete-outline" size={18} color="#EA4335" />
                <Text style={[styles.actionBtnText, { color: '#EA4335' }]}>حذف</Text>
              </TouchableOpacity>
            </>
          )}

          {item.status === 'cloud' && (
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: isActive ? '#4285F420' : '#4285F410', borderColor: '#4285F4' }]}
              onPress={() => handleActivateModel(item)}
              activeOpacity={0.7}
            >
              <MaterialIcons name={isActive ? 'check-circle' : 'cloud'} size={18} color="#4285F4" />
              <Text style={[styles.actionBtnText, { color: '#4285F4' }]}>
                {isActive ? 'مفعّل' : 'استخدام'}
              </Text>
            </TouchableOpacity>
          )}

          {item.status === 'available' && (
            <>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#4285F420', borderColor: '#4285F4' }]}
                onPress={() => handleSimulateDownload(item)}
                activeOpacity={0.7}
                disabled={isDownloading}
              >
                {isDownloading ? (
                  <ActivityIndicator size="small" color="#4285F4" />
                ) : (
                  <MaterialIcons name="download" size={18} color="#4285F4" />
                )}
                <Text style={[styles.actionBtnText, { color: '#4285F4' }]}>
                  {isDownloading ? 'جاري التحميل...' : 'تحميل'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#7C4DFF20', borderColor: '#7C4DFF' }]}
                onPress={() => Linking.openURL(item.downloadUrl || 'https://ai.google.dev')}
                activeOpacity={0.7}
              >
                <MaterialIcons name="open-in-new" size={18} color="#7C4DFF" />
                <Text style={[styles.actionBtnText, { color: '#7C4DFF' }]}>Google AI</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    );
  };

  const tabs: { key: TabType; label: string; count: number }[] = [
    { key: 'installed', label: 'مثبتة', count: installedModels.length },
    { key: 'cloud', label: 'سحابة', count: cloudModels.length },
    { key: 'available', label: 'متاحة', count: availableModels.length },
  ];

  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
      {/* Header */}
      <LinearGradient
        colors={['#4285F4', '#7C4DFF']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={[styles.header, { paddingTop: insets.top + 8 }]}
      >
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()} activeOpacity={0.7}>
          <MaterialIcons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>النماذج</Text>
          <Text style={styles.headerSubtitle}>إدارة نماذج الذكاء الاصطناعي</Text>
        </View>
        <TouchableOpacity
          style={[styles.uploadButton, { backgroundColor: 'rgba(255,255,255,0.2)' }]}
          onPress={handleLoadFromFile}
          activeOpacity={0.7}
        >
          <MaterialIcons name="upload-file" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </LinearGradient>

      {/* Tabs */}
      <View style={[styles.tabBar, { backgroundColor: isDark ? '#111122' : '#FFFFFF', borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
        {tabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, activeTab === tab.key && styles.activeTab]}
            onPress={() => setActiveTab(tab.key)}
            activeOpacity={0.7}
          >
            <Text style={[styles.tabText, {
              color: activeTab === tab.key ? '#4285F4' : (isDark ? '#9AA0A6' : '#5F6368'),
              fontWeight: activeTab === tab.key ? '600' : '400',
            }]}>
              {tab.label}
            </Text>
            <View style={[styles.tabBadge, {
              backgroundColor: activeTab === tab.key ? '#4285F4' : (isDark ? '#2D2D44' : '#E8EAED'),
            }]}>
              <Text style={[styles.tabBadgeText, {
                color: activeTab === tab.key ? '#FFFFFF' : (isDark ? '#9AA0A6' : '#5F6368'),
              }]}>
                {tab.count}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {/* Models List */}
      <FlatList
        data={getTabData()}
        renderItem={renderModel}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <MaterialIcons name="memory" size={48} color={isDark ? '#2D2D44' : '#DADCE0'} />
            <Text style={[styles.emptyTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
              {activeTab === 'installed' ? 'لا توجد نماذج مثبتة' : 'لا توجد نماذج'}
            </Text>
            {activeTab === 'installed' && (
              <TouchableOpacity
                style={[styles.emptyAction, { backgroundColor: '#4285F420', borderColor: '#4285F4' }]}
                onPress={handleLoadFromFile}
              >
                <MaterialIcons name="upload-file" size={18} color="#4285F4" />
                <Text style={[styles.emptyActionText, { color: '#4285F4' }]}>تحميل من الجهاز</Text>
              </TouchableOpacity>
            )}
          </View>
        }
      />

      {/* Google AI Link */}
      <View style={[styles.footer, { backgroundColor: isDark ? '#111122' : '#FFFFFF', borderTopColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
        <TouchableOpacity
          style={styles.googleAiLink}
          onPress={() => Linking.openURL('https://ai.google.dev/gemma')}
          activeOpacity={0.7}
        >
          <MaterialIcons name="open-in-new" size={18} color="#4285F4" />
          <Text style={[styles.googleAiText, { color: '#4285F4' }]}>
            تصفح نماذج Google AI
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 2,
  },
  uploadButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    paddingHorizontal: 16,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeTab: {
    borderBottomColor: '#4285F4',
  },
  tabText: {
    fontSize: 14,
  },
  tabBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
    minWidth: 22,
    alignItems: 'center',
  },
  tabBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  list: {
    padding: 16,
    gap: 12,
  },
  modelCard: {
    borderRadius: 16,
    padding: 16,
    gap: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 12,
  },
  modelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modelIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modelInfo: {
    flex: 1,
  },
  modelNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  modelName: {
    fontSize: 16,
    fontWeight: '600',
  },
  activeBadge: {
    backgroundColor: '#4285F420',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: '#4285F4',
  },
  activeBadgeText: {
    fontSize: 11,
    color: '#4285F4',
    fontWeight: '600',
  },
  modelType: {
    fontSize: 13,
    marginTop: 2,
  },
  modelDescription: {
    fontSize: 13,
    lineHeight: 20,
  },
  modelMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  modelSize: {
    fontSize: 13,
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#4285F4',
    borderRadius: 3,
  },
  progressText: {
    fontSize: 12,
    width: 36,
    textAlign: 'right',
  },
  modelActions: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '500',
  },
  emptyState: {
    alignItems: 'center',
    paddingTop: 60,
    gap: 12,
  },
  emptyTitle: {
    fontSize: 16,
    textAlign: 'center',
  },
  emptyAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 8,
  },
  emptyActionText: {
    fontSize: 14,
    fontWeight: '500',
  },
  footer: {
    borderTopWidth: 1,
    padding: 16,
  },
  googleAiLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  googleAiText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
