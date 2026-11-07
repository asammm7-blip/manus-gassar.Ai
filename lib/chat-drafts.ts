import * as Crypto from 'expo-crypto';
import type { ChatAttachment } from './attachment-service';
export interface ChatDraft { id: string; content: string; attachments: ChatAttachment[]; createdAt: number; }
const drafts = new Map<string, ChatDraft>();
function expire() { for (const [id, draft] of drafts) if (Date.now() - draft.createdAt > 30 * 60 * 1000) drafts.delete(id); }
export function createChatDraft(content: string, attachments: ChatAttachment[] = []): string {
  expire(); if (drafts.size >= 50) throw new Error('عدد المسودات المؤقتة تجاوز الحد');
  const id = Crypto.randomUUID(); drafts.set(id, { id, content, attachments: attachments.map(a => ({ ...a, data: { ...a.data } })), createdAt: Date.now() }); return id;
}
export function getChatDraft(id: string) {
  expire(); const draft = drafts.get(id);
  return draft ? { ...draft, attachments: draft.attachments.map(a => ({ ...a, data: { ...a.data } })) } : null;
}
export function chatDraftRoute(conversationId: string, draftId: string): `/chat/${string}` {
  return `/chat/${encodeURIComponent(conversationId)}?draftId=${encodeURIComponent(draftId)}`;
}
export function removeChatDraft(id: string) { drafts.delete(id); }
export function clearChatDrafts() { drafts.clear(); }
