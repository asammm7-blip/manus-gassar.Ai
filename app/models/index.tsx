import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  Alert,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext } from '@/lib/chat-context';
import { localModelManager, LocalModel } from '@/lib/local-model-manager';
import { isMultimodalProjectorFile } from '@/src/ml/model-safety';
import { shouldOfferProjectorLink } from '@/lib/model-capability-policy';
import { cloudModelService } from '@/lib/cloud-model-service';
import { ModelLoadingModal } from '@/components/model-loading-modal';
import { unloadActiveLocalModel } from '@/lib/local-model-unload';

type TabType = 'installed' | 'cloud' | 'available';

export default function ModelsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, selectModel, clearActiveModel, cancelGeneration } = useChatContext();
  const [activeTab, setActiveTab] = useState<TabType>('installed');
  const [installedModels, setInstalledModels] = useState<LocalModel[]>([]);
  const [configuredCloudIds, setConfiguredCloudIds] = useState<string[]>([]);
  const [loadingState, setLoadingState] = useState(localModelManager.getState());
  const [activationOverlay, setActivationOverlay] = useState<{ name: string; progress: number; message: string } | null>(null);

  const cloudModels = cloudModelService.getAvailableModels().map((model) => ({
    id: model.id,
    name: model.name,
    path: '',
    size: 0,
    isLoaded: false,
    isActive: state.activeModel?.id === model.id,
    version: 'cloud',
    description: model.description,
    source: 'cloud' as const,
    provider: model.provider,
    remoteModel: model.model,
    capabilities: model.capabilities,
    type: 'language',
    displaySize: 'سحابي',
  }));
  const refreshModels = useCallback(() => {
    setInstalledModels(localModelManager.getAvailableModels());
    void Promise.all(cloudModelService.getAvailableModels().map(async (model) => (
      await cloudModelService.hasApiKey(model.provider) ? model.id : null
    ))).then((ids) => setConfiguredCloudIds(ids.filter((id): id is string => Boolean(id))));
  }, []);

  useEffect(() => {
    let mounted = true;
    void localModelManager.ready.then(() => { if (mounted) refreshModels(); });
    return () => { mounted = false; };
  }, [refreshModels]);

  useEffect(() => localModelManager.subscribe(setLoadingState), []);

  const configuredCloudModels = cloudModels.filter((model) => configuredCloudIds.includes(model.id));
  const availableModels = [
    ...installedModels,
    ...configuredCloudModels.map((model) => ({
      ...model,
      path: '',
      size: 0,
      isLoaded: false,
      isActive: state.activeModel?.id === model.id,
      version: 'cloud',
      source: 'cloud' as const,
      provider: model.provider,
      remoteModel: model.remoteModel,
      capabilities: model.capabilities,
      type: 'language' as const,
      displaySize: 'سحابي',
    })),
  ];

  const getTabData = () => {
    switch (activeTab) {
      case 'installed': return installedModels;
      case 'cloud': return cloudModels;
      case 'available': return availableModels;
    }
  };

  const handleActivateModel = useCallback(async (model: any) => {
    const isCloud = model.source === 'cloud';
    if (isCloud) setActivationOverlay({ name: model.name, progress: 18, message: 'جاري اختبار اتصال مزود النموذج…' });
    try {
      if (isCloud) {
        const configured = await cloudModelService.hasApiKey(model.provider);
        if (!configured) {
          Alert.alert(
            'مفتاح API مطلوب',
            `أضف مفتاح ${cloudModelService.getProviderLabel(model.provider)} أولاً حتى يتمكن التطبيق من الاتصال بالنموذج.`,
            [
              { text: 'لاحقاً', style: 'cancel' },
              { text: 'إعداد المفاتيح', onPress: () => router.push('/cloud-model-settings' as any) },
            ],
          );
          return;
        }
        setActivationOverlay({ name: model.name, progress: 62, message: 'جاري تفعيل النموذج السحابي…' });
        await selectModel(model as LocalModel);
        setActivationOverlay({ name: model.name, progress: 100, message: 'تم تفعيل النموذج بنجاح' });
        setTimeout(() => setActivationOverlay(null), 650);
        Alert.alert('تم التفعيل', `تم ربط ${model.name} بالدردشة السحابية.`);
        return;
      }
      await selectModel(model as LocalModel);
      refreshModels();
      Alert.alert('تم التفعيل', `تم تفعيل نموذج ${model.name} بنجاح`);
    } catch (error) {
      setActivationOverlay(null);
      Alert.alert('خطأ', `فشل تفعيل النموذج: ${String(error)}`);
    }
  }, [refreshModels, router, selectModel]);

  const handleLoadFromFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const projector = result.assets.find((file) => isMultimodalProjectorFile(file.name));
        const modelFile = result.assets.find((file) => !isMultimodalProjectorFile(file.name));
        if (!modelFile) throw new Error('اختر ملف نموذج GGUF رئيسياً. ملف mmproj وحده لا يكفي لتشغيل نموذج الرؤية.');
        await localModelManager.selectModel(modelFile.uri, modelFile.name);
        const importedModel = localModelManager.getState().selectedModel;
        if (!importedModel) throw new Error('تعذر تحديد النموذج المستورد لربط ملف الرؤية.');
        if (projector) await localModelManager.selectProjector(importedModel.id, projector.uri, projector.name);
        refreshModels();
        Alert.alert(
          projector ? 'تم استيراد نموذج الرؤية' : 'تم التحميل',
          projector
            ? `تم استيراد ${modelFile.name} وربط ${projector.name} بنجاح. فعّل النموذج من القائمة لإجراء اختبار صورة.`
            : `تم تحميل نموذج ${modelFile.name} بنجاح. إذا كان نموذج رؤية اختر ملف mmproj المرافق من بطاقة النموذج.`,
        );
      }
    } catch (error) {
      Alert.alert('خطأ في استيراد النموذج', String(error).replace(/^Error:\s*/i, ''));
    }
  }, [refreshModels]);

  const handleLoadProjector = useCallback(async (model: LocalModel) => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled || !result.assets?.length) return;
      const file = result.assets[0];
      await localModelManager.selectProjector(model.id, file.uri, file.name);
      if (model.isActive) {
        await localModelManager.deactivateModel();
        await localModelManager.activateModel(model.id);
      }
      refreshModels();
      Alert.alert('تم ربط Projector', `تم ربط ${file.name} بنموذج ${model.name} فعلياً.`);
    } catch (error) {
      Alert.alert('تعذر ربط Projector', String(error));
    }
  }, [refreshModels]);

  const handleAvailableDownload = useCallback(async (model: any) => {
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
  }, [handleLoadFromFile]);

  const handleUnloadModel = useCallback((model: LocalModel) => {
    Alert.alert(
      'إلغاء تحميل النموذج',
      `سيتم إيقاف أي توليد جارٍ ثم تحرير جلسة النموذج ومواردها من الذاكرة. سيبقى ملف GGUF المحفوظ ولن يُحذف. هل تريد المتابعة؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'إلغاء التحميل',
          style: 'destructive',
          onPress: async () => {
            try {
              await unloadActiveLocalModel({
                // Cancel through ChatController first so the pending turn is marked cancelled,
                // its AbortSignal is closed, and native stop is coordinated with the UI.
                cancelGeneration,
                deactivateModel: () => localModelManager.deactivateModel(),
                // Clear selection only after native context release succeeds.
                clearActiveModel,
              });
              refreshModels();
              Alert.alert('تم إلغاء التحميل', `تم تحرير جلسة ${model.name}. بقي الملف محفوظاً ويمكن تفعيله مجدداً.`);
            } catch (error) {
              refreshModels();
              Alert.alert('تعذر إلغاء التحميل', String(error).replace(/^Error:\\s*/i, ''));
            }
          },
        },
      ],
    );
  }, [cancelGeneration, clearActiveModel, refreshModels]);

  const handleDeleteModel = useCallback((model: LocalModel) => {
    Alert.alert(
      'حذف النموذج',
      `هل تريد حذف ${model.name}؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: async () => {
            await localModelManager.deleteModel(model.id);
            refreshModels();
            Alert.alert('تم الحذف', `تم حذف نموذج ${model.name} بنجاح`);
          },
        },
      ]
    );
  }, [refreshModels]);

  const getModelTypeIcon = (type: string) => {
    switch (type) {
      case 'language': return 'language';
      case 'vision': return 'image';
      case 'audio': return 'headphones';
      default: return 'extension';
    }
  };

  const renderModelItem = ({ item }: { item: any }) => (
    <View
      style={{
        marginHorizontal: 16,
        marginVertical: 8,
        borderRadius: 12,
        overflow: 'hidden',
      }}
    >
      <LinearGradient
        colors={[colors.surface, colors.background]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ padding: 16 }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: '600', marginBottom: 4 }}>
              {item.name}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 12 }}>
              {item.description}
            </Text>
            <Text style={{ color: colors.muted, fontSize: 11, marginTop: 4 }}>
              {item.source === 'cloud' ? `المزود: ${cloudModelService.getProviderLabel(item.provider)}` : `الحجم: ${item.size}`}
            </Text>
          </View>
          <View style={{ marginLeft: 12 }}>
            <MaterialIcons name={getModelTypeIcon(item.type) as any} size={24} color={colors.primary} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', marginTop: 12, gap: 8 }}>
          <TouchableOpacity
            style={{
              flex: 1,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 8,
              backgroundColor: colors.primary,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
            }}
            disabled={Boolean(item.isActive)}
            onPress={() => activeTab === 'available' ? handleAvailableDownload(item) : handleActivateModel(item)}
          >
            {item.isActive ? <MaterialIcons name="check-circle" size={16} color="#FFFFFF" /> : null}
            <Text style={{ color: 'white', textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
              {activeTab === 'available' ? 'تحميل' : item.isActive ? 'النموذج نشط' : 'تفعيل'}
            </Text>
          </TouchableOpacity>
          {activeTab === 'installed' && item.isActive ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`إلغاء تحميل ${item.name} من الذاكرة`}
              style={{
                flex: 1,
                paddingVertical: 8,
                paddingHorizontal: 10,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.error,
                backgroundColor: colors.background,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
              }}
              onPress={() => handleUnloadModel(item as LocalModel)}
            >
              <MaterialIcons name="memory" size={16} color={colors.error} />
              <Text style={{ color: colors.error, textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
                إلغاء التحميل
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={{
              flex: 1,
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 8,
              backgroundColor: colors.error,
            }}
            onPress={() => activeTab === 'installed' ? handleDeleteModel(item) : Linking.openURL(item.downloadUrl || 'https://ai.google.dev/gemma')}
          >
            <Text style={{ color: 'white', textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
              {activeTab === 'installed' ? 'حذف' : 'المصدر'}
            </Text>
          </TouchableOpacity>
        </View>
        {shouldOfferProjectorLink(item.source) ? (
          <>
            <TouchableOpacity
              style={{
                marginTop: 8,
                paddingVertical: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: colors.primary,
                backgroundColor: colors.background,
              }}
              onPress={() => handleLoadProjector(item as LocalModel)}
            >
              <Text style={{ color: colors.primary, textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
                {item.multimodalProjector ? 'تغيير ملف mmproj' : 'ربط ملف mmproj للصور'}
              </Text>
            </TouchableOpacity>
            <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 5, textAlign: 'right' }}>
              أسماء الملفات لا تثبت توافق الرؤية ولا تنفيه؛ اربط الملف الاختياري، وسيُتحقق من دعم النموذج عند التفعيل.
            </Text>
          </>
        ) : null}
      </LinearGradient>
    </View>
  );

  const tabData = getTabData();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <TouchableOpacity
            onPress={() => router.canGoBack() ? router.back() : router.replace('/')}
            accessibilityLabel="العودة إلى الشاشة السابقة"
            style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }}
          >
            <MaterialIcons name="arrow-back" size={22} color={colors.foreground} />
          </TouchableOpacity>
          <Text style={{ color: colors.foreground, fontSize: 24, fontWeight: 'bold' }}>
            النماذج
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => router.push('/cloud-model-settings' as any)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, alignSelf: 'flex-start' }}
        >
          <MaterialIcons name="vpn-key" size={16} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>إدارة مفاتيح النماذج السحابية</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => router.push('/local-server' as any)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, alignSelf: 'flex-start' }}
        >
          <MaterialIcons name="router" size={16} color="#7C4DFF" />
          <Text style={{ color: '#7C4DFF', fontSize: 13, fontWeight: '700' }}>تشغيل النموذج كخادم محلي</Text>
        </TouchableOpacity>
      </View>

      <ModelLoadingModal
        state={loadingState}
        visible={Boolean(activationOverlay) || undefined}
        progress={activationOverlay?.progress}
        message={activationOverlay?.message}
        modelName={activationOverlay?.name}
      />

      {/* Tabs */}
      <View style={{ flexDirection: 'row', paddingHorizontal: 16, marginBottom: 12, gap: 8 }}>
        {(['installed', 'cloud', 'available'] as const).map((tab) => (
          <TouchableOpacity
            key={tab}
            onPress={() => setActiveTab(tab)}
            style={{
              paddingVertical: 8,
              paddingHorizontal: 16,
              borderRadius: 20,
              backgroundColor: activeTab === tab ? colors.primary : colors.surface,
            }}
          >
            <Text
              style={{
                color: activeTab === tab ? 'white' : colors.foreground,
                fontWeight: activeTab === tab ? '600' : '400',
              }}
            >
              {tab === 'installed' && 'المحلية'}
              {tab === 'cloud' && 'السحابية'}
              {tab === 'available' && 'المتاحة'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Models List */}
      <FlatList
        data={tabData}
        renderItem={renderModelItem}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 }}>
            <MaterialIcons name="cloud-off" size={48} color={colors.muted} />
            <Text style={{ color: colors.muted, marginTop: 12, textAlign: 'center' }}>
              لا توجد نماذج في هذه الفئة
            </Text>
          </View>
        }
      />

      {/* Add Model Button */}
      <TouchableOpacity
        style={{
          position: 'absolute',
          bottom: 24 + insets.bottom,
          right: 16,
          width: 56,
          height: 56,
          borderRadius: 28,
          backgroundColor: colors.primary,
          justifyContent: 'center',
          alignItems: 'center',
        }}
        onPress={handleLoadFromFile}
      >
        <MaterialIcons name="add" size={28} color="white" />
      </TouchableOpacity>
    </View>
  );
}
