import { chatReducer, EMPTY_STORE, DEFAULT_MODEL_SETTINGS, modelSettingsSchema, modelSchema, preserveBranch, type ChatStore, type Conversation, type Message, type ModelSettings } from './chat-data';
import { ChatRepository, emptyEnvelope, namespaceFor, envelopeSchema, type DataIdentity, type DataEnvelope } from './chat-repository';
import { buildRequest, type BuiltRequest, type AttachmentReader, type RequestFeatures } from './request-builder';
import type { LocalModel } from '../../lib/local-model-manager';
import type { ConnectionMode } from './connection-mode';
import { normalizeAttachment, type ChatAttachment, type AttachmentProgressCallback } from '../../lib/attachment-service';
import { StreamPacer } from './stream-pacer';
export type ChatPhase = 'idle' | 'composing' | 'submitting' | 'thinking' | 'streaming' | 'stopping' | 'cancelled' | 'error';
export type SendResult = { status: 'complete'; accepted: true; requestId: string; conversationId: string; userMessageId: string; message: Message }
  | { status: 'refused' | 'failed' | 'cancelled'; accepted: boolean; reason: string; requestId?: string; conversationId?: string; userMessageId?: string };
export interface GenerationDelta { text?: string; reasoning?: string; }
export interface ControllerState { store: ChatStore; hydrated: boolean; namespace: string; saveHistory: boolean; activeModel: LocalModel | null;
  modelSettings: ModelSettings; settingsByModel: Record<string, ModelSettings>; connectionMode: ConnectionMode; error: string | null; notice: string | null;
  pending: { requestId: string; conversationId: string } | null; phase: ChatPhase; userMessages: string[]; warnings: string[]; }
export interface ChatDependencies { repository: ChatRepository; uuid(): string; generate(request: BuiltRequest, signal: AbortSignal, onDelta?: (delta: GenerationDelta) => void): Promise<string | { text: string; reasoning?: string }>;
  cancelLocal?(): Promise<void>; activate?(model: LocalModel, settings: ModelSettings): Promise<void>; deactivate?(): Promise<void>; reader?: AttachmentReader;
  persistAttachments?(attachments: ChatAttachment[], shouldCommit?: () => boolean): Promise<ChatAttachment[]>;
  cleanupAttachments?(currentData?: DataEnvelope): Promise<void>;
  resolveGenerationTimeoutMs?(route: 'local' | 'cloud', hasImage: boolean, settings: ModelSettings): number;
  readSettings?(modelId: string, namespace: string): Promise<ModelSettings>; saveSettings?(modelId: string, settings: ModelSettings, namespace: string): Promise<void>;
}

type GenerationOperation = { requestId: string; conversationId: string; epoch: number; abort: AbortController; route?: 'local' | 'cloud'; assistantId?: string; pacer?: StreamPacer; generation?: Promise<string | { text: string; reasoning?: string }>; stopPromise?: Promise<void> };

/**
 * Attachment readers may be waiting on native file I/O that cannot itself be
 * interrupted. Race preparation against AbortSignal and a bounded deadline so
 * the chat operation can settle; the reader still checks the signal after I/O.
 */
function awaitAbortablePreparation<T>(task: Promise<T>, signal: AbortSignal, timeoutMs: number, onTimeout: () => void): Promise<T> {
  if (signal.aborted) {
    const error = new Error('cancelled');
    error.name = 'AbortError';
    return Promise.reject(error);
  }
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  let timedOut = false;
  const abortPromise = new Promise<never>((_, reject) => {
    abortListener = () => {
      if (timedOut) return;
      const error = new Error('cancelled');
      error.name = 'AbortError';
      reject(error);
    };
    signal.addEventListener('abort', abortListener, { once: true });
    // Handle aborts that occur between the initial check and listener setup.
    if (signal.aborted) abortListener();
  });
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      timedOut = true;
      const error = new Error(`انتهت مهلة تجهيز المرفقات وسياق المحادثة بعد ${Math.ceil(timeoutMs / 1000)} ثانية. أعد المحاولة أو قلّل المرفقات.`);
      error.name = 'TimeoutError';
      reject(error);
      onTimeout();
    }, timeoutMs);
  });
  return Promise.race([task, abortPromise, timeoutPromise]).finally(() => {
    if (timeout) clearTimeout(timeout);
    if (abortListener) signal.removeEventListener('abort', abortListener);
  });
}

