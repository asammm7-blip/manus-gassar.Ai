import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScreenContainer } from "@/components/screen-container";
import { useColors } from "@/hooks/use-colors";
import { localModelManager } from "@/lib/local-model-manager";
import {
  DEFAULT_LOCAL_SERVER_PORT,
  localModelServer,
  type LocalServerState,
} from "@/lib/local-model-server";
import {
  canShowServerOverlay,
  getLocalServerNotificationPermission,
  openLocalServerNotificationSettings,
  openServerOverlaySettings,
  requestLocalServerNotificationPermission,
} from "@/lib/local-server-notifications";

const blue = "#4285F4";
const purple = "#7C4DFF";
const green = "#34A853";
const red = "#EA4335";

export default function LocalServerScreen() {
  const colors = useColors();
  const router = useRouter();
  const [serverState, setServerState] = useState<LocalServerState>(
    localModelServer.getState(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPort, setSettingsPort] = useState(
    String(localModelServer.getSettings().port || DEFAULT_LOCAL_SERVER_PORT),
  );
  const [requireAuth, setRequireAuth] = useState(
    localModelServer.getSettings().requireAuth,
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(localModelServer.getSettings());
  const [notificationAllowed, setNotificationAllowed] = useState(false);
  const [overlayAllowed, setOverlayAllowed] = useState(false);
  const [nativeModel, setNativeModel] = useState(
    localModelManager.getActiveModel(),
  );
  const isDark = colors.background === "#0D0D1A";
  const running =
    serverState.status === "running" || serverState.status === "paused";
  const model = nativeModel;
  const modelStatus = model?.isLoaded
    ? "محمّل وجاهز"
    : model?.isActive
      ? "نشط"
      : "غير محمّل";
  const apiBase = serverState.url
    ? `${serverState.url}/v1`
    : "سيظهر بعد التشغيل";
  const ollamaBase = serverState.url || "سيظهر بعد التشغيل";

  useEffect(() => localModelServer.subscribe(setServerState), []);
  useEffect(
    () =>
      localModelManager.subscribe(() =>
        setNativeModel(localModelManager.getActiveModel()),
      ),
    [],
  );
  useEffect(() => {
    const refresh = () => {
      void getLocalServerNotificationPermission()
        .then(setNotificationAllowed)
        .catch(() => setNotificationAllowed(false));
      void canShowServerOverlay()
        .then(setOverlayAllowed)
        .catch(() => setOverlayAllowed(false));
    };
    refresh();
    void localModelServer.ready.then(() => {
      const saved = localModelServer.getSettings();
      setDraft(saved);
      setSettingsPort(String(saved.port));
      setRequireAuth(saved.requireAuth);
    });
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refresh();
    });
    return () => subscription.remove();
  }, []);

  const statusLabel = useMemo(() => {
    if (serverState.status === "starting") return "جاري التشغيل";
    if (serverState.status === "running") return "مفعل ويعمل";
    if (serverState.status === "paused") return "متوقف مؤقتاً";
    if (serverState.status === "error") return "حدث خطأ";
    return "متوقف";
  }, [serverState.status]);

  const copy = async (value: string, label: string) => {
    if (!value || value === "سيظهر بعد التشغيل") return;
    await Clipboard.setStringAsync(value);
    Alert.alert("تم النسخ", `تم نسخ ${label} إلى الحافظة.`);
  };

  const handleStart = async () => {
    try {
      if (Platform.OS !== "web") {
        const granted = await requestLocalServerNotificationPermission();
        setNotificationAllowed(granted);
        if (!granted) {
          Alert.alert(
            "تفعيل إشعارات الخادم",
            "فعّل إشعارات Gassar.AI من إعدادات النظام ليظهر إشعار الخدمة. لن نكرر طلب الإذن.",
            [
              { text: "إلغاء", style: "cancel" },
              {
                text: "فتح إعدادات النظام",
                onPress: () => void openLocalServerNotificationSettings(),
              },
            ],
          );
          return;
        }
      }
      await localModelServer.start();
    } catch (error) {
      Alert.alert("تعذر تشغيل الخادم", String(error));
    }
  };

  const handleStopServer = () => localModelServer.stop();
  const handlePauseResume = () =>
    serverState.status === "paused"
      ? localModelServer.resume()
      : localModelServer.pause();

  const handleStopModel = async () => {
    try {
      if (running) localModelServer.stop();
      await localModelManager.deactivateModel();
    } catch (error) {
      Alert.alert("تعذر إيقاف النموذج", String(error));
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      if (running || serverState.status === "starting")
        throw new Error("أوقف الخادم قبل تغيير إعداداته.");
      if (draft.overlayEnabled && !overlayAllowed)
        throw new Error(
          "امنح إذن الظهور فوق التطبيقات من إعدادات النظام أولاً.",
        );
      await localModelServer.updateSettings({
        ...draft,
        port: Number(settingsPort),
        requireAuth,
      });
      setSettingsOpen(false);
      Alert.alert("تم حفظ الإعدادات", "سيتم تطبيق الإعدادات عند تشغيل الخادم.");
    } catch (error) {
      Alert.alert("إعدادات غير صحيحة", String(error));
    } finally {
      setSavingSettings(false);
    }
  };

  const openDashboard = async () => {
    if (!serverState.dashboardUrl) {
      Alert.alert("الخادم متوقف", "شغّل الخادم أولاً لفتح لوحة التحكم.");
      return;
    }
    try {
      await Linking.openURL(serverState.dashboardUrl);
    } catch (error) {
      Alert.alert("تعذر فتح المتصفح", String(error));
    }
  };

  const enableNotifications = async () => {
    try {
      if (notificationAllowed) { await openLocalServerNotificationSettings(); return; }
      const granted = await requestLocalServerNotificationPermission();
      setNotificationAllowed(granted);
      if (!granted) await openLocalServerNotificationSettings();
    } catch (error) {
      Alert.alert("تعذر إعداد الإشعارات", String(error));
    }
  };

  return (
    <ScreenContainer
      containerClassName="bg-background"
      safeAreaClassName="bg-background"
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.topBar}>
            <TouchableOpacity
              style={[
                styles.iconButton,
                { backgroundColor: isDark ? "#20263A" : "#EEF4FF" },
              ]}
              onPress={() =>
                router.canGoBack() ? router.back() : router.replace("/")
              }
              accessibilityLabel="رجوع"
            >
              <MaterialIcons
                name="arrow-forward"
                size={22}
                color={colors.foreground}
              />
            </TouchableOpacity>
            <View style={styles.topTitle}>
              <Text style={[styles.title, { color: colors.foreground }]}>
                الخادم المحلي
              </Text>
              <Text style={[styles.subtitle, { color: colors.muted }]}>
                Local Inference API · OpenAI · Ollama
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.iconButton,
                { backgroundColor: isDark ? "#20263A" : "#EEF4FF" },
              ]}
              onPress={() => setSettingsOpen(true)}
              accessibilityLabel="إعدادات الخادم المحلي"
            >
              <MaterialIcons name="settings" size={22} color={blue} />
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.hero,
              {
                backgroundColor: isDark ? "#18233A" : "#EEF4FF",
                borderColor: isDark ? "#2A3B5D" : "#D8E5FF",
              },
            ]}
          >
            <View
              style={[
                styles.heroIcon,
                { backgroundColor: running ? "#E7F6EC" : "#FFFFFF" },
              ]}
            >
              <MaterialIcons
                name="router"
                size={30}
                color={running ? green : blue}
              />
            </View>
            <View style={styles.heroCopy}>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: running
                        ? green
                        : serverState.status === "error"
                          ? red
                          : "#A7B0C0",
                    },
                  ]}
                />
                <Text style={[styles.heroTitle, { color: colors.foreground }]}>
                  {statusLabel}
                </Text>
              </View>
              <Text style={[styles.heroText, { color: colors.muted }]}>
                حوّل الهاتف إلى خادم ذكاء اصطناعي محلي خفيف الوزن للتطبيقات
                المصرح لها داخل الشبكة.
              </Text>
            </View>
          </View>

          <Section title="اختيار النموذج" icon="memory" colors={colors}>
            <View style={styles.modelHeader}>
              <View
                style={[
                  styles.modelIcon,
                  { backgroundColor: isDark ? "#2A2148" : "#F1EAFE" },
                ]}
              >
                <MaterialIcons name="memory" size={24} color={purple} />
              </View>
              <View style={styles.modelCopy}>
                <Text
                  style={[styles.modelName, { color: colors.foreground }]}
                  numberOfLines={1}
                >
                  {model?.name || "لا يوجد نموذج GGUF نشط"}
                </Text>
                <Text
                  style={[
                    styles.modelStatus,
                    { color: model?.isLoaded ? green : colors.muted },
                  ]}
                >
                  {model
                    ? `الحالة: ${modelStatus}`
                    : "فعّل نموذجاً محلياً قبل التشغيل"}
                </Text>
              </View>
              {model && (
                <TouchableOpacity
                  disabled={serverState.metrics.activeSessions > 0}
                  style={styles.stopModelButton}
                  onPress={() => void handleStopModel()}
                >
                  <MaterialIcons name="stop-circle" size={19} color={red} />
                  <Text style={styles.stopModelText}>إيقاف النموذج</Text>
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              disabled={serverState.metrics.activeSessions > 0}
              style={styles.outlineButton}
              onPress={() => {
                if (running) localModelServer.stop();
                router.push("/models");
              }}
            >
              <MaterialIcons name="open-in-new" size={18} color={blue} />
              <Text style={styles.outlineText}>اختيار نموذج GGUF</Text>
            </TouchableOpacity>
            <Text style={[styles.hint, { color: colors.muted }]}>
              النموذج محلي مستقل عن النماذج السحابية في الدردشة.
            </Text>
          </Section>

          <Section title="مراقبة الأداء" icon="speed" colors={colors}>
            <View style={styles.metricsGrid}>
              <Metric
                label="RAM"
                value={formatBytes(serverState.metrics.memory.usedBytes)}
                icon="memory"
                colors={colors}
              />
              <Metric
                label="SWAP"
                value={formatBytes(serverState.metrics.memory.swapUsedBytes)}
                icon="storage"
                colors={colors}
              />
              <Metric
                label="CPU"
                value={formatPercent(serverState.metrics.cpuUsage)}
                icon="developer-board"
                colors={colors}
              />
              <Metric
                label="Temp."
                value={
                  serverState.metrics.temperatureC == null
                    ? "غير متاح"
                    : `${serverState.metrics.temperatureC}°C`
                }
                icon="thermostat"
                colors={colors}
              />
            </View>
            <Text style={[styles.telemetryNote, { color: colors.muted }]}>
              {serverState.metrics.telemetrySource === "native-android"
                ? "RAM/SWAP للجهاز ككل. CPU للنظام إن سمح Android بقراءته. الحرارة لحساس CPU/SoC فقط؛ قد تمنع بعض الأجهزة الوصول إليها."
                : "تظهر قياسات Android الأصلية بعد تشغيل الخادم. القياسات المحجوبة تظهر غير متاحة."}
            </Text>
          </Section>

          <Section title="إحصائيات الاستدلال" icon="analytics" colors={colors}>
            <View style={styles.statsRow}>
              <Stat
                label="الجلسات النشطة"
                value={String(serverState.metrics.activeSessions)}
                colors={colors}
              />
              <Stat
                label="Token/s · آخر توليد"
                value={String(serverState.metrics.tokensPerSecond)}
                colors={colors}
              />
              <Stat
                label="إجمالي الرموز"
                value={String(serverState.metrics.totalTokens)}
                colors={colors}
              />
            </View>
            <Text style={[styles.latency, { color: colors.muted }]}>
              آخر زمن استجابة:{" "}
              {serverState.metrics.lastLatencyMs
                ? `${serverState.metrics.lastLatencyMs} ms`
                : "لا توجد طلبات بعد"}{" "}
              · إجمالي الطلبات: {serverState.metrics.totalRequests}
            </Text>
          </Section>

          <Section
            title="خادم واجهة برمجة التطبيقات المحلي"
            icon="api"
            colors={colors}
          >
            <View style={styles.serverStatusRow}>
              <View
                style={[
                  styles.runningBadge,
                  {
                    backgroundColor: running
                      ? "#E7F6EC"
                      : isDark
                        ? "#2D2D44"
                        : "#F1F3F4",
                  },
                ]}
              >
                <View
                  style={[
                    styles.smallDot,
                    { backgroundColor: running ? green : "#9AA0A6" },
                  ]}
                />
                <Text
                  style={[
                    styles.runningText,
                    { color: running ? green : colors.muted },
                  ]}
                >
                  {running ? "Running" : "Stopped"}
                </Text>
              </View>
              <Text style={[styles.serverStatusLabel, { color: colors.muted }]}>
                حالة الخادم
              </Text>
            </View>
            <LinkRow
              label="Dashboard"
              value={serverState.dashboardUrl || "سيظهر بعد التشغيل"}
              onCopy={() =>
                void copy(serverState.dashboardUrl, "رابط لوحة التحكم")
              }
              onOpen={openDashboard}
              colors={colors}
            />
            <LinkRow
              label="OpenAI API"
              value={apiBase}
              onCopy={() => void copy(apiBase, "رابط OpenAI API")}
              colors={colors}
            />
            <LinkRow
              label="Ollama API"
              value={ollamaBase}
              onCopy={() => void copy(ollamaBase, "رابط Ollama API")}
              colors={colors}
            />
            <Text style={[styles.securityNote, { color: colors.muted }]}>
              تستخدم واجهات API رمز Bearer عند تفعيل المصادقة. لا تشارك الرمز
              خارج شبكة Wi‑Fi الموثوقة.
            </Text>
            <Text
              style={[
                styles.hint,
                { color: notificationAllowed ? green : colors.muted },
              ]}
            >
              {Platform.OS === "web"
                ? "الإشعارات والنافذة العائمة متاحتان في Android فقط."
                : notificationAllowed
                  ? "إذن الإشعارات مفعل. ظهور التنبيه العلوي يخضع لإعدادات Android وعدم الإزعاج."
                  : "إذن الإشعارات غير مفعل."}
            </Text>
            {Platform.OS !== "web" && (
              <View style={styles.buttonRow}>
                <TouchableOpacity
                  style={styles.outlineButton}
                  onPress={() => void enableNotifications()}
                >
                  <Text style={styles.outlineText}>
                    {notificationAllowed
                      ? "إعدادات إشعارات النظام"
                      : "منح إذن الإشعارات"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
            {running && (
              <TouchableOpacity
                style={styles.outlineButton}
                onPress={() => void copy(serverState.token, "رمز API")}
              >
                <MaterialIcons name="content-copy" size={18} color={blue} />
                <Text style={styles.outlineText}>نسخ رمز API</Text>
              </TouchableOpacity>
            )}
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={[
                  styles.primaryButton,
                  { backgroundColor: running ? red : blue },
                ]}
                onPress={running ? handleStopServer : () => void handleStart()}
                disabled={serverState.status === "starting"}
              >
                {serverState.status === "starting" ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <MaterialIcons
                    name={running ? "stop" : "play-arrow"}
                    size={21}
                    color="#FFFFFF"
                  />
                )}
                <Text style={styles.primaryText}>
                  {running ? "إيقاف الخادم" : "تفعيل الخادم"}
                </Text>
              </TouchableOpacity>
              {running && (
                <TouchableOpacity
                  style={styles.pauseButton}
                  onPress={handlePauseResume}
                >
                  <MaterialIcons
                    name={
                      serverState.status === "paused" ? "play-arrow" : "pause"
                    }
                    size={20}
                    color={blue}
                  />
                  <Text style={styles.pauseText}>
                    {serverState.status === "paused" ? "استئناف" : "إيقاف مؤقت"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            {serverState.error && (
              <Text style={styles.error}>{serverState.error}</Text>
            )}
          </Section>

          <Section
            title="إعداد سريع للتطبيقات"
            icon="integration-instructions"
            colors={colors}
          >
            <Text
              selectable
              style={[
                styles.code,
                {
                  color: isDark ? "#D9E5FF" : "#244A82",
                  backgroundColor: isDark ? "#111C31" : "#F4F7FB",
                },
              ]}
            >{`OpenAI Base URL: ${apiBase}\nOllama Host: ${ollamaBase}\nModel: ${model?.name || "اسم نموذج GGUF"}\nAPI Key: ${serverState.token ? "استخدم زر نسخ رمز API" : "متاح بعد التشغيل"}\nText + SSE / NDJSON streaming`}</Text>
            <Text style={[styles.hint, { color: colors.muted }]}>
              النص والبث متاحان للنموذج النشط. الصور والصوت يتطلبان Vision/Projector
              وقدرات معلنة، والأدوات تتطلب Chat Template مناسباً؛ أي طلب غير مدعوم
              يُرفض برسالة واضحة ولا يُتجاهل بصمت.
            </Text>
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        visible={settingsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: "90%" }}
            contentContainerStyle={[
              styles.modalCard,
              {
                backgroundColor: colors.surface,
                paddingBottom: insets.bottom + 24,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => setSettingsOpen(false)}>
                <MaterialIcons name="close" size={24} color={colors.muted} />
              </TouchableOpacity>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>
                إعدادات الخادم المحلي
              </Text>
              <View style={{ width: 24 }} />
            </View>
            <Text style={[styles.label, { color: colors.muted }]}>
              منفذ الاستماع (1024–65535)
            </Text>
            <Text style={[styles.settingHint, { color: colors.muted }]}>المنفذ الذي تستقبل عليه التطبيقات طلبات API. تغييره يتطلب إعادة تشغيل الخادم، ويجب أن يختلف عن منفذ لوحة التحكم.</Text>
            <TextInput
              value={settingsPort}
              onChangeText={setSettingsPort}
              keyboardType="number-pad"
              style={[
                styles.portInput,
                { color: colors.foreground, borderColor: colors.border },
              ]}
            />
            <SettingNumber
              label="منفذ لوحة التحكم"
              description="منفذ HTTP منفصل لواجهة إدارة الخادم. يجب ألا يطابق منفذ API؛ تغييره يتطلب إيقاف الخادم ثم تشغيله مجدداً."
              value={draft.dashboardPort}
              onChange={(value) => setDraft({ ...draft, dashboardPort: value })}
              colors={colors}
            />
            <View style={styles.settingRow}>
              <View style={styles.settingCopy}>
                <Text style={[styles.settingTitle, { color: colors.foreground }]}>
                  الوصول عبر الشبكة المحلية
                </Text>
                <Text style={[styles.settingHint, { color: colors.muted }]}>يسمح للأجهزة الأخرى على الشبكة بالاتصال بالهاتف. يزيد سطح التعرض؛ استخدم شبكة موثوقة واترك مصادقة Bearer مفعلة.</Text>
              </View>
              <Switch
                value={draft.bindHost === "0.0.0.0"}
                onValueChange={(enabled) => {
                  setDraft({
                    ...draft,
                    bindHost: enabled ? "0.0.0.0" : "127.0.0.1",
                  });
                  if (enabled) setRequireAuth(true);
                }}
              />
            </View>
            <View style={styles.settingRow}>
              <View style={styles.settingCopy}>
                <Text
                  style={[styles.settingTitle, { color: colors.foreground }]}
                >
                  مصادقة Bearer
                </Text>
                <Text style={[styles.settingHint, { color: colors.muted }]}>
                  يطلب رمز API لكل طلب شبكي. لا تعطل المصادقة عند إتاحة الخادم عبر الشبكة؛ الرمز سرّ وصول ويجب عدم مشاركته علناً.
                </Text>
              </View>
              <Switch
                value={requireAuth}
                onValueChange={setRequireAuth}
                trackColor={{ false: "#CBD5E1", true: blue }}
                thumbColor="#FFFFFF"
              />
            </View>
            <SettingNumber
              label="مهلة الاستدلال بالثواني (10–600)"
              description="الحد الأقصى لانتظار طلب API. رفعه يناسب الاستدلال البطيء لكنه يبقي الاتصالات والموارد مشغولة مدة أطول؛ لا يوقف الطلبات يدوياً."
              value={draft.requestTimeoutMs / 1000}
              onChange={(value) =>
                setDraft({ ...draft, requestTimeoutMs: value * 1000 })
              }
              colors={colors}
            />
            <SettingNumber
              label="حد الطلبات في الدقيقة (1–600)"
              description="يحد معدل الطلبات الواردة لحماية الهاتف من الضغط المتكرر. خفضه يقلل الحمل لكنه قد يرفض استخداماً مشروعاً كثيفاً."
              value={draft.maxRequestsPerMinute}
              onChange={(value) =>
                setDraft({ ...draft, maxRequestsPerMinute: value })
              }
              colors={colors}
            />
            <SettingNumber
              label="الحد الأقصى للطلب بالـ MB (حتى 32)"
              description="أقصى حجم جسم HTTP بما فيه النصوص والمرفقات. رفعه يسمح بطلبات أكبر لكنه يزيد ضغط RAM واحتمال نفاد الذاكرة؛ لا ترفعه إلا عند الحاجة."
              value={draft.maxBodyBytes / 1048576}
              onChange={(value) =>
                setDraft({
                  ...draft,
                  maxBodyBytes: Math.round(value * 1048576),
                })
              }
              colors={colors}
            />
            <SettingNumber
              label="حد رموز الرد (1–4096)"
              description="السقف الأعلى لرموز الاستجابة عبر API. زيادته قد تطيل الرد وتزيد وقت CPU/RAM؛ لا تتجاوز ما يدعمه النموذج وذاكرة الجهاز."
              value={draft.maxOutputTokens}
              onChange={(value) =>
                setDraft({ ...draft, maxOutputTokens: value })
              }
              colors={colors}
            />
            <SettingNumber
              label="حرارة التوليد (0–2)"
              description="تتحكم في تنوع المخرجات. المنخفضة أكثر ثباتاً، والمرتفعة أكثر عشوائية وقد تقل الدقة؛ لا تزيد سرعة النموذج."
              value={draft.temperature}
              onChange={(value) => setDraft({ ...draft, temperature: value })}
              colors={colors}
            />
            {Platform.OS === "android" && (
              <>
                <View style={styles.settingRow}>
                  <Text
                    style={[styles.settingTitle, { color: colors.foreground }]}
                  >
                    نافذة حالة عائمة فوق التطبيقات
                  </Text>
                  <Text style={[styles.settingHint, { color: colors.muted }]}>تعرض حالة الخادم فوق التطبيقات الأخرى. تتطلب إذن الظهور فوق التطبيقات وقد تغطي أجزاء من الواجهة؛ لا تمنح الإذن إلا إذا احتجت هذه النافذة.</Text>
                  <Switch
                    value={draft.overlayEnabled}
                    onValueChange={(enabled) =>
                      setDraft({ ...draft, overlayEnabled: enabled })
                    }
                  />
                </View>
                <TouchableOpacity
                  style={styles.outlineButton}
                  onPress={() => void openServerOverlaySettings()}
                >
                  <Text style={styles.outlineText}>
                    {overlayAllowed
                      ? "ضبط إذن الظهور فوق التطبيقات"
                      : "منح إذن الظهور فوق التطبيقات"}
                  </Text>
                </TouchableOpacity>
              </>
            )}
            {running && (
              <Text style={[styles.error]}>
                أوقف الخادم أولاً لتعديل الإعدادات.
              </Text>
            )}
            <Text style={[styles.settingHint, { color: colors.muted }]}>
              الروابط الحالية تُبنى تلقائياً من عنوان IP المحلي للجهاز. تغيير
              المنفذ يتطلب إعادة تشغيل الخادم.
            </Text>
            <TouchableOpacity
              style={[
                styles.primaryButton,
                { backgroundColor: blue, flex: 0, opacity: running ? 0.5 : 1 },
              ]}
              onPress={() => void handleSaveSettings()}
              disabled={savingSettings || running}
            >
              {savingSettings ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <MaterialIcons name="save" size={20} color="#FFFFFF" />
              )}
              <Text style={styles.primaryText}>حفظ الإعدادات</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </Modal>
    </ScreenContainer>
  );
}

function Section({
  title,
  icon,
  colors,
  children,
}: {
  title: string;
  icon: string;
  colors: ReturnType<typeof useColors>;
  children: React.ReactNode;
}) {
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.sectionHeader}>
        <MaterialIcons name={icon as any} size={20} color={blue} />
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

function SettingNumber({
  label,
  description,
  value,
  onChange,
  colors,
}: {
  label: string;
  description?: string;
  value: number;
  onChange: (value: number) => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View>
      <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
      {description ? <Text style={[styles.settingHint, { color: colors.muted }]}>{description}</Text> : null}
      <TextInput
        value={String(value)}
        keyboardType="decimal-pad"
        onChangeText={(text) => onChange(Number(text))}
        style={[
          styles.portInput,
          { color: colors.foreground, borderColor: colors.border },
        ]}
      />
    </View>
  );
}

function Metric({
  label,
  value,
  icon,
  colors,
}: {
  label: string;
  value: string;
  icon: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View
      style={[
        styles.metric,
        { backgroundColor: colors.background, borderColor: colors.border },
      ]}
    >
      <MaterialIcons name={icon as any} size={18} color={blue} />
      <Text style={[styles.metricValue, { color: colors.foreground }]}>
        {value}
      </Text>
      <Text style={[styles.metricLabel, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

function Stat({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, { color: colors.foreground }]}>
        {value}
      </Text>
      <Text style={[styles.statLabel, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

function LinkRow({
  label,
  value,
  onCopy,
  onOpen,
  colors,
}: {
  label: string;
  value: string;
  onCopy: () => void;
  onOpen?: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={styles.linkRow}>
      <View style={styles.linkCopy}>
        <Text style={[styles.infoLabel, { color: colors.muted }]}>{label}</Text>
        <Text
          selectable
          style={[styles.infoValue, { color: colors.foreground }]}
          numberOfLines={1}
        >
          {value}
        </Text>
      </View>
      {onOpen && (
        <TouchableOpacity
          style={styles.copyButton}
          onPress={onOpen}
          accessibilityLabel={`فتح ${label}`}
        >
          <MaterialIcons name="open-in-new" size={18} color={blue} />
        </TouchableOpacity>
      )}
      <TouchableOpacity
        style={styles.copyButton}
        onPress={onCopy}
        accessibilityLabel={`نسخ ${label}`}
      >
        <MaterialIcons name="content-copy" size={18} color={blue} />
      </TouchableOpacity>
    </View>
  );
}

function formatBytes(value?: number): string {
  if (value == null) return "غير متاح";
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}
function formatPercent(value?: number): string {
  return value == null ? "غير متاح" : `${Math.round(value * 100)}%`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 30, gap: 14 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 54,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: { flex: 1, alignItems: "flex-end" },
  title: { fontSize: 20, fontWeight: "800" },
  subtitle: { fontSize: 11, marginTop: 3, textAlign: "right" },
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1,
    borderRadius: 20,
    padding: 16,
  },
  heroIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  heroCopy: { flex: 1, alignItems: "flex-end" },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  heroTitle: { fontSize: 16, fontWeight: "800", textAlign: "right" },
  heroText: { fontSize: 12, lineHeight: 19, textAlign: "right", marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  sectionTitle: { fontSize: 16, fontWeight: "800", textAlign: "right" },
  modelHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  modelIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  modelCopy: { flex: 1, alignItems: "flex-end" },
  modelName: { fontSize: 14, fontWeight: "800", textAlign: "right" },
  modelStatus: { fontSize: 11, marginTop: 4 },
  stopModelButton: { alignItems: "center", gap: 3 },
  stopModelText: { color: red, fontSize: 10, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 18, textAlign: "right" },
  outlineButton: {
    minHeight: 42,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#BFD4FF",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 7,
  },
  outlineText: { color: blue, fontSize: 12, fontWeight: "800" },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: {
    width: "48%",
    minHeight: 78,
    borderWidth: 1,
    borderRadius: 14,
    padding: 11,
    alignItems: "flex-end",
    justifyContent: "space-between",
  },
  metricValue: { fontSize: 16, fontWeight: "800", marginTop: 4 },
  metricLabel: { fontSize: 11 },
  telemetryNote: { fontSize: 11, textAlign: "right", lineHeight: 17 },
  statsRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  stat: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "rgba(66,133,244,0.08)",
  },
  statValue: { fontSize: 19, fontWeight: "900" },
  statLabel: { fontSize: 10, marginTop: 4, textAlign: "center" },
  latency: { fontSize: 11, textAlign: "right" },
  serverStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  runningBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  smallDot: { width: 7, height: 7, borderRadius: 4 },
  runningText: { fontSize: 12, fontWeight: "800" },
  serverStatusLabel: { fontSize: 12 },
  linkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 48,
  },
  linkCopy: { flex: 1, alignItems: "flex-end" },
  infoLabel: { fontSize: 11 },
  infoValue: {
    maxWidth: "100%",
    fontSize: 12,
    fontWeight: "700",
    marginTop: 3,
    textAlign: "right",
  },
  copyButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#EEF4FF",
    alignItems: "center",
    justifyContent: "center",
  },
  securityNote: { fontSize: 11, lineHeight: 17, textAlign: "right" },
  buttonRow: { flexDirection: "row", gap: 8 },
  primaryButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  pauseButton: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#EEF4FF",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
  },
  pauseText: { color: blue, fontSize: 12, fontWeight: "800" },
  error: { color: red, fontSize: 12, lineHeight: 18, textAlign: "right" },
  code: {
    padding: 12,
    borderRadius: 12,
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    fontSize: 12,
    lineHeight: 20,
    textAlign: "left",
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(5,10,24,0.55)",
  },
  modalCard: {
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: 20,
    gap: 14,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitle: { fontSize: 18, fontWeight: "900" },
  label: { fontSize: 12, textAlign: "right" },
  portInput: {
    height: 48,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
    fontSize: 16,
    textAlign: "right",
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  settingCopy: { flex: 1, alignItems: "flex-end" },
  settingTitle: { fontSize: 14, fontWeight: "800" },
  settingHint: { fontSize: 11, lineHeight: 17, textAlign: "right" },
});
