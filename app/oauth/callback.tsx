import { ThemedView } from "@/components/themed-view";
import * as Api from "@/lib/_core/api";
import * as Auth from "@/lib/_core/auth";
import { logger } from "@/lib/_core/logger";
import * as Linking from "expo-linking";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function OAuthCallback() {
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const [status, setStatus] = useState<"processing" | "success" | "error">("processing");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleCallback = async () => {
      try {
        const initialUrl = await Linking.getInitialURL();
        const url = initialUrl ? new URL(initialUrl) : null;
        const code = params.code || url?.searchParams.get("code");
        const state = params.state || url?.searchParams.get("state");
        const providerError = params.error || url?.searchParams.get("error");

        // Tokens and user objects are never accepted from a redirect URL.
        if (providerError) throw new Error("فشل تسجيل الدخول عبر مزود OAuth.");
        if (!code || !state) throw new Error("بيانات OAuth غير مكتملة.");

        const result = await Api.exchangeOAuthCode(code, state);
        if (!result.sessionToken) throw new Error("لم يُرجع الخادم جلسة صالحة.");
        await Auth.setSessionToken(result.sessionToken);
        if (result.user) {
          await Auth.setUserInfo({
            id: result.user.id,
            openId: result.user.openId,
            name: result.user.name,
            email: result.user.email,
            loginMethod: result.user.loginMethod,
            lastSignedIn: new Date(result.user.lastSignedIn || Date.now()),
          });
        }
        setStatus("success");
        setTimeout(() => router.replace("/(tabs)"), 500);
      } catch (error) {
        logger.error("OAuth callback failed", error);
        setStatus("error");
        setErrorMessage(error instanceof Error ? error.message : "تعذر إكمال تسجيل الدخول.");
      }
    };
    void handleCallback();
  }, [params.code, params.state, params.error, router]);

  return (
    <SafeAreaView className="flex-1" edges={["top", "bottom", "left", "right"]}>
      <ThemedView className="flex-1 items-center justify-center gap-4 p-5">
        {status === "processing" && <><ActivityIndicator size="large" /><Text>جاري إكمال تسجيل الدخول...</Text></>}
        {status === "success" && <Text>تم تسجيل الدخول بنجاح. جارٍ التحويل...</Text>}
        {status === "error" && <><Text className="text-xl font-bold">فشل تسجيل الدخول</Text><Text>{errorMessage}</Text></>}
      </ThemedView>
    </SafeAreaView>
  );
}
