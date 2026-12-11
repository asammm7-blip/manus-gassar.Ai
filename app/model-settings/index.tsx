import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/use-colors';
import { useChatContext, ModelSettings } from '@/lib/chat-context';
import { DEFAULT_MODEL_SETTINGS } from '@/src/chat/chat-data';

export default function ModelSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { state, updateModelSettings } = useChatContext();
  const isDark = colors.background === '#0D0D1A';

  const activeModel = state.activeModel;
  const [isLoading, setIsLoading] = useState(true);

  // Model parameters state
  const [systemInstructions, setSystemInstructions] = useState(DEFAULT_MODEL_SETTINGS.systemInstructions);
  const [temperature, setTemperature] = useState(DEFAULT_MODEL_SETTINGS.temperature);
  const [topK, setTopK] = useState(DEFAULT_MODEL_SETTINGS.topK);
  const [topP, setTopP] = useState(DEFAULT_MODEL_SETTINGS.topP);
  const [minP, setMinP] = useState(DEFAULT_MODEL_SETTINGS.minP);
  const [xtcThreshold, setXtcThreshold] = useState(DEFAULT_MODEL_SETTINGS.xtcThreshold);
  const [xtcProbability, setXtcProbability] = useState(DEFAULT_MODEL_SETTINGS.xtcProbability);
  const [typicalP, setTypicalP] = useState(DEFAULT_MODEL_SETTINGS.typicalP);
  const [penaltyRepeat, setPenaltyRepeat] = useState(DEFAULT_MODEL_SETTINGS.penaltyRepeat);
  const [penaltyLastN, setPenaltyLastN] = useState(DEFAULT_MODEL_SETTINGS.penaltyLastN);
  const [nPredict, setNPredict] = useState(DEFAULT_MODEL_SETTINGS.nPredict);

  // تحميل إعدادات النموذج عند فتح الشاشة
  useEffect(() => {
    const loadSettings = async () => {
      if (state.activeModel?.id) {
        const settings = state.modelSettings;
        setSystemInstructions(settings.systemInstructions);
        setTemperature(settings.temperature);
        setTopK(settings.topK);
        setTopP(settings.topP);
        setMinP(settings.minP);
        setXtcThreshold(settings.xtcThreshold);
        setXtcProbability(settings.xtcProbability);
        setTypicalP(settings.typicalP);
        setPenaltyRepeat(settings.penaltyRepeat);
        setPenaltyLastN(settings.penaltyLastN);
        setNPredict(settings.nPredict);
      }
      setIsLoading(false);
    };
    loadSettings();
  }, [state.activeModel?.id, state.modelSettings]);

  const handleSave = useCallback(async () => {
    if (!state.activeModel?.id) return;
    
    const settings: ModelSettings = {
      systemInstructions,
      temperature,
      topK,
      topP,
      minP,
      xtcThreshold,
      xtcProbability,
      typicalP,
      penaltyRepeat,
      penaltyLastN,
      nPredict,
    };

    try {
      await updateModelSettings(settings);
      Alert.alert('تم الحفظ', 'تم حفظ إعدادات النموذج بنجاح!');
    } catch {
      Alert.alert('خطأ', 'فشل في حفظ الإعدادات');
    }
  }, [updateModelSettings, state.activeModel?.id, systemInstructions, temperature, topK, topP, minP, xtcThreshold, xtcProbability, typicalP, penaltyRepeat, penaltyLastN, nPredict]);

  const handleReset = useCallback(async () => {
    Alert.alert(
      'إعادة تعيين',
      'هل تريد إعادة تعيين الإعدادات إلى القيم الافتراضية؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'إعادة تعيين',
          style: 'destructive',
          onPress: async () => {
            if (!state.activeModel?.id) return;
            try { await updateModelSettings({ ...DEFAULT_MODEL_SETTINGS }); }
            catch { Alert.alert('خطأ', 'تعذر حفظ الإعدادات الافتراضية'); return; }
            Alert.alert('تم', 'تمت إعادة تعيين الإعدادات');
          },
        },
      ]
    );
  }, [state.activeModel?.id, updateModelSettings]);

  const SliderInput = ({
    label,
    description,
    value,
    onValueChange,
    min = 0,
    max = 1,
    step = 0.01,
    disabled = false,
  }: {
    label: string;
    description: string;
    value: number;
    onValueChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    disabled?: boolean;
  }) => (
    <View style={[styles.parameterRow, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}>
      <View style={styles.parameterHeader}>
        <Text style={[styles.parameterLabel, { color: isDark ? '#E8EAED' : '#202124' }]}>
          {label}
        </Text>
        <Text style={[styles.parameterDescription, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
          {description}
        </Text>
      </View>
      <View style={styles.parameterControl}>
        <View style={[styles.sliderContainer, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4' }]}>
          <View
            style={[
              styles.sliderFill,
              {
                width: `${((value - min) / (max - min)) * 100}%`,
                backgroundColor: '#4285F4',
              },
            ]}
          />
        </View>
        <TextInput
          style={[styles.valueInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#2D2D44' : '#DADCE0' }]}
          value={value.toFixed(2)}
          editable={!disabled}
          onChangeText={(text) => {
            const num = parseFloat(text);
            if (!isNaN(num) && num >= min && num <= max) {
              onValueChange(num);
            }
          }}
          keyboardType="decimal-pad"
          maxLength={6}
        />
      </View>
    </View>
  );

  const IntegerInput = ({
    label,
    description,
    value,
    onValueChange,
    min = 0,
    max = 1000,
    disabled = false,
  }: {
    label: string;
    description: string;
    value: number;
    onValueChange: (value: number) => void;
    min?: number;
    max?: number;
    disabled?: boolean;
  }) => (
    <View style={[styles.parameterRow, { borderBottomColor: isDark ? '#2D2D44' : '#F1F3F4' }]}>
      <View style={styles.parameterHeader}>
        <Text style={[styles.parameterLabel, { color: isDark ? '#E8EAED' : '#202124' }]}>
          {label}
        </Text>
        <Text style={[styles.parameterDescription, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
          {description}
        </Text>
      </View>
      <TextInput
        style={[styles.intInput, { color: isDark ? '#E8EAED' : '#202124', borderColor: isDark ? '#2D2D44' : '#DADCE0' }]}
        value={value.toString()}
        editable={!disabled}
        onChangeText={(text) => {
          const num = parseInt(text);
          if (!isNaN(num) && num >= min && num <= max) {
            onValueChange(num);
          }
        }}
        keyboardType="number-pad"
        maxLength={5}
      />
    </View>
  );

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: isDark ? '#0D0D1A' : '#F8F9FA' }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#4285F4" />
          <Text style={[styles.loadingText, { color: isDark ? '#E8EAED' : '#202124' }]}>
            جاري تحميل الإعدادات...
          </Text>
        </View>
      </View>
    );
  }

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
          <Text style={styles.headerTitle}>ضبط النموذج</Text>
          <Text style={styles.headerSubtitle}>{activeModel?.name || 'النموذج المختار'}</Text>
        </View>
        <TouchableOpacity
          style={[styles.resetButton, { backgroundColor: 'rgba(255,255,255,0.2)' }]}
          onPress={handleReset}
          activeOpacity={0.7}
        >
          <MaterialIcons name="refresh" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* System Instructions */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            تعليمات النظام
          </Text>
          <View style={[styles.textAreaContainer, { backgroundColor: isDark ? '#1A1A2E' : '#FFFFFF', borderColor: isDark ? '#2D2D44' : '#DADCE0' }]}>
            <TextInput
              style={[styles.textArea, { color: isDark ? '#E8EAED' : '#202124' }]}
              placeholder="أدخل تعليمات النظام..."
              placeholderTextColor={isDark ? '#9AA0A6' : '#5F6368'}
              value={systemInstructions}
              onChangeText={setSystemInstructions}
              multiline
              numberOfLines={4}
              textAlign="right"
            />
          </View>
          <Text style={[styles.sectionDescription, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            هذه التعليمات تحدد سلوك النموذج وطريقة استجابته للأسئلة
          </Text>
        </View>

        {/* Temperature Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            معاملات الإخراج
          </Text>

          <SliderInput
            label="TEMPERATURE"
            description="التحكم في عشوائية الإجابات (0=حتمي، 1=عشوائي)"
            value={temperature}
            onValueChange={setTemperature}
            min={0}
            max={2}
            step={0.01}
          />

          <SliderInput
            label="TOP P"
            description="اختيار من أعلى الاحتمالات المتراكمة"
            value={topP}
            onValueChange={setTopP}
            min={0}
            max={1}
            step={0.01}
          />

          <IntegerInput
            label="TOP K"
            disabled={activeModel?.source === 'cloud'}
            description="عدد الخيارات الأفضل المراعاة"
            value={topK}
            onValueChange={setTopK}
            min={1}
            max={100}
          />

          <SliderInput
            label="MIN P"
            disabled={activeModel?.source === 'cloud'}
            description="الحد الأدنى لاحتمال الرمز بالنسبة للأعلى"
            value={minP}
            onValueChange={setMinP}
            min={0}
            max={1}
            step={0.01}
          />
        </View>

        {/* Advanced Parameters */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            معاملات متقدمة
          </Text>
          <Text style={{ color: colors.muted }}>تُطبق هذه المعاملات في llama.rn للنماذج المحلية؛ مزودات السحابة لا تستخدمها.</Text>

          <SliderInput
            label="TYPICAL P"
            disabled={activeModel?.source === 'cloud'}
            description="التنوع النموذجي للإجابات"
            value={typicalP}
            onValueChange={setTypicalP}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="XTC THRESHOLD"
            disabled={activeModel?.source === 'cloud'}
            description="حد التنويع المتقاطع"
            value={xtcThreshold}
            onValueChange={setXtcThreshold}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="XTC PROBABILITY"
            disabled={activeModel?.source === 'cloud'}
            description="احتمال تطبيق مرشح XTC؛ صفر يعطله"
            value={xtcProbability}
            onValueChange={setXtcProbability}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="PENALTY REPEAT"
            disabled={activeModel?.source === 'cloud'}
            description="عقوبة تكرار الكلمات"
            value={penaltyRepeat}
            onValueChange={setPenaltyRepeat}
            min={0}
            max={2}
            step={0.01}
          />

          <IntegerInput
            label="PENALTY LAST_N"
            disabled={activeModel?.source === 'cloud'}
            description="عدد الرموز الأخيرة المراعاة للعقوبة"
            value={penaltyLastN}
            onValueChange={setPenaltyLastN}
            min={1}
            max={500}
          />

          <IntegerInput
            label="N PREDICT"
            description="عدد الرموز المتنبأ بها"
            value={nPredict}
            onValueChange={setNPredict}
            min={1}
            max={32768}
          />
        </View>

        {/* Action Buttons */}
        <View style={styles.actionSection}>
          <TouchableOpacity
            style={[styles.saveButton, { backgroundColor: '#4285F4' }]}
            onPress={handleSave}
            activeOpacity={0.8}
          >
            <MaterialIcons name="check" size={20} color="#FFFFFF" />
            <Text style={styles.saveButtonText}>حفظ الإعدادات</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.resetActionButton, { backgroundColor: isDark ? '#2D2D44' : '#F1F3F4', borderColor: isDark ? '#3D3D54' : '#E8EAED' }]}
            onPress={handleReset}
            activeOpacity={0.7}
          >
            <MaterialIcons name="refresh" size={20} color={isDark ? '#9AA0A6' : '#5F6368'} />
            <Text style={[styles.resetButtonText, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>إعادة تعيين</Text>
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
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
  resetButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F3F4',
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  sectionDescription: {
    fontSize: 12,
    marginTop: 8,
    lineHeight: 18,
  },
  textAreaContainer: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
    marginBottom: 8,
  },
  textArea: {
    padding: 12,
    fontSize: 14,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  parameterRow: {
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  parameterHeader: {
    marginBottom: 10,
  },
  parameterLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  parameterDescription: {
    fontSize: 12,
    lineHeight: 16,
  },
  parameterControl: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sliderContainer: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  sliderFill: {
    height: '100%',
    borderRadius: 3,
  },
  valueInput: {
    width: 60,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
    textAlign: 'center',
  },
  intInput: {
    width: 80,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    textAlign: 'center',
  },
  actionSection: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 10,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 24,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  resetActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 1,
  },
  resetButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  loadingText: {
    fontSize: 16,
    fontWeight: '500',
  },
});
