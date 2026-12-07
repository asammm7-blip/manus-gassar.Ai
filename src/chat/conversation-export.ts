import { zipSync, strToU8 } from 'fflate';
import type { Conversation, Message } from './chat-data';

function escapeMarkdown(value: string): string { return value.replace(/([\\`*_{}\[\]()#+.!|>~-])/g, '\\$1'); }
function escapeXml(value: string): string { return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
function escapeHtml(value: string): string { return escapeXml(value).replace(/\n/g, '<br/>'); }
function messageLabel(message: Message): string { return message.role === 'user' ? 'المستخدم' : (message.modelName || 'Gassar.AI'); }

export function conversationToMarkdown(conversation: Conversation): string {
  const body = conversation.messages.map((message, index) => {
    const reasoning = message.reasoning?.trim() ? `\n<details>\n<summary>التفكير والاستدلال</summary>\n\n${message.reasoning.trim()}\n\n</details>\n` : '';
    const attachments = message.attachments?.length ? `\nالمرفقات: ${message.attachments.map(attachment => attachment.name || attachment.data.name || attachment.type).join('، ')}\n` : '';
    return `## ${index + 1}. ${messageLabel(message)}\n\n${escapeMarkdown(message.content)}${reasoning}${attachments}`;
  }).join('\n\n---\n\n');
  return `# ${escapeMarkdown(conversation.title || 'محادثة Gassar.AI')}\n\n- تاريخ الإنشاء: ${new Date(conversation.createdAt).toLocaleString('ar-SA')}\n- آخر تحديث: ${new Date(conversation.updatedAt).toLocaleString('ar-SA')}\n- عدد الرسائل: ${conversation.messages.length}\n\n${body}\n`;
}

export function conversationToJson(conversation: Conversation): string {
  return JSON.stringify({ format: 'gassar-conversation', version: 1, exportedAt: new Date().toISOString(), conversation }, null, 2);
}

export function conversationToHtml(conversation: Conversation): string {
  const messages = conversation.messages.map(message => `<section class="message ${message.role}"><h2>${escapeHtml(messageLabel(message))}</h2>${message.reasoning?.trim() ? `<details><summary>التفكير والاستدلال</summary><div>${escapeHtml(message.reasoning)}</div></details>` : ''}<div class="content">${escapeHtml(message.content)}</div></section>`).join('');
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#202124;padding:32px;line-height:1.8}h1{color:#1a73e8;border-bottom:2px solid #d2e3fc;padding-bottom:12px}.meta{color:#5f6368;font-size:12px}.message{margin:20px 0;padding:16px;border:1px solid #dadce0;border-radius:14px}.message.user{background:#f8fbff}.message.assistant{background:#fff}h2{font-size:15px;color:#174ea6}.content{white-space:pre-wrap}details{background:#f5f7fb;padding:10px;border-radius:10px;margin-bottom:12px}</style></head><body><h1>${escapeHtml(conversation.title || 'محادثة Gassar.AI')}</h1><p class="meta">${escapeHtml(new Date(conversation.updatedAt).toLocaleString('ar-SA'))} · ${conversation.messages.length} رسالة</p>${messages}</body></html>`;
}

export function conversationToDocxBase64(conversation: Conversation): string {
  const paragraphs = [`<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t xml:space="preserve">${escapeXml(conversation.title || 'محادثة Gassar.AI')}</w:t></w:r></w:p>`];
  for (const message of conversation.messages) {
    paragraphs.push(`<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="174EA6"/></w:rPr><w:t xml:space="preserve">${escapeXml(messageLabel(message))}</w:t></w:r></w:p>`);
    if (message.reasoning?.trim()) paragraphs.push(`<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="5F6368"/></w:rPr><w:t xml:space="preserve">التفكير والاستدلال: ${escapeXml(message.reasoning)}</w:t></w:r></w:p>`);
    for (const line of message.content.split(/\r?\n/)) paragraphs.push(`<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(line || ' ')}</w:t></w:r></w:p>`);
  }
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const bytes = zipSync({ '[Content_Types].xml': strToU8(contentTypes), '_rels/.rels': strToU8(rels), 'word/document.xml': strToU8(documentXml) });
  let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
  if (typeof btoa === 'function') return btoa(binary);
  return Buffer.from(bytes).toString('base64');
}