const THOUGHT_BLOCK = /<(?:think|thinking|reasoning)>\s*([\s\S]*?)\s*<\/(?:think|thinking|reasoning)>/gi;
const THOUGHT_OPEN = /<(?:think|thinking|reasoning)>\s*([\s\S]*)$/i;
const CHANNEL_THOUGHT_OPEN = /<\|channel\s*>\s*thought|<\|channel\s*\|?\s*thought\s*>|<\|channel\s*thought>/i;
const CHANNEL_BOUNDARY = /<\|?channel\s*\|?>/gi;
const CONTROL_MARKER = /<\|?(?:channel|end|message|analysis|final)\|?>/gi;

type EmbeddedReasoning = { text: string; reasoning: string[] };

/**
 * Extract reasoning emitted by providers that put private channels in the
 * normal text stream. Some GGUF chat templates use `<|channel>thought` and
 * close it with `<channel|>` (without the second pipe after `channel`).
 * Keeping this parser in the controller makes persisted messages and live
 * deltas use exactly the same separation rules.
 */
function parseEmbeddedReasoning(raw: string): EmbeddedReasoning {
  let visible = raw;
  const reasoning: string[] = [];

  visible = visible.replace(THOUGHT_BLOCK, (_match, body: string) => {
    if (body.trim()) reasoning.push(body.trim());
    return '';
  });

  visible = visible.replace(THOUGHT_OPEN, (_match, body: string) => {
    if (body.trim()) reasoning.push(body.trim());
    return '';
  });

  const thoughtStart = visible.search(CHANNEL_THOUGHT_OPEN);
  if (thoughtStart >= 0) {
    const marker = visible.match(CHANNEL_THOUGHT_OPEN);
    const bodyStart = thoughtStart + (marker?.[0].length ?? 0);
    const bodyAndAnswer = visible.slice(bodyStart);
    CHANNEL_BOUNDARY.lastIndex = 0;
    const boundary = CHANNEL_BOUNDARY.exec(bodyAndAnswer);
    if (boundary && boundary.index !== undefined) {
      const body = bodyAndAnswer.slice(0, boundary.index).trim();
      if (body) reasoning.push(body);
      visible = bodyAndAnswer.slice(boundary.index + boundary[0].length);
    } else {
      // During streaming the final boundary may not have arrived yet. Hide
      // the open thought channel from the answer until it is complete.
      const body = bodyAndAnswer.trim();
      if (body) reasoning.push(body);
      visible = '';
    }
  }

  // A few templates label the answer channel explicitly after the boundary.
  visible = visible.replace(/^\s*(?:final|answer|response)(?:(?:\s*[:|>]\s*)|\s+)/i, '');
  visible = visible.replace(CONTROL_MARKER, '');
  return { text: visible.trim(), reasoning };
}

/** Normalize providers that embed private reasoning in the visible content. */
export function separateEmbeddedReasoning(text: string, reasoning?: string): { text: string; reasoning?: string } {
  const parsed = parseEmbeddedReasoning(text);
  const combined = [reasoning?.trim(), ...parsed.reasoning].filter(Boolean).join('\n\n').trim();
  return combined ? { text: parsed.text, reasoning: combined } : { text: parsed.text };
}

