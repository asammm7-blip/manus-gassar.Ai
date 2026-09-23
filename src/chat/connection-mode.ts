export type ConnectionMode = 'online' | 'offline';

export function requiresLocalModel(mode: ConnectionMode): boolean {
  return mode === 'offline';
}

export function canSendMessage(mode: ConnectionMode, hasActiveModel: boolean): boolean {
  return mode === 'online' || hasActiveModel;
}
