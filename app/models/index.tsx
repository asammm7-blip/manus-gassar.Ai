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
import { useChatContext } from '@/lib/chat-context';

type TabType = 'installed' | 'cloud' | 'available';

export default function ModelsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, selectModel } = useChatContext();
  const [activeTab, setActiveTab] = useState<TabType>('installed');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const isDark = colors.background === '#0D0D1A';

  const installedModels: any[] = [];
  const cloudModels: any[] = [];
  const availableModels: any[] = [];

  const getTabData = () => {
    switch (activeTab) {
      case 'installed': return installedModels;
      case 'cloud': return cloudModels;
      case 'available': return availableModels;
    }
  };

  const handleActivateModel = useCallback((model: any) => {
    if (state.activeModel && model.id === state.activeModel.id) {
      Alert.alert('تم التفعيل', `تم تفعيل نموذج ${model.name} بنجاح`);
    }
  }, [state.activeModel]);

  const handleLoadFromFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const file = result.assets[0];
        Alert.alert('تم التحميل', `تم تحميل نموذج ${file.name} بنجاح!`);
      }
    } catch (error) {
      Alert.alert('خطأ', 'فشل في تحميل الملف. يرجى المحاولة مرة أخرى.');
    }
  }, []);

  const handleSimulateDownload = useCallback(async (model: any) => {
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

  const handleDeleteModel = useCallback((model: any) => {
    Alert.alert(
      'حذف النموذج',
      `هل تريد حذف ${model.name}؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => {
            Alert.alert('تم الحذف', `تم حذف نموذج ${model.name} بنجاح`);
          },
        },
      ]
    );
  }, []);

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
              الحجم: {item.size}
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
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: colors.primary,
            }}
            onPress={() => handleActivateModel(item)}
          >
            <Text style={{ color: 'white', textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
              تفعيل
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              flex: 1,
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderRadius: 8,
              backgroundColor: colors.error,
            }}
            onPress={() => handleDeleteModel(item)}
          >
            <Text style={{ color: 'white', textAlign: 'center', fontWeight: '600', fontSize: 12 }}>
              حذف
            </Text>
          </TouchableOpacity>
        </View>
      </LinearGradient>
    </View>
  );

  const tabData = getTabData();

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      {/* Header */}
      <View style={{ paddingHorizontal: 16, paddingVertical: 12 }}>
        <Text style={{ color: colors.foreground, fontSize: 24, fontWeight: 'bold' }}>
          النماذج
        </Text>
      </View>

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
              {tab === 'installed' && 'المثبتة'}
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