export class ChatController {
  private state: ControllerState = { store: EMPTY_STORE, hydrated: false, namespace: 'guest', saveHistory: true, activeModel: null,
    modelSettings: { ...DEFAULT_MODEL_SETTINGS }, settingsByModel: {}, connectionMode: 'auto', error: null, notice: null, pending: null, phase: 'idle', userMessages: [], warnings: [] };
  private listeners = new Set<() => void>();
  private epoch = 0;
  private operation: GenerationOperation | null = null;
  private modelLock = false;
  constructor(private deps: ChatDependencies) {}
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private set(patch: Partial<ControllerState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(fn => fn()); }
  private reduce(action: Parameters<typeof chatReducer>[1]) { this.set({ store: chatReducer(this.state.store, action) }); }
  private data(): DataEnvelope { return { version: 2, conversations: Object.values(this.state.store.byId), modelSettings: this.state.settingsByModel }; }
  private async save() {
    const epoch = this.epoch;
    const currentId = this.state.store.currentId;
    try {
      await this.deps.repository.persist(this.state.namespace, this.data());
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      if (epoch === this.epoch && currentId === this.state.store.currentId) {
        this.set({ error: `تعذر حفظ البيانات؛ التعديل في الذاكرة فقط. ${detail || 'أعد المحاولة.'}` });
      }
      throw new Error(detail || 'فشل حفظ البيانات');
    }
  }
  async switchIdentity(identity: DataIdentity): Promise<void> {
    const active = this.state.activeModel;
    // Route identity changes through the same cancellation path as the Stop button.
    // Local inference must receive its native stop signal before the old operation releases admission.
    this.cancelGeneration();
    const epoch = ++this.epoch;
    this.set({ hydrated: false, namespace: namespaceFor(identity), store: EMPTY_STORE, pending: null, phase: 'idle', settingsByModel: {}, modelSettings: { ...DEFAULT_MODEL_SETTINGS }, error: null, notice: null });
    const namespace = namespaceFor(identity);
    try {
      await this.deps.repository.allowNamespaceRecreation(namespace);
      if (epoch !== this.epoch) return;
      const result = await this.deps.repository.hydrate(namespace); if (epoch !== this.epoch) return;
      const settings = active ? result.data.modelSettings[active.id] ?? await this.deps.readSettings?.(active.id, namespace) ?? DEFAULT_MODEL_SETTINGS : DEFAULT_MODEL_SETTINGS;
      if (epoch !== this.epoch) return;
      const recoverInterruptedMessages = (messages: Message[]) => messages.map(message =>
        message.generationStatus === 'pending' ? { ...message, generationStatus: 'failed' as const } : message);
      const conversations = result.data.conversations.map(c => ({ ...c, retention: result.saveHistory ? c.retention : 'temporary' as const,
        messages: recoverInterruptedMessages(c.messages),
        branches: c.branches?.map(branch => ({ ...branch, messages: recoverInterruptedMessages(branch.messages) })) }));
      this.set({ store: chatReducer(EMPTY_STORE, { type: 'hydrate', conversations }), settingsByModel: result.data.modelSettings,
        hydrated: true, modelSettings: modelSettingsSchema.parse(settings), saveHistory: result.saveHistory, warnings: result.warnings });
    } catch { if (epoch === this.epoch) this.set({ error: 'تعذر استعادة السجل؛ لم يتم تغييره. أعد المحاولة أو استرد نسخة صحيحة.' }); }
  }
  async setSaveHistory(enabled: boolean) {
    this.set({ saveHistory: enabled }); // immediate privacy barrier applies to ALL mutation paths
    if (!enabled) {
      // Never retroactively persist messages/feedback/branches produced while retention was off.
      const byId = Object.fromEntries(Object.values(this.state.store.byId).map(c => [c.id, { ...c, retention: 'temporary' as const }]));
      this.set({ store: { ...this.state.store, byId } });
    }
    try { await this.deps.repository.setSaveHistory(enabled); } catch { this.set({ saveHistory: false, error: 'فشل حفظ سياسة الخصوصية؛ الحفظ معطل بأمان لهذه الجلسة.' }); await this.deps.repository.setSaveHistory(false).catch(() => undefined); throw new Error('فشل حفظ سياسة الخصوصية'); }
  }
  createNewConversation(): string {
    if (!this.state.hydrated) { this.set({ error: 'انتظر استعادة السجل أولاً.' }); return ''; }
    const now = Date.now(); const c: Conversation = { id: this.deps.uuid(), title: 'محادثة جديدة', messages: [], model: this.state.activeModel,
      createdAt: now, updatedAt: now, retention: this.state.saveHistory ? 'saved' : 'temporary' };
    this.reduce({ type: 'put', conversation: c }); this.selectConversation(c.id); void this.save().catch(() => undefined); return c.id;
  }
  selectConversation(id: string) { this.reduce({ type: 'select', id }); }
  async selectModel(model: LocalModel) {
    if (this.operation || this.modelLock) throw new Error('انتظر نهاية الطلب قبل تبديل النموذج.');
    modelSchema.parse(model); this.modelLock = true; const epoch = this.epoch; const namespace = this.state.namespace;
    try {
      const previous = this.state.activeModel;
      if (previous && previous.id !== model.id && previous.source !== 'cloud' && previous.source !== 'mock') await this.deps.deactivate?.();
      const settings = modelSettingsSchema.parse(this.state.settingsByModel[model.id] ?? await this.deps.readSettings?.(model.id, namespace) ?? { ...DEFAULT_MODEL_SETTINGS });
      if (epoch !== this.epoch) return;
      if (model.source !== 'cloud' && model.source !== 'mock') await this.deps.activate?.(model, settings);
      if (epoch !== this.epoch) return;
      this.set({ activeModel: model, modelSettings: settings, error: null });
    } finally { this.modelLock = false; }
  }
  restoreModel(model: LocalModel | null, mode: ConnectionMode) { this.set({ activeModel: model, connectionMode: mode }); }
  setConnectionMode(mode: ConnectionMode) { this.set({ connectionMode: mode }); }
  async updateModelSettings(patch: Partial<ModelSettings>) {
    const model = this.state.activeModel; if (!model) throw new Error('اختر نموذجاً أولاً.');
    const settings = modelSettingsSchema.parse({ ...this.state.modelSettings, ...patch });
    const epoch = this.epoch; const namespace = this.state.namespace; await this.deps.saveSettings?.(model.id, settings, namespace);
    if (epoch !== this.epoch || model.id !== this.state.activeModel?.id) return;
    this.set({ modelSettings: settings, settingsByModel: { ...this.state.settingsByModel, [model.id]: settings } }); await this.save();
  }
  async deleteIdentity(identity: DataIdentity): Promise<void> {
    await this.deps.repository.deleteNamespace(namespaceFor(identity));
    await this.deps.cleanupAttachments?.();
  }
  showUserMessage(message: string) { this.set({ userMessages: [...this.state.userMessages, message] }); }
  async deleteConversation(id: string) {
    const namespace = this.state.namespace; const epoch = this.epoch;
    const original = this.state.store.byId[id];
    this.reduce({ type: 'delete', id }); // Tombstone before any await; late saves cannot capture this conversation.
    const cancellation = this.operation?.conversationId === id ? this.cancelGeneration() : Promise.resolve();
    try { await this.deps.repository.deleteConversation(namespace, id); await cancellation; await this.deps.cleanupAttachments?.(this.data()); }
    catch { if (epoch === this.epoch && original) { this.reduce({ type: 'put', conversation: original }); this.set({ error: 'تعذر إكمال الحذف؛ أعد المحاولة.' }); } throw new Error('فشل الحذف'); }
  }
  async clearConversations() { const namespace = this.state.namespace; const epoch = this.epoch;
    const original = this.state.store; this.reduce({ type: 'clear' }); const cancellation = this.cancelGeneration();
    try { await this.deps.repository.clear(namespace); await cancellation; await this.deps.cleanupAttachments?.(this.data()); }
    catch { if (epoch === this.epoch) this.set({ store: original, error: 'تعذر إكمال المسح؛ أعد المحاولة.' }); throw new Error('فشل المسح'); } }
  async updateConversation(id: string, patch: Partial<Conversation>) { this.reduce({ type: 'patchConversation', id, patch }); await this.save(); }
  async updateMessage(messageId: string, patch: Partial<Message>) {
    const id = this.state.store.currentId; const c = id && this.state.store.byId[id]; if (!c) return;
    if (this.operation) throw new Error('انتظر نهاية التوليد قبل تغيير الفرع.');
    const index = c.messages.findIndex(m => m.id === messageId); if (index < 0) return;
    if (patch.activeVersion !== undefined) {
      if ((c.branches?.length ?? 0) >= 100) throw new Error('بلغت الفروع حد التخزين');
      const m = c.messages[index]; if (!m.versions || patch.activeVersion < 0 || patch.activeVersion >= m.versions.length) throw new Error('نسخة غير صالحة');
      let next = preserveBranch(c, this.deps.uuid(), 'قبل تبديل الرد');
      next = { ...next, messages: next.messages.slice(0, index + 1) };
      this.reduce({ type: 'put', conversation: next }); patch = { ...patch, content: m.versions[patch.activeVersion] };
    }
    this.reduce({ type: 'patchMessage', id: c.id, messageId, patch }); await this.save();
  }
  async restoreBranch(branchId: string) {
    const c = this.current(); if (!c || this.operation) throw new Error('لا يمكن تبديل الفرع أثناء الطلب.');
    if ((c.branches?.length ?? 0) >= 100) throw new Error('بلغت الفروع حد التخزين');
    const branch = c.branches?.find(b => b.id === branchId); if (!branch) throw new Error('الفرع غير موجود');
    const next = preserveBranch(c, this.deps.uuid(), 'قبل استعادة الفرع');
    this.reduce({ type: 'put', conversation: { ...next, messages: branch.messages.map(m => ({ ...m })) } }); await this.save();
  }
  private current() { return this.state.store.currentId ? this.state.store.byId[this.state.store.currentId] : null; }

