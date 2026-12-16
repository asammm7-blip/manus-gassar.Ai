import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { conversationToDocxBase64, conversationToHtml, conversationToJson, conversationToMarkdown } from '@/src/chat/conversation-export';
import type { Conversation } from '@/src/chat/chat-data';
import { assertConversationSharingAvailable } from './export-sharing-policy';

export type ConversationExportFormat = 'markdown' | 'json' | 'pdf' | 'docx';
function safeFileName(title: string): string { return (title || 'gassar-conversation').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'gassar-conversation'; }
function rootDirectory(): string { return FileSystem.documentDirectory || FileSystem.cacheDirectory || ''; }

export async function exportConversationFile(conversation: Conversation, format: ConversationExportFormat): Promise<string> {
  const root = rootDirectory(); if (!root) throw new Error('تخزين الملفات غير متاح على هذا الجهاز');
  const name = safeFileName(conversation.title);
  if (format === 'pdf') {
    const result = await Print.printToFileAsync({ html: conversationToHtml(conversation) });
    return result.uri;
  }
  const extension = format === 'markdown' ? 'md' : format;
  const uri = `${root}${name}-${Date.now()}.${extension}`;
  if (format === 'docx') await FileSystem.writeAsStringAsync(uri, conversationToDocxBase64(conversation), { encoding: FileSystem.EncodingType.Base64 });
  else await FileSystem.writeAsStringAsync(uri, format === 'markdown' ? conversationToMarkdown(conversation) : conversationToJson(conversation), { encoding: FileSystem.EncodingType.UTF8 });
  return uri;
}

export async function shareConversationFile(conversation: Conversation, format: ConversationExportFormat): Promise<string> {
  assertConversationSharingAvailable(await Sharing.isAvailableAsync());
  const uri = await exportConversationFile(conversation, format);
  await Sharing.shareAsync(uri, { mimeType: format === 'pdf' ? 'application/pdf' : format === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : format === 'json' ? 'application/json' : 'text/markdown', dialogTitle: 'مشاركة محادثة Gassar.AI' });
  return uri;
}
