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
import { localModelManager } from '@/lib/local-model-manager';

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
  const [nCtx, setNCtx] = useState(DEFAULT_MODEL_SETTINGS.nCtx);
  const [nGpuLayers, setNGpuLayers] = useState(DEFAULT_MODEL_SETTINGS.nGpuLayers);
  const [localGenerationTimeoutSeconds, setLocalGenerationTimeoutSeconds] = useState(DEFAULT_MODEL_SETTINGS.localGenerationTimeoutSeconds);
  const [attachmentTimeoutSeconds, setAttachmentTimeoutSeconds] = useState(DEFAULT_MODEL_SETTINGS.attachmentTimeoutSeconds);
  const [contextPreparationTimeoutSeconds, setContextPreparationTimeoutSeconds] = useState(DEFAULT_MODEL_SETTINGS.contextPreparationTimeoutSeconds);
  const [deviceMemory, setDeviceMemory] = useState<{ totalBytes?: number; usedBytes?: number; cpuUsage?: number | null; temperatureC?: number | null } | null>(null);
  const [activeRuntimeProfile, setActiveRuntimeProfile] = useState<{ n_ctx: number; n_batch: number; n_ubatch: number; n_gpu_layers: number } | null>(null);

  // تحميل إعدادات النموذج وقراءة آخر ملف تهيئة نجح مع llama.rn.
  useEffect(() => {
    setActiveRuntimeProfile(localModelManager.getActiveRuntimeProfile());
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
        setNCtx(settings.nCtx); setNGpuLayers(settings.nGpuLayers);
        setLocalGenerationTimeoutSeconds(settings.localGenerationTimeoutSeconds);
        setAttachmentTimeoutSeconds(settings.attachmentTimeoutSeconds);
        setContextPreparationTimeoutSeconds(settings.contextPreparationTimeoutSeconds);
      }
      setIsLoading(false);
    };
    loadSettings();
  }, [state.activeModel?.id, state.modelSettings]);

  useEffect(() => {
    let alive = true;
    const read = async () => { try { const telemetry = await (await import('gassar-device-telemetry')).getDeviceTelemetry(); if (alive) setDeviceMemory({ totalBytes: telemetry?.memory?.totalBytes ?? undefined, usedBytes: telemetry?.memory?.usedBytes ?? undefined, cpuUsage: telemetry?.cpuUsage ?? null, temperatureC: telemetry?.temperatureC ?? null }); } catch { if (alive) setDeviceMemory(null); } };
    void read(); const timer = setInterval(() => { void read(); }, 5000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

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
      nPredict, nCtx, nGpuLayers, localGenerationTimeoutSeconds, attachmentTimeoutSeconds, contextPreparationTimeoutSeconds,
    };

    try {
      await updateModelSettings(settings);
      Alert.alert('تم الحفظ', 'تم حفظ إعدادات النموذج بنجاح!');
    } catch {
      Alert.alert('خطأ', 'فشل في حفظ الإعدادات');
    }
  }, [updateModelSettings, state.activeModel?.id, systemInstructions, temperature, topK, topP, minP, xtcThreshold, xtcProbability, typicalP, penaltyRepeat, penaltyLastN, nPredict, nCtx, nGpuLayers, localGenerationTimeoutSeconds, attachmentTimeoutSeconds, contextPreparationTimeoutSeconds]);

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
        {Boolean(activeModel && activeModel.source !== 'cloud' && activeModel.source !== 'mock') && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.muted }]}>مراقبة موارد الجهاز الحية</Text>
            <Text style={[styles.sectionDescription, { color: colors.muted }]}>
              {deviceMemory?.totalBytes && deviceMemory.usedBytes != null ? `RAM الجهاز: ${(deviceMemory.usedBytes / 1073741824).toFixed(2)} / ${(deviceMemory.totalBytes / 1073741824).toFixed(2)} GB مستخدمة (${Math.round(deviceMemory.usedBytes / deviceMemory.totalBytes * 100)}%)، والمتاح تقريباً ${((deviceMemory.totalBytes - deviceMemory.usedBytes) / 1073741824).toFixed(2)} GB (${Math.round((deviceMemory.totalBytes - deviceMemory.usedBytes) / deviceMemory.totalBytes * 100)}%). هذه قراءة للجهاز ككل وليست ذاكرة التطبيق وحده.` : 'قياس RAM الحي غير متاح حالياً من Android أو من إصدار التطبيق الحالي.'}
            </Text>
            <Text style={[styles.sectionDescription, { color: colors.muted }]}>GPU: لا توفر واجهة Android الحالية قياساً موحداً موثوقاً للذاكرة المتاحة لكل معالجات الرسوميات؛ لذلك لن نعرض نسبة GPU مختلقة. توافق الطبقات سيُتحقق منه عند تهيئة llama.cpp.</Text>
            <Text style={[styles.sectionDescription, { color: colors.muted }]}>استخدام CPU الحالي: {deviceMemory?.cpuUsage == null ? 'غير متاح' : `${Math.round(deviceMemory.cpuUsage * 100)}%`} · حرارة المعالج: {deviceMemory?.temperatureC == null ? 'غير متاحة' : `${deviceMemory.temperatureC}°C`}. قد يحجب Android هذه القياسات أو يحدّثها على مستوى الجهاز كله.</Text>
            <Text style={[styles.sectionDescription, { color: colors.muted }]}>النموذج: {(activeModel?.size ?? 0) / 1073741824 > 0 ? ((activeModel?.size ?? 0) / 1073741824).toFixed(2) + ' GB على التخزين' : 'الحجم غير متاح'}. لا يكفي حجم الملف وحده لحساب احتياج KV Cache أو نسبة الذاكرة المطلوبة بدقة؛ تعتمد النتيجة على بنية النموذج ونوع KV. لذلك توافق القيم اليدوية يظل غير مؤكد حتى نجاح تهيئة المحرك.</Text>
            <Text style={[styles.sectionDescription, { color: colors.muted }]}>الإعداد الحالي: سياق {nCtx < 0 ? 'تلقائي (ميزانية نص 1536)' : nCtx} رمز · طبقات GPU {nGpuLayers < 0 ? 'تلقائي' : nGpuLayers === 0 ? 'CPU فقط' : nGpuLayers} · سقف الرد {nPredict} رمز. ستُطبق تغييرات السياق والطبقات بعد إعادة التهيئة.</Text>
          </View>
        )}
        {Boolean(activeModel && activeModel.source !== 'cloud' && activeModel.source !== 'mock') && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.muted }]}>موارد التشغيل المحلي</Text>
          <Text style={[styles.sectionDescription, { color: colors.muted }]}>هذه القيم تُطبق عند تفعيل النموذج أو إعادة تهيئته. زيادة السياق والطبقات والرموز قد ترفع استهلاك الذاكرة والحرارة وتبطئ الجهاز أو تسبب فشل التحميل.</Text>
          <View style={{ marginTop: 8, padding: 10, borderRadius: 8, backgroundColor: colors.surface }}>
            <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: '600' }}>آخر إعداد تهيئة نجح مع المحرك</Text>
            {activeRuntimeProfile ? (
              <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4 }}>
                السياق: {activeRuntimeProfile.n_ctx} · GPU layers المرسلة: {activeRuntimeProfile.n_gpu_layers} · batch: {activeRuntimeProfile.n_batch} · micro-batch: {activeRuntimeProfile.n_ubatch}
              </Text>
            ) : (
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 4 }}>لا توجد جلسة GGUF نشطة حالياً.</Text>
            )}
            <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4 }}>
              نجاح التهيئة يؤكد قبول إنشاء الجلسة بهذه القيم، لكنه لا يثبت عدد الطبقات المنفذ فعلياً على GPU؛ إصدار llama.rn الحالي لا يعرض هذا القياس للتطبيق.
            </Text>
          </View>
          <IntegerInput label="حجم سياق المحادثة (n_ctx)" description="-1 يختار السياق تلقائياً حسب موارد الجهاز؛ القيم من 512 إلى 32768 تحدد حجماً يدوياً. السياق الأكبر يحتفظ بتاريخ أطول لكنه يزيد ذاكرة KV وقد يفشل إذا تجاوز ذاكرة الجهاز أو حد تدريب النموذج." value={nCtx} onValueChange={setNCtx} min={-1} max={32768} />
          <IntegerInput label="طبقات GPU (-1 تلقائي، 0 CPU فقط)" description="عدد طبقات النموذج المراد نقلها إلى GPU. الزيادة قد تسرّع التوليد لكنها تستهلك ذاكرة GPU وقد تسبب فشل التهيئة؛ القيمة -1 تترك الاختيار التلقائي المحافظ." value={nGpuLayers} onValueChange={setNGpuLayers} min={-1} max={99} />
          <IntegerInput label="مهلة التوليد المحلي بالثواني" description="أقصى مدة انتظار للتوليد قبل إلغاء الطلب تلقائياً. رفعها يمنع قطع التفكير البطيء لكنه قد يترك طلباً متعثراً مدة أطول؛ الإيقاف اليدوي يبقى متاحاً." value={localGenerationTimeoutSeconds} onValueChange={setLocalGenerationTimeoutSeconds} min={30} max={3600} />
          <IntegerInput label="مهلة تجهيز المرفقات بالثواني" description="الحد الأقصى المخصص لقراءة المرفقات وتحويلها قبل الاستدلال. القيمة الأعلى تناسب الملفات الكبيرة لكنها تطيل انتظار المستخدم." value={attachmentTimeoutSeconds} onValueChange={setAttachmentTimeoutSeconds} min={30} max={1800} />
          <IntegerInput label="مهلة تجهيز سياق المحادثة بالثواني" description="الوقت المسموح لبناء الرسائل والتاريخ قبل إرسالها إلى النموذج. الزيادة تساعد السجلات الطويلة لكنها قد تخفي بطء تجهيز السياق." value={contextPreparationTimeoutSeconds} onValueChange={setContextPreparationTimeoutSeconds} min={30} max={1800} />
        </View>
        )}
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
            تحدد شخصية النموذج وأسلوب الإجابة والقيود المطلوبة. التعليمات الطويلة تستهلك جزءاً من سياق المحادثة المتاح وقد تقلل مساحة تاريخ الحوار.
          </Text>
        </View>

        {/* Temperature Section */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: isDark ? '#9AA0A6' : '#5F6368' }]}>
            معاملات الإخراج
          </Text>

          <SliderInput
            label="TEMPERATURE"
            description="يتحكم في تنوع اختيار الكلمات. القيم المنخفضة أكثر ثباتاً، والمرتفعة أكثر تنوعاً وقد تزيد التشتت أو الأخطاء؛ ليس مقياساً لجودة النموذج."
            value={temperature}
            onValueChange={setTemperature}
            min={0}
            max={2}
            step={0.01}
          />

          <SliderInput
            label="TOP P"
            description="يحصر الاختيار في مجموعة احتمالات تراكمية. خفضه يجعل الإجابات أكثر تحفظاً، ورفعه يسمح بتنوع أكبر؛ التغيير الشديد قد يضعف الدقة."
            value={topP}
            onValueChange={setTopP}
            min={0}
            max={1}
            step={0.01}
          />

          <IntegerInput
            label="TOP K"
            disabled={activeModel?.source === 'cloud'}
            description="يحدد عدد الرموز المرشحة قبل الاختيار. قيمة صغيرة تقلل التنوع، والكبيرة قد تزيد التنوع وكلفة المعالجة؛ يعتمد دعمه على محرك النموذج."
            value={topK}
            onValueChange={setTopK}
            min={1}
            max={100}
          />

          <SliderInput
            label="MIN P"
            disabled={activeModel?.source === 'cloud'}
            description="يستبعد الرموز ذات الاحتمال المنخفض مقارنة بأفضل رمز. القيم العالية قد تقطع خيارات مفيدة وتسبب إجابات جامدة."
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
            description="مرشح بديل لتشكيل توزيع الاحتمالات. قد يتعارض أثره مع مرشحات أخرى؛ اتركه قريباً من الافتراضي إذا لم تكن تختبر سلوكاً محدداً."
            value={typicalP}
            onValueChange={setTypicalP}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="XTC THRESHOLD"
            disabled={activeModel?.source === 'cloud'}
            description="عتبة مرشح XTC لاستبعاد بعض الرموز المتكررة/المهيمنة. تغييره قد يجعل النص غير متوقع؛ لا يعمل وحده دون احتمال XTC أكبر من صفر."
            value={xtcThreshold}
            onValueChange={setXtcThreshold}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="XTC PROBABILITY"
            disabled={activeModel?.source === 'cloud'}
            description="احتمال تشغيل مرشح XTC في كل خطوة. الصفر يعطله؛ رفعه يزيد تدخل المرشح وقد يضر اتساق الإجابة."
            value={xtcProbability}
            onValueChange={setXtcProbability}
            min={0}
            max={1}
            step={0.01}
          />

          <SliderInput
            label="PENALTY REPEAT"
            disabled={activeModel?.source === 'cloud'}
            description="تقلل تكرار الرموز السابقة. القيمة العالية جداً قد تمنع تكرار كلمات ضرورية أو تضعف المصطلحات المتخصصة."
            value={penaltyRepeat}
            onValueChange={setPenaltyRepeat}
            min={0}
            max={2}
            step={0.01}
          />

          <IntegerInput
            label="PENALTY LAST_N"
            disabled={activeModel?.source === 'cloud'}
            description="حجم نافذة التكرار. النافذة الكبيرة تقلل التكرار بعيد المدى لكنها تزيد الحساب وقد تؤثر في الصياغة."
            value={penaltyLastN}
            onValueChange={setPenaltyLastN}
            min={1}
            max={500}
          />

          <IntegerInput
            label="N PREDICT"
            description="الحد الأعلى لطول الإجابة، وليس ضماناً لعدد الرموز الفعلي. زيادته تطيل الرد وتزيد وقت التوليد والذاكرة؛ يجب أن يترك n_ctx مساحة كافية لرسالتك وتاريخ المحادثة، وإلا خفّضه أو زد السياق."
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
