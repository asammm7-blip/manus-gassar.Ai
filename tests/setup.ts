// Expo modules expect this React Native global when imported outside Metro.
(globalThis as typeof globalThis & { __DEV__?: boolean }).__DEV__ = false;
