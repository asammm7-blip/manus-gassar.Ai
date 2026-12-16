import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { localModelManager, LocalModel, ModelLoadingState } from '@/lib/local-model-manager';
import { useColors } from '@/hooks/use-colors';
import { cloudModelService } from '@/lib/cloud-model-service';
import { useChatContext } from '@/lib/chat-context';

interface ModelSelectorModalProps {
  visible: boolean;
  onClose: () => void;
  onModelSelected: (model: LocalModel) => void;
}

export function ModelSelectorModal({ visible, onClose, onModelSelected }: ModelSelectorModalProps) {
  const colors = useColors();
  const { cancelGeneration, clearActiveModel, state: chatState } = useChatContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isDark = colors.background === '#0D0D1A';
  const [models, setModels] = useState<LocalModel[]>([]);
  const [loadingState, setLoadingState] = useState<ModelLoadingState>({
    status: 'idle',
    message: '',
    progress: 0,
    selectedModel: null,
  });
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const cloudModels = cloudModelService.getAvailableModels();
  const visibleModels = models;

  useEffect(() => {
    const unsubscribe = localModelManager.subscribe((state) => {
      setLoadingState(state);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (visible) {
      loadAvailableModels();
    }
  }, [visible]);

  const loadAvailableModels = () => {
    const availableModels = localModelManager.getAvailableModels();
    setModels(availableModels);
  };

  const handlePickModel = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        await localModelManager.selectModel(asset.uri, asset.name);
        loadAvailableModels();
      }
    } catch (error) {
      Alert.alert('خطأ', `فشل في اختيار النموذج: ${String(error)}`);
    }
  };

  const handleActivateModel = async (modelId: string) => {
    try {
      setSelectedModelId(modelId);
      await localModelManager.activateModel(modelId);
      const activeModel = localModelManager.getActiveModel();
      if (activeModel) {
        onModelSelected(activeModel);
      }
    } catch (error) {
      Alert.alert('خطأ', `فشل في تفعيل النموذج: ${String(error)}`);
      setSelectedModelId(null);
    }
  };

  const handleActivateCloudModel = async (model: typeof cloudModels[number]) => {
    try {
      const configured = await cloudModelService.hasApiKey(model.provider);
      if (!configured) {
        Alert.alert(
          'مفتاح API مطلوب',
          `احفظ مفتاح ${cloudModelService.getProviderLabel(model.provider)} من شاشة النماذج السحابية أولاً.`,
          [
            { text: 'إلغاء', style: 'cancel' },
            { text: 'إعداد المفاتيح', onPress: () => { onClose(); router.push('/cloud-model-settings' as any); } },
          ],
        );
        return;
      }
      setSelectedModelId(model.id);
      const access = await cloudModelService.testConnection(model.provider, model.model);
      if (!access.ok) {
        setSelectedModelId(null);
        Alert.alert(
          'تعذر تفعيل النموذج السحابي',
          access.message + '\n\nلن يتم تفعيل النموذج أو حفظه كنموذج نشط حتى ينجح اختبار الاتصال.',
          access.code === 'billing_required' && model.provider === 'gemini'
            ? [
              { text: 'إلغاء', style: 'cancel' as const },
              { text: 'فتح Billing', onPress: () => void Linking.openURL('https://aistudio.google.com/billing') },
            ]
            : [{ text: 'حسناً', style: 'cancel' as const }],
        );
        return;
      }
      onModelSelected({
        id: model.id,
        name: model.name,
        path: '',
        size: 0,
        type: 'language',
        isLoaded: false,
        isActive: true,
        version: 'cloud',
        description: model.description,
        source: 'cloud',
        provider: model.provider,
        remoteModel: model.model,
          capabilities: {
            vision: model.capabilities.vision,
            thinking: model.capabilities.reasoning,
            tools: model.capabilities.tools,
            embeddings: model.capabilities.embeddings,
          },
      });
      onClose();
    } catch (error) {
      Alert.alert('خطأ', `فشل تفعيل النموذج السحابي: ${String(error)}`);
      setSelectedModelId(null);
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    Alert.alert('تأكيد الحذف', 'هل تريد حذف هذا النموذج؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: async () => {
          await localModelManager.deleteModel(modelId);
          loadAvailableModels();
        },
      },
    ]);
  };

  const handleDeactivateModel = async () => {
    Alert.alert(
      'إلغاء تحميل النموذج النشط',
      'سيتم إيقاف أي توليد جارٍ ثم تحرير سياق النموذج وموارده من ذاكرة RAM وذاكرة GPU إن كانت مستخدمة. لن يتم حذف ملف النموذج.',
      [
        { text: 'تراجع', style: 'cancel' },
        {
          text: 'إلغاء التحميل',
          style: 'destructive',
          onPress: async () => {
            try {
              // Abort the chat-controller operation as well as the native
              // llama context, so a stopped generation is not saved as success.
              if (chatState.isLoading && chatState.activeModel?.source !== 'cloud') {
                await cancelGeneration();
              }
              await localModelManager.deactivateModel();
              await clearActiveModel();
              setSelectedModelId(null);
              loadAvailableModels();
            } catch (error) {
              Alert.alert('تعذر إلغاء تحميل النموذج', String(error));
            }
          },
        },
      ],
    );
  };

  const renderStatusMessage = () => {
    if (loadingState.status === 'idle') {
      return null;
    }

    const statusColors: Record<string, string> = {
      selecting: '#4285F4',
      loading: '#FBBC04',
      initializing: '#EA4335',
      active: '#34A853',
      error: '#EA4335',
    };

    return (
      <View style={[styles.statusContainer, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4' }]}>
        <View style={styles.statusHeader}>
          {loadingState.status === 'error' ? (
            <MaterialIcons name="error" size={20} color={statusColors[loadingState.status]} />
          ) : loadingState.status === 'active' ? (
            <MaterialIcons name="check-circle" size={20} color={statusColors[loadingState.status]} />
          ) : (
            <ActivityIndicator color={statusColors[loadingState.status]} />
          )}
          <Text style={[styles.statusMessage, { color: isDark ? '#E8EAED' : '#202124' }]}>
            {loadingState.message}
          </Text>
        </View>

        {(loadingState.status === 'selecting' || loadingState.status === 'loading' || loadingState.status === 'initializing' || loadingState.status === 'active') && (
          <View style={styles.progressContainer}>
            <View
              style={[
                styles.progressBar,
                {
                  width: `${loadingState.progress}%`,
                  backgroundColor: statusColors[loadingState.status],
                },
              ]}
            />
          </View>
        )}

        {loadingState.error && (
          <Text style={[styles.errorText, { color: '#EA4335' }]}>
            {loadingState.error}
          </Text>
        )}
      </View>
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#FFFFFF', paddingTop: insets.top + 12 }]}> 
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
          <Text style={[styles.title, { color: isDark ? '#E8EAED' : '#202124' }]}>
            إدارة النماذج المحلية
          </Text>
          <TouchableOpacity onPress={onClose}>
            <MaterialIcons name="close" size={24} color={isDark ? '#E8EAED' : '#202124'} />
          </TouchableOpacity>
        </View>

        {/* Status Message */}
        {renderStatusMessage()}

        {/* Add Model Button */}
        <TouchableOpacity
          style={[styles.addButton, { backgroundColor: '#4285F4' }]}
          onPress={handlePickModel}
          disabled={loadingState.status === 'initializing'}
        >
          <MaterialIcons name="add" size={20} color="#FFFFFF" />
          <Text style={styles.addButtonText}>اختيار نموذج جديد</Text>
        </TouchableOpacity>

        <View style={[styles.cloudSection, { borderBottomColor: isDark ? '#2D2D44' : '#E8EAED' }]}>
          <View style={styles.cloudSectionHeader}>
            <MaterialIcons name="cloud" size={20} color="#7C4DFF" />
            <Text style={[styles.cloudSectionTitle, { color: isDark ? '#E8EAED' : '#202124' }]}>النماذج السحابية</Text>
          </View>
          {cloudModels.map((model) => (
            <TouchableOpacity
              key={model.id}
              style={[styles.cloudModelRow, { backgroundColor: isDark ? '#1A1A2E' : '#F8F9FA', borderColor: isDark ? '#2D2D44' : '#E8EAED' }]}
              onPress={() => void handleActivateCloudModel(model)}
              disabled={loadingState.status === 'initializing'}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.cloudModelName, { color: isDark ? '#E8EAED' : '#202124' }]}>{model.name}</Text>
                <Text style={[styles.cloudModelProvider, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>{cloudModelService.getProviderLabel(model.provider)} · {model.description}</Text>
              </View>
              <MaterialIcons name="arrow-forward-ios" size={16} color="#7C4DFF" />
            </TouchableOpacity>
          ))}
        </View>

        {/* Models List */}
        <ScrollView style={styles.modelsList}>
          {visibleModels.length === 0 ? (
            <View style={styles.emptyState}>
              <MaterialIcons name="folder-open" size={48} color={isDark ? '#9AA0A6' : '#5F6368'} />
              <Text style={[styles.emptyText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
                لا توجد نماذج محملة
              </Text>
              <Text style={[styles.emptySubtext, { color: isDark ? '#687076' : '#9AA0A6' }]}>
                اختر نموذجاً من الذاكرة الداخلية للبدء
              </Text>
            </View>
          ) : (
            visibleModels.map((model) => (
              <View
                key={model.id}
                style={[
                  styles.modelCard,
                  {
                    backgroundColor: isDark ? '#1A1A2E' : '#F8F9FA',
                    borderColor: isDark ? '#2D2D44' : '#E8EAED',
                  },
                ]}
              >
                <View style={styles.modelInfo}>
                  <View style={styles.modelHeader}>
                    <MaterialIcons
                      name={
                        model.type === 'vision'
                          ? 'image'
                          : model.type === 'embedding'
                          ? 'scatter-plot'
                          : 'psychology'
                      }
                      size={24}
                      color={model.isActive ? '#34A853' : '#4285F4'}
                    />
                    <View style={styles.modelTitleContainer}>
                      <Text style={[styles.modelName, { color: isDark ? '#E8EAED' : '#202124' }]}>
                        {model.name}
                      </Text>
                      {model.isActive && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <View style={styles.activeBadge}>
                            <MaterialIcons name="check" size={12} color="#FFFFFF" />
                            <Text style={styles.activeBadgeText}>نشط</Text>
                          </View>
                          <TouchableOpacity
                            onPress={handleDeactivateModel}
                            disabled={loadingState.status === 'initializing'}
                            accessibilityRole="button"
                            accessibilityLabel={`إلغاء تحميل النموذج النشط ${model.name} من الذاكرة`}
                            style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: isDark ? '#44232B' : '#FCE8E6', opacity: loadingState.status === 'initializing' ? 0.5 : 1 }}
                          >
                            <MaterialIcons name="close" size={18} color="#EA4335" />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>

                  <Text style={[styles.modelDescription, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
                    {model.description}
                  </Text>

                  <View style={styles.modelMeta}>
                    <Text style={[styles.metaText, { color: isDark ? '#687076' : '#9AA0A6' }]}>
                      النوع: {model.type}
                    </Text>
                    <Text style={[styles.metaText, { color: isDark ? '#687076' : '#9AA0A6' }]}>
                      الحجم: {(model.size / 1024 / 1024).toFixed(2)} MB
                    </Text>
                  </View>
                </View>

                <View style={styles.modelActions}>
                  {!model.isActive ? (
                    <TouchableOpacity
                      style={[
                        styles.actionButton,
                        { backgroundColor: '#4285F4' },
                        selectedModelId === model.id && styles.loadingButton,
                      ]}
                      onPress={() => handleActivateModel(model.id)}
                      disabled={loadingState.status === 'initializing'}
                    >
                      {selectedModelId === model.id && loadingState.status === 'initializing' ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <>
                          <MaterialIcons name="play-arrow" size={16} color="#FFFFFF" />
                          <Text style={styles.actionButtonText}>تفعيل</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.actionButton, { backgroundColor: '#34A853' }]}
                      onPress={() => void handleDeactivateModel()}
                      disabled={loadingState.status === 'initializing'}
                    >
                      <MaterialIcons name="stop" size={16} color="#FFFFFF" />
                      <Text style={styles.actionButtonText}>تعطيل</Text>
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={[styles.actionButton, { backgroundColor: '#EA4335' }]}
                    onPress={() => handleDeleteModel(model.id)}
                  >
                    <MaterialIcons name="delete" size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>

        {/* Close Button */}
        <TouchableOpacity
          style={[styles.closeButton, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4', marginBottom: insets.bottom + 12 }]}
          onPress={onClose}
        >
          <Text style={[styles.closeButtonText, { color: isDark ? '#E8EAED' : '#202124' }]}>
            إغلاق
          </Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  statusContainer: {
    margin: 16,
    padding: 12,
    borderRadius: 8,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusMessage: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
  },
  progressContainer: {
    marginTop: 8,
    height: 4,
    backgroundColor: 'rgba(0,0,0,0.1)',
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 2,
  },
  errorText: {
    marginTop: 8,
    fontSize: 12,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginVertical: 12,
    paddingVertical: 12,
    borderRadius: 8,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  modelsList: {
    flex: 1,
    paddingHorizontal: 16,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 12,
  },
  emptySubtext: {
    fontSize: 14,
    marginTop: 4,
  },
  modelCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  modelInfo: {
    marginBottom: 12,
  },
  modelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 8,
  },
  modelTitleContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modelName: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
  },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#34A853',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  activeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  modelDescription: {
    fontSize: 13,
    marginBottom: 8,
  },
  modelMeta: {
    flexDirection: 'row',
    gap: 12,
  },
  metaText: {
    fontSize: 12,
  },
  modelActions: {
    flexDirection: 'row',
    gap: 8,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 6,
  },
  loadingButton: {
    opacity: 0.8,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  cloudSection: {
    marginHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  cloudSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  cloudSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  cloudModelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  cloudModelName: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'right',
  },
  cloudModelProvider: {
    fontSize: 11,
    lineHeight: 16,
    marginTop: 3,
    textAlign: 'right',
  },
  closeButton: {
    marginHorizontal: 16,
    marginBottom: 16,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  closeButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