  private streamParts(rawText: string, rawReasoning: string): { text: string; reasoning?: string } {
    const parsed = parseEmbeddedReasoning(rawText);
    const reasoning = [rawReasoning.trim(), ...parsed.reasoning].filter(Boolean).join('\n\n').trim();
    return reasoning ? { text: parsed.text, reasoning } : { text: parsed.text };
  }
  async cancelGeneration() {
    const op = this.operation; if (!op) return;
    // Flush the last coalesced tokens while the operation still owns its state.
    op.pacer?.flush();
    op.abort.abort();
    // Do not make the UI wait for a native promise that may never settle. The
    // admission lock remains until run() finally executes, but the partial
    // answer is immediately visible and durable as an incomplete response.
    if (op.epoch === this.epoch && this.state.store.byId[op.conversationId]) {
      const conversation = this.state.store.byId[op.conversationId];
      const assistant = op.assistantId ? conversation.messages.find(m => m.id === op.assistantId)
        : conversation.messages.find(m => m.role === 'assistant' && m.requestId === op.requestId);
      if (assistant) this.reduce({ type: 'patchMessage', id: op.conversationId, messageId: assistant.id, patch: { generationStatus: 'cancelled' } });
      const user = conversation.messages.find(m => m.requestId === op.requestId && m.role === 'user');
      if (user) this.reduce({ type: 'patchMessage', id: op.conversationId, messageId: user.id, patch: { generationStatus: 'cancelled' } });
      // Clear the UI-facing pending marker immediately so the cancelled turn
      // is no longer presented as an active response. Keep the private
      // operation lock until native cancellation/completion settles; new sends
      // remain refused while phase is stopping.
      this.set({ pending: null, phase: 'stopping', error: null });
      void this.save().catch(() => undefined);
    }
    if (op.route === 'local' && this.deps.cancelLocal) {
      // Keep the request admission lock until llama.rn confirms that the
      // native completion has settled. Otherwise the UI can accept a second
      // request while the native context is still busy.
      op.stopPromise ??= this.deps.cancelLocal().catch(() => undefined);
    }
  }
  sendMessage(content: string, attachments: ChatAttachment[] = [], progress?: AttachmentProgressCallback, features?: Partial<RequestFeatures>): Promise<SendResult> {
    return this.run({ kind: 'send', content, attachments, progress, features });
  }
  retryMessage(messageId: string): Promise<SendResult> { return this.run({ kind: 'retry', messageId }); }
  regenerateResponse(messageId: string): Promise<SendResult> { return this.run({ kind: 'regenerate', messageId }); }
  editUserMessage(messageId: string, content: string, attachments?: ChatAttachment[]): Promise<SendResult> { return this.run({ kind: 'edit', messageId, content, attachments }); }
  private async run(input: { kind: 'send' | 'retry' | 'regenerate' | 'edit'; content?: string; attachments?: ChatAttachment[]; messageId?: string; progress?: AttachmentProgressCallback; features?: Partial<RequestFeatures> }): Promise<SendResult> {
    const c = this.current(); if (!this.state.hydrated || !c || this.operation || this.modelLock) return { status: 'refused', accepted: false, reason: 'المحادثة غير جاهزة أو يوجد طلب قيد التنفيذ.' };
    let index = input.kind === 'send' ? c.messages.length : c.messages.findIndex(m => m.id === input.messageId);
    let originalAssistant: Message | undefined;
    if (input.kind === 'regenerate') { originalAssistant = c.messages[index]; if (originalAssistant?.role !== 'assistant') return { status: 'refused', accepted: false, reason: 'رد غير صالح' };
      index = c.messages.slice(0, index).findLastIndex(m => m.role === 'user'); }
    const source = c.messages[index];
    if (input.kind !== 'send' && source?.role !== 'user') return { status: 'refused', accepted: false, reason: 'سؤال غير صالح' };
    const attachments = (input.attachments ?? source?.attachments)?.map(normalizeAttachment);
    const text = input.content ?? source?.content ?? ''; if (!text.trim() && !attachments?.length) return { status: 'refused', accepted: false, reason: 'اكتب رسالة أو أرفق ملفاً أولاً.' };
    const messageText = text.trim() ? text : 'حلّل المرفق وأخبرني بمحتواه.';
    const target: Message = input.kind === 'retry' || input.kind === 'regenerate'
      ? { ...source, attachments: source?.attachments?.map(normalizeAttachment) }
      : { id: this.deps.uuid(), role: 'user', content: messageText, timestamp: Date.now(), ...(attachments ? { attachments } : {}) };
    if (input.kind === 'edit' && source?.attachmentSnapshot && JSON.stringify(target.attachments ?? []) === JSON.stringify(source.attachments ?? [])) target.attachmentSnapshot = source.attachmentSnapshot;
    const op: GenerationOperation = { requestId: this.deps.uuid(), conversationId: c.id, epoch: this.epoch, abort: new AbortController(), route: undefined };
    this.operation = op; this.set({ pending: { requestId: op.requestId, conversationId: c.id }, phase: 'submitting', error: null, notice: null }); // synchronous before FIRST await
    let accepted = false;
    let preparationTimedOut = false;
    let generationTimedOut = false;
    const owns = () => this.operation === op && this.epoch === op.epoch && !!this.state.store.byId[c.id] && !op.abort.signal.aborted;
    try {
      const preparation = buildRequest({ mode: this.state.connectionMode, model: this.state.activeModel, settings: this.state.modelSettings, target,
        before: c.messages.slice(0, index), reader: this.deps.reader, progress: input.progress, features: input.features, signal: op.abort.signal });
      const request = await awaitAbortablePreparation(preparation, op.abort.signal,
        this.state.modelSettings.contextPreparationTimeoutSeconds * 1000, () => { preparationTimedOut = true; op.abort.abort(); });
      op.route = request.route;
      if (request.budgetWarnings.length && op.epoch === this.epoch) this.set({ notice: request.budgetWarnings.join(' ') });
      if (!owns()) return { status: 'cancelled', accepted: false, reason: 'ألغي الطلب قبل الإرسال.' };
      const originalAttachments = target.attachments;
      const shouldPersistAttachments = () => owns() && this.state.saveHistory && this.state.store.byId[c.id]?.retention !== 'temporary';
      if (target.attachments?.length && this.deps.persistAttachments && shouldPersistAttachments()) {
        target.attachments = await awaitAbortablePreparation(
          this.deps.persistAttachments(target.attachments, shouldPersistAttachments),
          op.abort.signal,
          this.state.modelSettings.contextPreparationTimeoutSeconds * 1000,
          () => { preparationTimedOut = true; op.abort.abort(); },
        );
        if (!owns()) return { status: 'cancelled', accepted: false, reason: 'ألغي الطلب قبل حفظ المرفقات.' };
        if (!shouldPersistAttachments()) {
          target.attachments = originalAttachments;
          await this.deps.cleanupAttachments?.(this.data());
        }
      }
      const branch = this.state.store.byId[c.id];
      if ((branch.branches?.length ?? 0) >= 100 && input.kind !== 'send') throw new Error('branch-limit');
      if (originalAssistant && (originalAssistant.versions?.length ?? 1) >= 100) throw new Error('version-limit');
      target.attachmentSnapshot = request.snapshot; target.generationStatus = 'pending'; target.requestId = op.requestId;
      let next = this.state.store.byId[c.id];
      if (input.kind !== 'send') { next = preserveBranch(next, this.deps.uuid(), input.kind === 'edit' ? 'قبل تعديل السؤال' : 'قبل إعادة التوليد'); next = { ...next, messages: next.messages.slice(0, index) }; }
      this.reduce({ type: 'put', conversation: { ...next, title: !next.messages.length ? target.content.trim().replace(/\s+/g, ' ').slice(0, 56) : next.title, messages: [...next.messages, target], updatedAt: Date.now() } }); accepted = true;
      await this.save(); if (!owns()) throw new Error('cancelled');
      const assistantId = this.deps.uuid();
      op.assistantId = assistantId;
      let streamedText = '';
      let streamedReasoning = '';
      const applyDelta = (delta: GenerationDelta) => {
        if (!owns()) return;
        if (delta.text) streamedText += delta.text;
        if (delta.reasoning) streamedReasoning += delta.reasoning;
        this.set({ phase: delta.text ? 'streaming' : 'thinking' });
        const partial = this.streamParts(streamedText, streamedReasoning);
        this.reduce({ type: 'patchMessage', id: c.id, messageId: assistantId, patch: {
          content: partial.text, ...(partial.reasoning ? { reasoning: partial.reasoning } : {}), generationStatus: 'pending',
        } });
      };
      const pacer = new StreamPacer(applyDelta);
      op.pacer = pacer;
      const onDelta = (delta: GenerationDelta) => pacer.push(delta);
      const pendingAssistant: Message = { id: assistantId, role: 'assistant', content: '', timestamp: Date.now(), modelName: request.model.name, generationStatus: 'pending', requestId: op.requestId };
      this.reduce({ type: 'append', id: c.id, message: pendingAssistant });
      await this.save();
      this.set({ phase: 'thinking' });
      const hasImage = request.snapshot.inline.some((attachment) => attachment.type === 'image');
      // Local GGUF inference can spend a long time in prompt evaluation or
      // private reasoning before producing visible tokens. Do not apply the
      // short cloud-network deadline to on-device CPU/GPU generation.
      const defaultGenerationTimeoutMs = request.route === 'local'
        ? request.settings.localGenerationTimeoutSeconds * 1000
        : hasImage ? 300_000 : 90_000;
      const resolvedGenerationTimeoutMs = this.deps.resolveGenerationTimeoutMs?.(request.route, hasImage, request.settings);
      const generationTimeoutMs = Number.isFinite(resolvedGenerationTimeoutMs) && (resolvedGenerationTimeoutMs ?? 0) > 0
        ? resolvedGenerationTimeoutMs!
        : defaultGenerationTimeoutMs;
      if (op.abort.signal.aborted) throw new Error('cancelled');
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let abortListener: (() => void) | undefined;
      let abortError = new Error('cancelled');
      const abortPromise = new Promise<never>((_, reject) => {
        abortListener = () => reject(abortError);
        op.abort.signal.addEventListener('abort', abortListener, { once: true });
      });
      const generation = this.deps.generate(request, op.abort.signal, onDelta);
      op.generation = generation;
      const generated = await Promise.race([
        generation,
        abortPromise,
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => {
            op.pacer?.flush();
            generationTimedOut = true;
            abortError = new Error(hasImage
              ? 'انتهت مهلة تحليل الصورة (5 دقائق). تحقق من توافق النموذج وملف mmproj ثم أعد المحاولة.'
              : 'انتهت مهلة توليد الرد. أعد المحاولة أو اختر نموذجاً آخر.');
            op.abort.abort();
            if (op.route === 'local' && this.deps.cancelLocal) {
              // A timeout is a cancellation too: retain the controller's
              // admission lock until the native llama.rn completion settles.
              this.set({ phase: 'stopping', error: null });
              op.stopPromise ??= this.deps.cancelLocal().catch(() => undefined);
            }
            reject(abortError);
          }, generationTimeoutMs);
        }),
      ]).finally(() => {
        if (timeout) clearTimeout(timeout);
        if (abortListener) op.abort.signal.removeEventListener('abort', abortListener);
      });
      await pacer.drain();
      pacer.close();
      op.pacer = undefined;
      const generatedText = typeof generated === 'string' ? generated : generated.text;
      const generatedReasoning = typeof generated === 'string' ? undefined : generated.reasoning;
      const separated = separateEmbeddedReasoning(generatedText, generatedReasoning);
      const text = separated.text;
      const reasoning = separated.reasoning;
      if (!owns()) return { status: 'cancelled', accepted, reason: 'ألغي الطلب؛ النتيجة المتأخرة لم تحفظ.', conversationId: c.id, userMessageId: target.id };
      if (!text.trim()) throw new Error('empty');
      const versions = originalAssistant ? [...(originalAssistant.versions ?? [originalAssistant.content]), text] : undefined;
      const message: Message = { id: assistantId, role: 'assistant', content: text, timestamp: Date.now(), modelName: request.model.name,
        generationStatus: 'complete', requestId: op.requestId, ...(reasoning ? { reasoning } : {}), ...(versions ? { versions, activeVersion: versions.length - 1, feedback: null } : {}) };
      this.reduce({ type: 'patchMessage', id: c.id, messageId: target.id, patch: { generationStatus: 'complete' } });
      this.reduce({ type: 'patchMessage', id: c.id, messageId: assistantId, patch: message }); await this.save();
      if (!owns()) return { status: 'cancelled', accepted: true, reason: 'انتهى ملك الطلب؛ لم تُعرض النتيجة في النطاق الجديد.', requestId: op.requestId, conversationId: c.id, userMessageId: target.id };
      return { status: 'complete', accepted: true, requestId: op.requestId, conversationId: c.id, userMessageId: target.id, message };
    } catch (error) {
      if (op.pacer) {
        if (!op.abort.signal.aborted) op.pacer.flush();
        op.pacer.close();
        op.pacer = undefined;
      }
      const cancelled = (op.abort.signal.aborted && !preparationTimedOut && !generationTimedOut) || op.epoch !== this.epoch;
      const detail = error instanceof Error ? error.message : String(error);
      if (op.epoch === this.epoch && this.state.store.byId[c.id]) {
        if (accepted) {
          this.reduce({ type: 'patchMessage', id: c.id, messageId: target.id, patch: { generationStatus: cancelled ? 'cancelled' : 'failed' } });
          const current = this.state.store.byId[c.id];
          const assistant = current?.messages.find(message => message.role === 'assistant' && message.requestId === op.requestId);
          if (assistant) this.reduce({ type: 'patchMessage', id: c.id, messageId: assistant.id, patch: { generationStatus: cancelled ? 'cancelled' : 'failed' } });
        }
        if (this.state.store.currentId === c.id) this.set({
          phase: op.route === 'local' && op.stopPromise ? 'stopping' : cancelled ? 'cancelled' : 'error',
          error: cancelled ? null : generationTimedOut ? detail : `تعذر إرسال الرسالة أو حفظها: ${detail}. المسودة محفوظة لإعادة المحاولة دون تكرارها.`,
        });
        if (accepted) await this.save().catch(() => undefined);
      }
      return { status: cancelled ? 'cancelled' : 'failed', accepted, reason: cancelled ? 'ألغي الطلب' : this.state.error ?? 'فشل الطلب', requestId: op.requestId, conversationId: c.id, userMessageId: accepted ? target.id : undefined };
    } finally {
      if (op.stopPromise) await op.stopPromise;
      // A local cancellation can arrive while attachment staging is still
      // unwinding and before the native manager has registered its generation.
      // In that window cancelLocal() may settle immediately; keep admission
      // locked until the local generate() promise has also completed cleanup.
      if (op.route === 'local' && op.abort.signal.aborted && this.deps.cancelLocal && op.generation) {
        await op.generation.catch(() => undefined);
      }
      op.pacer?.close();
      op.pacer = undefined;
      if (this.operation === op) { this.operation = null;
        if (op.epoch === this.epoch) {
          if (accepted && op.abort.signal.aborted && this.state.store.byId[c.id]) {
            this.reduce({ type: 'patchMessage', id: c.id, messageId: target.id, patch: { generationStatus: 'cancelled' } });
            const assistant = this.state.store.byId[c.id].messages.find(message => message.role === 'assistant' && message.requestId === op.requestId);
            if (assistant) this.reduce({ type: 'patchMessage', id: c.id, messageId: assistant.id, patch: { generationStatus: 'cancelled' } });
            void this.save().catch(() => undefined);
          }
          this.set({ pending: null, phase: 'idle' });
        }
      }
    }
  }
  async importData(data: DataEnvelope, mode: 'merge' | 'replace') {
    if (this.operation) throw new Error('انتظر نهاية الطلب قبل الاستيراد.');
    if (!this.state.saveHistory || !this.state.hydrated) throw new Error('فعّل الحفظ واستعد النطاق قبل استيراد نسخة دائمة.');
    if (mode !== 'merge' && mode !== 'replace') throw new Error('وضع استيراد غير صالح');
    const epoch = this.epoch; const namespace = this.state.namespace;
    const current = this.data(); const merged = mode === 'replace' ? data : { ...data, conversations: [...current.conversations, ...data.conversations.filter(c => !this.state.store.byId[c.id])], modelSettings: { ...data.modelSettings, ...current.modelSettings } };
    const validated = envelopeSchema.parse(merged);
    await this.deps.repository.persist(namespace, validated);
    if (epoch === this.epoch) this.set({ store: chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: validated.conversations }), settingsByModel: validated.modelSettings,
      modelSettings: this.state.activeModel ? validated.modelSettings[this.state.activeModel.id] ?? { ...DEFAULT_MODEL_SETTINGS } : { ...DEFAULT_MODEL_SETTINGS } });
  }
  exportData() { return this.data() ?? emptyEnvelope(); }
}
