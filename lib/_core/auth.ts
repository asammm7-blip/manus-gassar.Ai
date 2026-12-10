import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { SESSION_TOKEN_KEY, USER_INFO_KEY } from "@/constants/oauth";
import { logger } from "./logger";

export type User = {
  id: number;
  openId: string;
  name: string | null;
  email: string | null;
  loginMethod: string | null;
  lastSignedIn: Date;
};

export async function getSessionToken(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return null;
    return await SecureStore.getItemAsync(SESSION_TOKEN_KEY);
  } catch (error) {
    logger.error("Failed to read session token", error);
    return null;
  }
}

export async function setSessionToken(token: string): Promise<void> {
  if (!token.trim()) throw new Error("جلسة غير صالحة");
  try {
    if (Platform.OS !== "web") await SecureStore.setItemAsync(SESSION_TOKEN_KEY, token);
  } catch (error) {
    logger.error("Failed to store session token", error);
    throw error;
  }
}

export async function removeSessionToken(): Promise<void> {
  try {
    if (Platform.OS !== "web") await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY);
  } catch (error) {
    logger.error("Failed to remove session token", error);
  }
}

export async function getUserInfo(): Promise<User | null> {
  try {
    const info = Platform.OS === "web"
      ? window.localStorage.getItem(USER_INFO_KEY)
      : await SecureStore.getItemAsync(USER_INFO_KEY);
    return info ? JSON.parse(info) as User : null;
  } catch (error) {
    logger.error("Failed to read user info", error);
    return null;
  }
}

export async function setUserInfo(user: User): Promise<void> {
  try {
    const value = JSON.stringify(user);
    if (Platform.OS === "web") window.localStorage.setItem(USER_INFO_KEY, value);
    else await SecureStore.setItemAsync(USER_INFO_KEY, value);
  } catch (error) {
    logger.error("Failed to store user info", error);
  }
}

export async function clearUserInfo(): Promise<void> {
  try {
    if (Platform.OS === "web") window.localStorage.removeItem(USER_INFO_KEY);
    else await SecureStore.deleteItemAsync(USER_INFO_KEY);
  } catch (error) {
    logger.error("Failed to clear user info", error);
  }
}
