import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { cloudModelService } from '@/lib/cloud-model-service';
import { getDisplayModelName } from '@/src/ml/model-safety';
import { localModelManager, type LocalModel } from '@/lib/local-model-manager';
import { MOCK_MODEL } from '@/lib/mock-model-service';

type DropdownModel = LocalModel;

interface ModelDropdownProps {
  visible: boolean;
  activeModel: LocalModel | null;
  width?: number;
  onClose: () => void;
  onSelect: (model: DropdownModel) => Promise<void>;
}

export function ModelDropdown({ visible, activeModel, width = 190, onClose, onSelect }: ModelDropdownProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const isDark = colors.background === '#0D0D1A';
  const [localModels, setLocalModels] = useState<LocalModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectingModel, setSelectingModel] = useState(false);
  const cloudModels = useMemo(() => cloudModelService.getAvailableModels(), []);

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    setLoading(true);
    void localModelManager.ready.then(() => {
      if (mounted) {
        setLocalModels(localModelManager.getAvailableModels());
        setLoading(false);
      }
    });
    return () => { mounted = false; };
  }, [visible]);

  const cloudAsLocal = (model: typeof cloudModels[number]): LocalModel => ({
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
      audioInput: model.capabilities.audioInput,
      videoInput: model.capabilities.videoInput,
    },
  });

  const choose = async (model: LocalModel) => {
    if (selectingModel) return;
    setSelectingModel(true);
    onClose();
    try {
      await onSelect(model);
    } catch {
      // تظهر رسالة الخطأ في طبقة التفعيل، وتبقى القائمة متاحة للمحاولة مجدداً.
    } finally {
      setSelectingModel(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={StyleSheet.absoluteFill} onPress={selectingModel ? undefined : onClose} />
        <View style={[styles.sheet, { width, marginBottom: insets.bottom + 8, paddingBottom: 12, backgroundColor: isDark ? '#111C31' : '#FFFFFF' }]}> 
          <View style={styles.handle} />
          <View style={styles.header}>
            <View>
              <Text style={[styles.title, { color: isDark ? '#F4F7FF' : '#17233B' }]}>اختر النموذج</Text>
              <Text style={[styles.subtitle, { color: isDark ? '#A7B5CC' : '#687076' }]}>النماذج المتاحة على جهازك وحسابك</Text>
            </View>
            <TouchableOpacity onPress={selectingModel ? undefined : onClose} style={styles.closeButton} accessibilityLabel="إغلاق قائمة النماذج" disabled={selectingModel}>
              <MaterialIcons name="close" size={20} color={isDark ? '#F4F7FF' : '#17233B'} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {loading && <ActivityIndicator color="#4285F4" style={styles.loader} />}
            <ModelRow key={MOCK_MODEL.id} model={MOCK_MODEL} active={activeModel?.id === MOCK_MODEL.id} isDark={isDark} mock onPress={() => void choose(MOCK_MODEL)} disabled={selectingModel} />
            {localModels.map((model) => (
              <ModelRow key={model.id} model={{ ...model, name: getDisplayModelName(model.name) }} active={activeModel?.id === model.id} isDark={isDark} onPress={() => void choose(model)} disabled={selectingModel} />
            ))}
            {cloudModels.map((model) => {
              const cloud = cloudAsLocal(model);
              return <ModelRow key={cloud.id} model={cloud} active={activeModel?.id === cloud.id} isDark={isDark} cloud onPress={() => void choose(cloud)} disabled={selectingModel} />;
            })}
            {!loading && localModels.length === 0 && cloudModels.length === 0 && (
              <View style={styles.empty}>
                <MaterialIcons name="memory" size={30} color={isDark ? '#A7B5CC' : '#8A97AA'} />
                <Text style={[styles.emptyText, { color: isDark ? '#A7B5CC' : '#687076' }]}>لا توجد نماذج متاحة حالياً</Text>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function ModelRow({ model, active, isDark, cloud, mock, onPress, disabled }: { model: LocalModel; active: boolean; isDark: boolean; cloud?: boolean; mock?: boolean; onPress: () => void; disabled?: boolean }) {
  return (
    <TouchableOpacity disabled={disabled} style={[styles.row, { backgroundColor: active ? (isDark ? '#1C355B' : '#EEF4FF') : (isDark ? '#17243A' : '#F8FAFC'), borderColor: active ? '#4285F4' : (isDark ? '#2A3B5D' : '#E6ECF5'), opacity: disabled ? 0.65 : 1 }]} onPress={onPress} activeOpacity={0.75}>
      <View style={[styles.icon, { backgroundColor: cloud ? '#F0E9FF' : mock ? '#E8F8F1' : '#E8F0FE' }] }>
        <MaterialIcons name={cloud ? 'cloud' : mock ? 'science' : 'memory'} size={19} color={cloud ? '#7C4DFF' : mock ? '#0F9D58' : '#4285F4'} />
      </View>
      <View style={styles.rowContent}>
        <Text style={[styles.modelName, { color: isDark ? '#F4F7FF' : '#17233B' }]} numberOfLines={1}>{model.name}</Text>
        <Text style={[styles.modelDescription, { color: isDark ? '#A7B5CC' : '#687076' }]} numberOfLines={1}>{cloud || mock ? model.description : `${model.description} · ${(model.size / 1024 / 1024 / 1024).toFixed(2)} GB`}</Text>
      </View>
      {active && <MaterialIcons name="check-circle" size={22} color="#4285F4" />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(9,18,35,0.3)' },
  sheet: { maxWidth: '92%', maxHeight: '68%', borderRadius: 26, paddingTop: 10, paddingHorizontal: 14, shadowColor: '#15233B', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.18, shadowRadius: 18, elevation: 12 },
  handle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: '#AEBACC', marginBottom: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  subtitle: { fontSize: 12, marginTop: 3 },
  closeButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(120,140,180,0.12)', alignItems: 'center', justifyContent: 'center' },
  list: { flexGrow: 0 },
  listContent: { gap: 9, paddingBottom: 4 },
  loader: { marginVertical: 18 },
  row: { minHeight: 64, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, flexDirection: 'row', alignItems: 'center', gap: 11 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  rowContent: { flex: 1 },
  modelName: { fontSize: 14, fontWeight: '800', textAlign: 'right' },
  modelDescription: { fontSize: 11, marginTop: 4, textAlign: 'right' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 28 },
  emptyText: { fontSize: 13, fontWeight: '600' },
});
