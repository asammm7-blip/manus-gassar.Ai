import { describe, it, expect, vi } from 'vitest';
import { ChatController, separateEmbeddedReasoning, type ChatDependencies } from '@/src/chat/chat-controller';
import { ChatRepository, dataKey, emptyEnvelope, namespaceFor, type Storage } from '@/src/chat/chat-repository';
import { chatReducer, EMPTY_STORE, DEFAULT_MODEL_SETTINGS, conversationSchema, selectConversations, type Conversation, type Message } from '@/src/chat/chat-data';
import { buildRequest, type BuiltRequest } from '@/src/chat/request-builder';
import { exportBackup, parseBackup, previewBackup } from '@/src/chat/backup';
import type { LocalModel } from '@/lib/local-model-manager';
// The production backup uses Expo's native secure RNG. Keep this pure unit-test
// suite independent of the native Expo module runtime.
const secureRandom = vi.hoisted(() => ({ next: 0 }));
vi.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => Uint8Array.from({ length }, () => (++secureRandom.next) & 0xff),
}));
import { normalizeAttachment, type PreparedInlineAttachment, type ChatAttachment } from '@/lib/attachment-service';
const model: LocalModel = { id: 'local-model', name: 'Local', path: '/owned/model.gguf', size: 20, type: 'language', isLoaded: true, isActive: true, version: '1', description: '', source: 'local' };
const cloud: LocalModel = { ...model, id: 'cloud-model', source: 'cloud', provider: 'gemini', remoteModel: 'configured-model', capabilities: { vision: true, thinking: false, tools: false, embeddings: false } };
const conversation = (id = 'A', messages: Message[] = []): Conversation => ({ id, title: id, messages, model, createdAt: 1, updatedAt: 1, retention: 'saved' });
const user = (id = 'u', content = 'question'): Message => ({ id, role: 'user', content, timestamp: 1 });
const assistant = (id = 'a', content = 'answer'): Message => ({ id, role: 'assistant', content, timestamp: 2 });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }
function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage: Storage = { getItem: vi.fn(async k => values.get(k) ?? null), setItem: vi.fn(async (k, v) => { values.set(k, v); }), removeItem: vi.fn(async k => { values.delete(k); }) };
  return { values, storage };
}
async function setup(generate: ChatDependencies['generate'] = vi.fn(async (_request: BuiltRequest, _signal: AbortSignal) => 'answer'), initial: Record<string, string> = {}, extra: Partial<ChatDependencies> = {}) {
  const m = memory(initial); const repo = new ChatRepository(m.storage); let n = 0;
  const c = new ChatController({ repository: repo, uuid: () => `uuid-${++n}`, generate, ...extra }); await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto');
  return { ...m, repo, c, generate: generate as any };
}
describe('production normalized reducer and selectors', () => {
  it('normalizes null and invalid attachment metadata without losing valid values', () => {
    expect(normalizeAttachment({ type: 'video', name: 'clip.mp4', data: {
      uri: 'file:///clip.mp4', mimeType: 'video/mp4', size: null as any, width: -1 as any, height: 720, duration: null as any,
    } })).toMatchObject({
      name: 'clip.mp4', data: { size: undefined, width: undefined, height: 720, duration: undefined },
    });
  });

  it('accepts legacy null attachment duration during schema hydration', () => {
    const parsed = conversationSchema.safeParse(conversation('legacy', [{ ...user(), attachments: [{
      type: 'video', name: 'clip.mp4', data: { uri: 'file:///clip.mp4', mimeType: 'video/mp4', duration: null as any },
    }] }]));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.messages[0].attachments?.[0].data.duration).toBeUndefined();
  });

  it('separates embedded think tags from visible assistant content', () => {
    expect(separateEmbeddedReasoning('<think>اختيار الخطة</think>\nالنتيجة النهائية')).toEqual({
      text: 'النتيجة النهائية', reasoning: 'اختيار الخطة',
    });
    expect(separateEmbeddedReasoning('النتيجة', 'تفكير صريح')).toEqual({ text: 'النتيجة', reasoning: 'تفكير صريح' });
  });

  it('separates llama channel thought output from the final answer', () => {
    const raw = '<|channel>thought\nThinking Process:\n1. تحليل التحية\n2. تجهيز رد ودود<channel|>أهلاً بك! كيف حالك؟';
    expect(separateEmbeddedReasoning(raw)).toEqual({
      text: 'أهلاً بك! كيف حالك؟',
      reasoning: 'Thinking Process:\n1. تحليل التحية\n2. تجهيز رد ودود',
    });
  });

  it('does not expose an open channel thought while streaming', async () => {
    const generate = vi.fn(async (_request: BuiltRequest, _signal: AbortSignal, onDelta?: (delta: { text?: string; reasoning?: string }) => void) => {
      onDelta?.({ text: '<|channel>thought\nتحليل جارٍ' });
      onDelta?.({ text: '<channel|>الإجابة النهائية' });
      return '<|channel>thought\nتحليل جارٍ<channel|>الإجابة النهائية';
    });
    const { c } = await setup(generate); const id = c.createNewConversation();
    await c.sendMessage('سؤال');
    expect(c.getSnapshot().store.byId[id].messages[1]).toMatchObject({ content: 'الإجابة النهائية', reasoning: 'تحليل جارٍ' });
  });

  it('updates one pending assistant message from streaming text and reasoning deltas', async () => {
    const generate = vi.fn(async (_request: BuiltRequest, _signal: AbortSignal, onDelta?: (delta: { text?: string; reasoning?: string }) => void) => {
      onDelta?.({ reasoning: 'تحليل ' }); onDelta?.({ reasoning: 'الخطة' });
      onDelta?.({ text: 'النتيجة ' }); onDelta?.({ text: 'النهائية' });
      return { text: 'النتيجة النهائية', reasoning: 'تحليل الخطة' };
    });
    const { c } = await setup(generate); const id = c.createNewConversation();
    const result = await c.sendMessage('سؤال'); expect(result.status).toBe('complete');
    const messages = c.getSnapshot().store.byId[id].messages;
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({ role: 'assistant', content: 'النتيجة النهائية', reasoning: 'تحليل الخطة', generationStatus: 'complete' });
  });

  it('updates one record across select-away/back and persists feedback/versions', () => {
    let state = chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: [conversation('A', [assistant()]), conversation('B')] });
    state = chatReducer(state, { type: 'patchMessage', id: 'A', messageId: 'a', patch: { content: 'new', feedback: 'up', versions: ['answer', 'new'], activeVersion: 1 } });
    state = chatReducer(state, { type: 'select', id: 'B' }); state = chatReducer(state, { type: 'select', id: 'A' });
    expect(state.byId[state.currentId!].messages[0]).toMatchObject({ content: 'new', feedback: 'up', activeVersion: 1 });
  });
  it('recent/pinned/favorite/archive/search are central selectors not array creation order', () => {
    const list = Array.from({ length: 6 }, (_, i) => ({ ...conversation(`${i}`), updatedAt: i + 1 })); list[0].pinned = true; list[2].favorite = true; list[3].archived = true;
    const s = chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: list });
    expect(selectConversations(s, { limit: 5 }).map(c => c.id)).toEqual(['0', '5', '4', '2', '1']);
    expect(selectConversations(s, { favorite: true }).map(c => c.id)).toEqual(['2']);
    expect(selectConversations(s, { archived: true, query: '3' }).map(c => c.id)).toEqual(['3']);
  });
  it('supports session-title-only search without changing the default content search', () => {
    const s = chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: [conversation('جلسة عامة', [user('u', 'عبارة خاصة')])] });
    expect(selectConversations(s, { query: 'عبارة خاصة', queryScope: 'title' })).toEqual([]);
    expect(selectConversations(s, { query: 'عبارة خاصة' }).map(c => c.id)).toEqual(['جلسة عامة']);
  });
  it('searches saved branch messages and attachment names/URLs while keeping title-only scope isolated', () => {
    const item: Conversation = {
      ...conversation('محادثة المشروع', [
        { ...user('main-message', 'السؤال الأصلي'), attachments: [{
          type: 'file', name: 'report-final.pdf',
          data: { uri: 'file:///report-final.pdf', name: 'report-final.pdf', mimeType: 'application/pdf' },
        }] },
      ]),
      branches: [{
        id: 'branch-search',
        label: 'فرع المراجعة',
        createdAt: 3,
        messages: [{
          ...user('branch-message', 'تفاصيل داخل الفرع'),
          attachments: [{ type: 'link', name: 'مصدر التقرير', data: { url: 'https://example.com/reference' } }],
        }],
      }],
    };
    const store = chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: [item] });

    expect(selectConversations(store, { query: 'تفاصيل داخل الفرع' }).map(value => value.id)).toEqual(['محادثة المشروع']);
    expect(selectConversations(store, { query: 'report-final.pdf' }).map(value => value.id)).toEqual(['محادثة المشروع']);
    expect(selectConversations(store, { query: 'https://example.com/reference' }).map(value => value.id)).toEqual(['محادثة المشروع']);
    expect(selectConversations(store, { query: 'report-final.pdf', queryScope: 'title' })).toEqual([]);
  });

  it('validates unique bounded tags and filters conversations by tag', () => {
    const tagged = { ...conversation('مشروع البحث'), tags: ['مشروع', 'مهم'] };
    const other = { ...conversation('محادثة أخرى'), tags: ['شخصي'] };
    const store = chatReducer(EMPTY_STORE, { type: 'hydrate', conversations: [tagged, other] });

    expect(selectConversations(store, { tag: 'مشروع' }).map(value => value.id)).toEqual(['مشروع البحث']);
    expect(selectConversations(store, { query: 'مهم' }).map(value => value.id)).toEqual(['مشروع البحث']);
    expect(selectConversations(store, { tag: 'مفقود' })).toEqual([]);
    expect(conversationSchema.safeParse({ ...tagged, tags: ['مكرر', 'مكرر'] }).success).toBe(false);
    expect(conversationSchema.safeParse({ ...tagged, tags: ['x'.repeat(33)] }).success).toBe(false);
    expect(conversationSchema.safeParse({ ...tagged, tags: Array.from({ length: 13 }, (_, index) => `وسم-${index}`) }).success).toBe(false);
  });

  it('rejects bad activeVersion/duplicate message IDs and malformed times', () => {
    expect(conversationSchema.safeParse(conversation('A', [{ ...assistant(), versions: ['a'], activeVersion: 2 }])).success).toBe(false);
    expect(conversationSchema.safeParse(conversation('A', [user(), user()])).success).toBe(false);
    expect(conversationSchema.safeParse({ ...conversation(), updatedAt: NaN }).success).toBe(false);
  });
});
describe('production controller hydration recovery', () => {
  it('marks interrupted assistant generations failed in the active transcript and every saved branch', async () => {
    const interrupted = { ...assistant('interrupted'), generationStatus: 'pending' as const };
    const active = conversation('restored', [user(), interrupted]);
    const withBranch = { ...active, branches: [{ id: 'branch-1', label: 'saved branch', createdAt: 3,
      messages: [user('branch-user'), { ...assistant('branch-interrupted'), generationStatus: 'pending' as const }] }] };
    const initial = { [dataKey('guest')]: JSON.stringify({ version: 2, conversations: [withBranch], modelSettings: {} }) };
    const { c } = await setup(undefined, initial);
    const restored = c.getSnapshot().store.byId.restored;
    expect(restored.messages[1].generationStatus).toBe('failed');
    expect(restored.branches?.[0].messages[1].generationStatus).toBe('failed');
  });
});

describe('production repository hydration and retention', () => {
  it('does not write empty data before deferred hydration; salvages without deleting old entries', async () => {
    const m = memory({ conversations: JSON.stringify([conversation(), { id: 'broken' }]) }); const gate = deferred<string | null>();
    vi.mocked(m.storage.getItem).mockImplementationOnce(() => gate.promise);
    const repo = new ChatRepository(m.storage); const loading = repo.hydrate('guest');
    expect(m.storage.setItem).not.toHaveBeenCalled(); gate.resolve(null); const result = await loading;
    expect(result.data.conversations.map(c => c.id)).toEqual(['A']); expect(result.warnings.length).toBe(1);
    expect(JSON.parse(m.values.get('conversations')!)).toHaveLength(2);
  });
  it.each(['{}', 'null', '{broken', '{"version":999,"conversations":[]}'])('never overwrites corrupt/unsupported %s', async raw => {
    const m = memory({ [dataKey('guest')]: raw }); const repo = new ChatRepository(m.storage);
    await expect(repo.hydrate('guest')).rejects.toThrow(); expect(m.storage.setItem).not.toHaveBeenCalled(); expect(m.values.get(dataKey('guest'))).toBe(raw);
  });
  it('serializes storage completions and deletion wins after older writes', async () => {
    const m = memory(); const repo = new ChatRepository(m.storage); await repo.hydrate('local:A');
    const gate = deferred<void>(); const original = m.storage.setItem;
    vi.mocked(m.storage.setItem).mockImplementationOnce(async (k, v) => { await gate.promise; m.values.set(k, v); });
    const p1 = repo.persist('local:A', { ...emptyEnvelope(), conversations: [conversation()] });
    const p2 = repo.persist('local:A', { ...emptyEnvelope(), conversations: [{ ...conversation(), title: 'new' }] });
    const p3 = repo.deleteConversation('local:A', 'A'); await Promise.resolve(); expect(m.storage.setItem).toHaveBeenCalledTimes(0);
    gate.resolve(); await Promise.all([p1, p2, p3]); expect(JSON.parse(m.values.get(dataKey('local:A'))!).conversations).toEqual([]); expect(original).toHaveBeenCalledTimes(3);
  });
  it('suppresses queued writes immediately after disabling policy even while storage awaits', async () => {
    const m = memory(); const repo = new ChatRepository(m.storage); await repo.hydrate('guest');
    const gate = deferred<string | null>(); vi.mocked(m.storage.getItem).mockImplementationOnce(() => gate.promise);
    const write = repo.persist('guest', { ...emptyEnvelope(), conversations: [conversation()] });
    await Promise.resolve(); const disable = repo.setSaveHistory(false); gate.resolve(null); await Promise.all([write, disable]);
    expect(m.values.has(dataKey('guest'))).toBe(false);
  });
  it('isolates A/B/guest and additive legacy migration never assigns unowned data to a logged-in account', async () => {
    const m = memory({ conversations: JSON.stringify([conversation('legacy')]), conversationHistory: '[]' }); const repo = new ChatRepository(m.storage);
    expect((await repo.hydrate(namespaceFor({ kind: 'local', id: 'A' }))).data.conversations).toEqual([]);
    await repo.persist('local:A', { ...emptyEnvelope(), conversations: [conversation('A')] });
    expect((await repo.hydrate('local:B')).data.conversations).toEqual([]);
    expect((await repo.hydrate('guest')).data.conversations[0].id).toBe('legacy');
    await repo.clear('local:A'); expect(m.values.has('conversations')).toBe(true); expect(m.values.has('conversationHistory')).toBe(true);
    await repo.clear('guest'); expect(m.values.has('conversations')).toBe(false); expect(m.values.has('conversationHistory')).toBe(false);
  });
  it('propagates write and clear failures', async () => {
    const m = memory(); const repo = new ChatRepository(m.storage); await repo.hydrate('guest'); vi.mocked(m.storage.setItem).mockRejectedValueOnce(new Error('disk'));
    await expect(repo.persist('guest', emptyEnvelope())).rejects.toThrow('disk');
    vi.mocked(m.storage.removeItem).mockRejectedValueOnce(new Error('disk')); await expect(repo.clear('guest')).rejects.toThrow('disk');
  });
  it('persists attachment metadata without binary Base64 payloads', async () => {
    const m = memory(); const repo = new ChatRepository(m.storage); await repo.hydrate('guest');
    const imageMessage: Message = { ...user(), attachments: [{ type: 'image', name: 'photo.png', data: { uri: 'file:///photo.png', mimeType: 'image/png', size: 4 } }], attachmentSnapshot: { version: 1, context: 'x'.repeat(2_100_000), inline: [{ type: 'image', name: 'photo.png', mimeType: 'image/png', base64: 'x'.repeat(30 * 1024 * 1024) }] } };
    const branched = { ...conversation('image', [imageMessage]), branches: [{ id: 'branch-1', label: 'before edit', createdAt: 3, messages: [{ ...imageMessage, id: 'branch-user', attachmentSnapshot: { version: 1 as const, context: 'branch context', inline: [{ type: 'image' as const, name: 'photo.png', mimeType: 'image/png', base64: 'branch-binary' }] } }] }] };
    await repo.persist('guest', { ...emptyEnvelope(), conversations: [branched] }); await repo.flush();
    const saved = JSON.parse(m.values.get(dataKey('guest'))!); expect(saved.conversations[0].messages[0].attachmentSnapshot).toMatchObject({ context: '', inline: [{ base64: '' }] });
    expect(saved.conversations[0].messages[0].attachments[0].data.uri).toBe('file:///photo.png');
    expect(saved.conversations[0].branches[0].messages[0].attachmentSnapshot).toMatchObject({ context: '', inline: [{ base64: '' }] });
    expect(saved.conversations[0].branches[0].messages[0].attachments[0].data.uri).toBe('file:///photo.png');
    const restored = await repo.hydrate('guest');
    expect(restored.data.conversations[0].branches?.[0].messages[0].attachments?.[0].data.uri).toBe('file:///photo.png');
  });
});
describe('production controller request ownership and branch semantics', () => {
  it('cancels attachment preparation before generation and rejects the late prepared payload', async () => {
    const gate = deferred<PreparedInlineAttachment[]>();
    const inline = vi.fn((_items: ChatAttachment[], _progress?: any, _signal?: AbortSignal) => gate.promise);
    const generate = vi.fn(async () => 'must not run');
    const m = memory();
    const repository = new ChatRepository(m.storage);
    const c = new ChatController({ repository, uuid: () => 'attachment-cancel', generate, reader: {
      extract: vi.fn(async () => []), inline,
    } });
    await c.switchIdentity({ kind: 'guest' });
    c.restoreModel(cloud, 'online');
    c.createNewConversation();
    const pending = c.sendMessage('describe image', [{ type: 'image', name: 'photo.png', data: { uri: 'file:///photo.png', mimeType: 'image/png', size: 10 } }]);
    await vi.waitFor(() => expect(inline).toHaveBeenCalledTimes(1));
    const signal = inline.mock.calls[0][2];
    if (!signal) throw new Error('AbortSignal was not passed to attachment preparation');
    expect(signal).toBeInstanceOf(AbortSignal);
    await c.cancelGeneration();
    expect(signal.aborted).toBe(true);
    gate.resolve([{ type: 'image', name: 'photo.png', mimeType: 'image/png', base64: 'late-payload' }]);
    expect((await pending).status).toBe('cancelled');
    expect(generate).not.toHaveBeenCalled();
  });

  it('settles cancellation while attachment extraction is still pending', async () => {
    const reading = deferred<{ name: string; text: string }[]>();
    const extract = vi.fn(() => reading.promise);
    const generate = vi.fn(async () => 'must-not-generate');
    const m = memory();
    const repository = new ChatRepository(m.storage);
    const c = new ChatController({ repository, uuid: () => 'preparation-cancel', generate: generate as any, reader: {
      extract, inline: vi.fn(async () => []),
    } });
    await c.switchIdentity({ kind: 'guest' });
    c.restoreModel(model, 'auto');
    c.createNewConversation();
    const pending = c.sendMessage('اقرأ المستند', [{ type: 'file', name: 'notes.txt', data: {
      uri: 'file:///notes.txt', mimeType: 'text/plain', size: 12,
    } }]);
    await vi.waitFor(() => expect(extract).toHaveBeenCalledTimes(1));

    await c.cancelGeneration();
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
    expect(c.getSnapshot().phase).toBe('idle');
    expect(generate).not.toHaveBeenCalled();

    // A native file read may finish after cancellation; its late value must be ignored.
    reading.resolve([{ name: 'notes.txt', text: 'late document text' }]);
    await Promise.resolve();
    expect(generate).not.toHaveBeenCalled();
  });

  it('persists a normalized attachment instead of failing on null duration', async () => {
    const m = memory(); const repo = new ChatRepository(m.storage); let n = 0;
    const c = new ChatController({ repository: repo, uuid: () => `attachment-${++n}`, generate: async () => 'answer', reader: {
      extract: async () => [], inline: async () => [{ type: 'image', name: 'photo.png', mimeType: 'image/png', base64: 'image-bytes' }],
    } });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(cloud, 'online'); const id = c.createNewConversation();
    const result = await c.sendMessage('صف الصورة', [{ type: 'image', name: 'photo.png', data: {
      uri: 'file:///photo.png', mimeType: 'image/png', size: null as any, duration: null as any,
    } }]);
    expect(result.status).toBe('complete'); await repo.flush();
    const saved = JSON.parse(m.values.get(dataKey('guest'))!);
    expect(saved.conversations.find((item: Conversation) => item.id === id).messages[0].attachments[0].data).not.toHaveProperty('duration');
  });

  it('releases the previous local model before activating a different model', async () => {
    const events: string[] = []; const m = memory(); const repo = new ChatRepository(m.storage);
    const localTwo = { ...model, id: 'local-model-two' };
    const c = new ChatController({ repository: repo, uuid: () => 'switch-id', generate: async () => 'answer',
      activate: async (next) => { events.push(`activate:${next.id}`); }, deactivate: async () => { events.push('deactivate'); },
    });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto'); await c.selectModel(cloud);
    c.restoreModel(model, 'auto'); await c.selectModel(localTwo);
    expect(events).toEqual(['deactivate', 'deactivate', 'activate:local-model-two']);
  });

  it('admits once before deferred attachment reads, late A completion never lands in B', async () => {
    const network = deferred<string>(); const reading = deferred<{ name: string; text: string }[]>();
    const m = memory(); const repo = new ChatRepository(m.storage); const generate = vi.fn(() => network.promise); let n = 0;
    const c = new ChatController({ repository: repo, uuid: () => `id-${++n}`, generate, reader: { extract: () => reading.promise, inline: async () => [] } });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto'); const a = c.createNewConversation();
    const pending = c.sendMessage('question', [{ type: 'file', name: 'x.txt', data: { name: 'x.txt', uri: 'file:///x', mimeType: 'text/plain', size: 1 } }]);
    expect(c.getSnapshot().pending?.conversationId).toBe(a);
    expect((await c.sendMessage('duplicate')).status).toBe('refused'); expect(generate).not.toHaveBeenCalled();
    const b = c.createNewConversation(); reading.resolve([{ name: 'x.txt', text: 'sentinel' }]);
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1)); network.resolve('answer-A'); await pending;
    expect(c.getSnapshot().store.byId[b].messages).toEqual([]); expect(c.getSnapshot().store.byId[a].messages.at(-1)?.content).toBe('answer-A');
  });
  it('deleted A stays deleted after an ignored late response', async () => {
    const gate = deferred<string>(); const s = await setup(vi.fn(() => gate.promise)); const a = s.c.createNewConversation(); const pending = s.c.sendMessage('q');
    await vi.waitFor(() => expect(s.generate).toHaveBeenCalled()); await s.c.deleteConversation(a); gate.resolve('late'); await pending; await s.repo.flush();
    expect(s.c.getSnapshot().store.byId[a]).toBeUndefined(); expect(JSON.parse(s.values.get(dataKey('guest'))!).conversations).toEqual([]);
  });
  it('reports a local generation timeout as a failure while native stop is still settling', async () => {
    const nativeStop = deferred<void>();
    const generate = vi.fn(async () => await new Promise<string>(() => undefined));
    const s = await setup(generate, {}, { cancelLocal: () => nativeStop.promise, resolveGenerationTimeoutMs: () => 1 });
    const c = s.c;
    const conversationId = c.createNewConversation();
    const pending = c.sendMessage('سؤال محلي');
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(c.getSnapshot().phase).toBe('stopping'));

    expect(c.getSnapshot().error).toContain('انتهت مهلة توليد الرد');
    expect(c.getSnapshot().store.byId[conversationId].messages[1].generationStatus).toBe('failed');
    expect((await c.sendMessage('طلب جديد')).status).toBe('refused');

    nativeStop.resolve();
    await expect(pending).resolves.toMatchObject({ status: 'failed' });
    expect(c.getSnapshot().phase).toBe('idle');
    expect(c.getSnapshot().error).toContain('انتهت مهلة توليد الرد');
  });

  it('cancel holds the native admission lock until old completion settles', async () => {
    const gate = deferred<string>(); const s = await setup(vi.fn(() => gate.promise)); const a = s.c.createNewConversation(); const pending = s.c.sendMessage('q');
    await vi.waitFor(() => expect(s.generate).toHaveBeenCalled()); await s.c.cancelGeneration();
    expect(s.c.getSnapshot().phase).toBe('stopping');
    expect(s.c.getSnapshot().pending).toBeNull();
    expect((await s.c.sendMessage('new')).status).toBe('refused'); await expect(s.c.selectModel(cloud)).rejects.toThrow(); gate.resolve('late'); expect((await pending).status).toBe('cancelled');
    expect(s.c.getSnapshot().store.byId[a].messages).toHaveLength(2); expect(s.c.getSnapshot().store.byId[a].messages[1].generationStatus).toBe('cancelled');
  });
  it('releases the controller admission lock after native stop settles even if inference promise never resolves', async () => {
    const m = memory();
    const repo = new ChatRepository(m.storage);
    const nativeStop = deferred<void>();
    const generate = vi.fn(async () => await new Promise<string>(() => undefined));
    let n = 0;
    const c = new ChatController({
      repository: repo,
      uuid: () => `stop-lock-${++n}`,
      generate: generate as any,
      cancelLocal: () => nativeStop.promise,
    });
    await c.switchIdentity({ kind: 'guest' });
    c.restoreModel(model, 'auto');
    const conversationId = c.createNewConversation();
    const first = c.sendMessage('first request');
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    await c.cancelGeneration();
    expect(c.getSnapshot().phase).toBe('stopping');
    expect((await c.sendMessage('must wait')).status).toBe('refused');
    nativeStop.resolve();
    expect((await first).status).toBe('cancelled');
    await vi.waitFor(() => expect(c.getSnapshot().phase).toBe('idle'));
    const second = c.sendMessage('second request');
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
    expect(c.getSnapshot().store.byId[conversationId].messages).toHaveLength(4);
    await c.cancelGeneration();
    expect((await second).status).toBe('cancelled');
  });
  it('stops native local inference before admitting work in a newly selected identity', async () => {
    const m = memory();
    const repository = new ChatRepository(m.storage);
    const nativeStop = deferred<void>();
    const generate = vi.fn()
      .mockImplementationOnce(async () => await new Promise<string>(() => undefined))
      .mockResolvedValue('new-identity-answer');
    let n = 0;
    const cancelLocal = vi.fn(() => nativeStop.promise);
    const c = new ChatController({
      repository,
      uuid: () => `identity-stop-${++n}`,
      generate: generate as any,
      cancelLocal,
    });
    await c.switchIdentity({ kind: 'guest' });
    c.restoreModel(model, 'auto');
    c.createNewConversation();
    const oldRequest = c.sendMessage('old identity request');
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));

    await c.switchIdentity({ kind: 'local', id: 'B' });
    expect(cancelLocal).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().namespace).toBe('local:B');
    c.createNewConversation();
    expect((await c.sendMessage('must wait for native stop')).status).toBe('refused');

    nativeStop.resolve();
    expect((await oldRequest).status).toBe('cancelled');
    await vi.waitFor(() => expect(c.getSnapshot().phase).toBe('idle'));
    expect((await c.sendMessage('new identity request')).status).toBe('complete');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('namespace switch rejects a late response and never shares an old draft/result', async () => {
    const gate = deferred<string>(); const s = await setup(vi.fn(() => gate.promise)); s.c.createNewConversation(); const pending = s.c.sendMessage('secret-A');
    await vi.waitFor(() => expect(s.generate).toHaveBeenCalled()); await s.c.switchIdentity({ kind: 'local', id: 'B' }); gate.resolve('late-A'); await pending;
    expect(s.c.getSnapshot().namespace).toBe('local:B'); expect(Object.values(s.c.getSnapshot().store.byId)).toEqual([]); expect(s.c.getSnapshot().error).toBeNull();
  });
  it('refuses before acceptance; failure after acceptance retries the same question once', async () => {
    const generate = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue('retry-answer'); const s = await setup(generate);
    s.c.createNewConversation(); s.c.restoreModel(null, 'offline'); expect(await s.c.sendMessage('draft')).toMatchObject({ accepted: false, status: 'failed' });
    s.c.restoreModel(model, 'auto'); const result = await s.c.sendMessage('original'); expect(result).toMatchObject({ accepted: true, status: 'failed' });
    const retried = await s.c.retryMessage(result.userMessageId!); expect(retried.status).toBe('complete');
    expect(s.c.getSnapshot().store.byId[s.c.getSnapshot().store.currentId!].messages.filter(m => m.role === 'user')).toHaveLength(1);
    expect(generate.mock.calls[1][0].history).toEqual([]); expect(generate.mock.calls[1][0].prompt).toBe('original');
  });
  it('regenerate old answer preserves full old branch, cuts contradictory tail, and restores it', async () => {
    const s = await setup(); const a = s.c.createNewConversation(); await s.c.sendMessage('q1'); const first = s.c.getSnapshot().store.byId[a].messages[1];
    await s.c.sendMessage('q2'); const old = s.c.getSnapshot().store.byId[a].messages;
    expect((await s.c.regenerateResponse(first.id)).status).toBe('complete'); const next = s.c.getSnapshot().store.byId[a];
    expect(next.messages).toHaveLength(2); expect(next.branches![0].messages).toEqual(old); expect(next.messages[1].versions).toEqual(['answer', 'answer']);
    await s.c.restoreBranch(next.branches![0].id); expect(s.c.getSnapshot().store.byId[a].messages).toEqual(old);
  });
  it('edit keeps original branch and settings/feedback survive selection and reload', async () => {
    const s = await setup(); const a = s.c.createNewConversation(); await s.c.sendMessage('old'); const u = s.c.getSnapshot().store.byId[a].messages[0];
    await s.c.editUserMessage(u.id, 'edited'); const edited = s.c.getSnapshot().store.byId[a]; expect(edited.messages[0].id).not.toBe(u.id); expect(edited.branches![0].messages[0].content).toBe('old');
    await s.c.updateMessage(edited.messages[1].id, { feedback: 'up' }); const b = s.c.createNewConversation(); s.c.selectConversation(a);
    expect(s.c.getSnapshot().store.byId[a].messages[1].feedback).toBe('up'); s.c.selectConversation(b); await s.repo.flush(); await s.c.switchIdentity({ kind: 'guest' });
    expect(s.c.getSnapshot().store.byId[a].messages[1].feedback).toBe('up');
  });
  it('zero conversation writes while no-save includes sends/regeneration/metadata/feedback and stays temporary after reenabling', async () => {
    const s = await setup(); await s.c.setSaveHistory(false); vi.mocked(s.storage.setItem).mockClear(); const a = s.c.createNewConversation(); await s.c.sendMessage('private');
    const assistant = s.c.getSnapshot().store.byId[a].messages[1]; await s.c.regenerateResponse(assistant.id); await s.c.updateMessage(s.c.getSnapshot().store.byId[a].messages[1].id, { feedback: 'up' });
    await s.c.updateConversation(a, { pinned: true, favorite: true, title: 'private-title' }); await s.repo.flush(); expect(s.storage.setItem).not.toHaveBeenCalled();
    await s.c.setSaveHistory(true); const b = s.c.createNewConversation(); await s.c.sendMessage('saved'); await s.repo.flush();
    const saved = JSON.parse(s.values.get(dataKey('guest'))!).conversations; expect(saved.map((c: Conversation) => c.id)).toEqual([b]); expect(JSON.stringify(saved)).not.toContain('private');
  });
  it('preexisting saved history does not absorb changes made while saving disabled', async () => {
    const s = await setup(); const a = s.c.createNewConversation(); await s.c.sendMessage('saved-before'); await s.c.setSaveHistory(false); await s.c.sendMessage('private-after');
    await s.c.setSaveHistory(true); const b = s.c.createNewConversation(); await s.c.sendMessage('new-saved'); await s.repo.flush();
    const saved: Conversation[] = JSON.parse(s.values.get(dataKey('guest'))!).conversations; expect(saved.find(c => c.id === a)!.messages).toHaveLength(2); expect(saved.find(c => c.id === b)!.messages).toHaveLength(2);
    expect(JSON.stringify(saved)).not.toContain('private-after');
  });
  it('fixed clock creation still uses independent UUIDs', async () => {
    const s = await setup(); vi.spyOn(Date, 'now').mockReturnValue(7); const ids = Array.from({ length: 50 }, () => s.c.createNewConversation());
    expect(new Set(ids).size).toBe(50); vi.restoreAllMocks(); await s.repo.flush();
  });
  it('one settings source updates send and regenerate immediately; rejected save is not success', async () => {
    const s = await setup(); const a = s.c.createNewConversation(); await s.c.updateModelSettings({ temperature: 0.12, nPredict: 33, systemInstructions: 'new-system' }); await s.c.sendMessage('q');
    expect(s.generate.mock.calls[0][0].settings).toMatchObject({ temperature: 0.12, nPredict: 33, systemInstructions: 'new-system' });
    await s.c.regenerateResponse(s.c.getSnapshot().store.byId[a].messages[1].id); expect(s.generate.mock.calls[1][0].settings.temperature).toBe(0.12);
    await s.c.selectModel(cloud); expect(s.c.getSnapshot().modelSettings.temperature).toBe(0.7); await s.c.selectModel(model); expect(s.c.getSnapshot().modelSettings.temperature).toBe(0.12);
    vi.mocked(s.storage.setItem).mockRejectedValueOnce(new Error('disk')); await expect(s.c.updateModelSettings({ temperature: 0.4 })).rejects.toThrow();
  });
});
describe('production unified builder and backup', () => {
  it('auto local stays local on regeneration, history is before target and attachment snapshot reused unchanged', async () => {
    const reader = { extract: vi.fn(async () => [{ name: 'a.txt', text: 'sentinel' }]), inline: vi.fn(async () => []) };
    const target: Message = { ...user(), attachments: [{ type: 'file', name: 'a.txt', data: { uri: 'file:///a', mimeType: 'text/plain', size: 1 } }] };
    const first = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader });
    const second = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: { ...target, attachmentSnapshot: first.snapshot }, before: [], reader });
    expect(first.route).toBe('local'); expect(second.prompt).toBe(first.prompt); expect(second.prompt).toContain('sentinel'); expect(second.history).toEqual([]); expect(reader.extract).toHaveBeenCalledTimes(1);
    const later = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: user('later'), before: [{ ...target, attachmentSnapshot: first.snapshot }, assistant()], reader });
    expect(later.history[0].content).toContain('sentinel');
    await expect(buildRequest({ mode: 'online', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader })).rejects.toThrow('لا تحويل');
  });
  it('missing or skipped original sources fail visibly rather than generating on metadata', async () => {
    const target: Message = { ...user(), attachments: [{ type: 'file', name: 'a.txt', data: { uri: 'file:///a', mimeType: 'text/plain', size: 1 } }] };
    await expect(buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader: { extract: async () => { throw new Error('missing'); }, inline: async () => [] } })).rejects.toThrow('missing');
    await expect(buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader: { extract: async () => [], inline: async () => [] } })).rejects.toThrow('جميع مصادر');
  });
  it('PDF/image snapshots remain in current and historic cloud payload and question exactly once', async () => {
    const image: Message = { ...user(), attachmentSnapshot: { version: 1, context: 'source', inline: [{ type: 'image', name: 'img', mimeType: 'image/png', base64: 'sentinel-bytes' }] } };
    const r = await buildRequest({ mode: 'auto', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target: image, before: [] }); expect(r.prompt).toBe('questionsource'); expect(r.history).toEqual([]); expect(r.attachments[0].base64).toBe('sentinel-bytes');
    const later = await buildRequest({ mode: 'auto', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target: user('2', 'next'), before: [image] }); expect(later.history[0].attachments?.[0].base64).toBe('sentinel-bytes');
    await expect(buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: image, before: [] })).rejects.toThrow('إسقاطه');
  });
  it('rebuilds stripped text-only extraction context from the durable attachment after repository reload', async () => {
    const reader = { extract: vi.fn(async () => [{ name: 'notes.txt', text: 'restored-document-text' }]), inline: vi.fn(async () => []) };
    const target: Message = { ...user(), attachments: [{ type: 'file', name: 'notes.txt', data: { uri: 'file:///notes.txt', mimeType: 'text/plain', size: 12 } }] };
    const first = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader });
    expect(first.prompt).toContain('restored-document-text');
    const m = memory(); const repo = new ChatRepository(m.storage); await repo.hydrate('guest');
    const savedMessage = { ...target, attachmentSnapshot: first.snapshot };
    await repo.persist('guest', { ...emptyEnvelope(), conversations: [{
      ...conversation('A', [savedMessage]),
      branches: [{ id: 'branch-1', label: 'saved branch', createdAt: 3, messages: [savedMessage] }],
    }] });
    const restoredEnvelope = await repo.hydrate('guest');
    const restoredConversation = restoredEnvelope.data.conversations[0];
    const restoredTarget = restoredConversation.messages[0];
    const restoredBranchMessage = restoredConversation.branches?.[0].messages[0];
    expect(restoredTarget.attachmentSnapshot).toMatchObject({ context: '', inline: [] });
    expect(restoredBranchMessage?.attachmentSnapshot).toMatchObject({ context: '', inline: [] });
    const restored = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: restoredTarget, before: [], reader });
    expect(restored.prompt).toContain('restored-document-text');
    const historical = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: user('next', 'follow-up'), before: [restoredTarget], reader });
    expect(historical.history[0].content).toContain('restored-document-text');
    const branched = await buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: user('branch-next', 'follow-up'), before: [restoredBranchMessage!], reader });
    expect(branched.history[0].content).toContain('restored-document-text');
    expect(reader.extract).toHaveBeenCalledTimes(4);
  });
  it('rehydrates image, PDF, audio and video payloads from durable files after repository reload', async () => {
    const cases: Array<{ type: ChatAttachment['type']; name: string; mimeType: string }> = [
      { type: 'image', name: 'photo.png', mimeType: 'image/png' },
      { type: 'file', name: 'report.pdf', mimeType: 'application/pdf' },
      { type: 'audio', name: 'voice.mp3', mimeType: 'audio/mpeg' },
      { type: 'video', name: 'clip.mp4', mimeType: 'video/mp4' },
    ];
    for (const item of cases) {
      const attachment: ChatAttachment = { type: item.type, name: item.name, data: { uri: `file:///${item.name}`, mimeType: item.mimeType, size: 4 } };
      const reader = {
        extract: vi.fn(async () => item.type === 'file' ? [{ name: item.name, text: 'pdf-extracted-text' }] : []),
        inline: vi.fn(async (items: ChatAttachment[]) => items.map(value => ({
          type: value.type === 'image' || value.type === 'camera' ? 'image' as const
            : value.type === 'audio' ? 'audio' as const
              : value.type === 'video' ? 'video' as const : 'file' as const,
          name: value.name || item.name, mimeType: value.data.mimeType || item.mimeType, base64: `rebuilt-${item.type}`,
        }))),
      };
      const target: Message = { ...user(item.type), attachments: [attachment] };
      const first = await buildRequest({ mode: 'online', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader });
      expect(first.attachments[0].base64).toBe(`rebuilt-${item.type}`);
      const m = memory(); const repository = new ChatRepository(m.storage); await repository.hydrate('guest');
      await repository.persist('guest', { ...emptyEnvelope(), conversations: [conversation(item.type, [{ ...target, attachmentSnapshot: first.snapshot }])] });
      const restored = (await repository.hydrate('guest')).data.conversations[0].messages[0];
      expect(restored.attachments?.[0].data.uri).toBe(`file:///${item.name}`);
      expect(restored.attachmentSnapshot?.inline[0].base64).toBe('');
      const rebuilt = await buildRequest({ mode: 'online', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target: restored, before: [], reader });
      expect(rebuilt.attachments[0].base64).toBe(`rebuilt-${item.type}`);
      expect(reader.inline).toHaveBeenCalledTimes(2);
      if (item.type === 'file') expect(rebuilt.prompt).toContain('pdf-extracted-text');
    }
  });
  it('rebuilds a binary snapshot stripped by persistence from the original attachment', async () => {
    const reader = { extract: vi.fn(async () => []), inline: vi.fn(async () => [{ type: 'image' as const, name: 'img', mimeType: 'image/png', base64: 'rebuilt' }]) };
    const target: Message = { ...user(), attachments: [{ type: 'image', name: 'img', data: { uri: 'file:///img', mimeType: 'image/png', size: 1 } }], attachmentSnapshot: { version: 1, context: '', inline: [{ type: 'image', name: 'img', mimeType: 'image/png', base64: '' }] } };
    const r = await buildRequest({ mode: 'online', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target, before: [], reader });
    expect(r.attachments[0].base64).toBe('rebuilt'); expect(reader.inline).toHaveBeenCalledTimes(1);
  });
  it('accepts audio and video through Gemini and rejects local video explicitly', async () => {
    const reader = { extract: vi.fn(async () => []), inline: vi.fn(async (items: ChatAttachment[]): Promise<PreparedInlineAttachment[]> => items.map((item) => ({ type: item.type === 'audio' ? 'audio' as const : 'video' as const, name: item.name || 'media', mimeType: item.data.mimeType || 'application/octet-stream', base64: 'media-bytes' }))) };
    const audio: Message = { ...user('audio'), attachments: [{ type: 'audio', name: 'voice.mp3', data: { uri: 'file:///voice.mp3', mimeType: 'audio/mpeg', size: 4 } }] };
    const video: Message = { ...user('video'), attachments: [{ type: 'video', name: 'clip.mp4', data: { uri: 'file:///clip.mp4', mimeType: 'video/mp4', size: 4 } }] };
    expect((await buildRequest({ mode: 'online', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target: audio, before: [], reader })).attachments[0].type).toBe('audio');
    expect((await buildRequest({ mode: 'online', model: cloud, settings: DEFAULT_MODEL_SETTINGS, target: video, before: [], reader })).attachments[0].type).toBe('video');
    await expect(buildRequest({ mode: 'auto', model, settings: DEFAULT_MODEL_SETTINGS, target: video, before: [], reader })).rejects.toThrow('إرسال الفيديو المباشر غير مدعوم');
  });
  it('roundtrips actual branches/feedback/settings and strips unrelated secret fields', () => {
    const c = { ...conversation('A', [{ ...assistant(), feedback: 'up' as const, versions: ['a', 'b'], activeVersion: 1 }]), branches: [{ id: 'branch', label: 'old', createdAt: 1, messages: [user()] }] };
    const data = { ...emptyEnvelope(), conversations: [c], modelSettings: { m: DEFAULT_MODEL_SETTINGS }, token: 'secret-token', apiKey: 'secret-key' };
    const text = exportBackup(data); expect(text).not.toContain('secret-'); const parsed = parseBackup(text); expect(parsed.data.conversations[0]).toEqual(c); expect(previewBackup(text)).toMatchObject({ conversations: 1, messages: 1, branches: 1, modelSettings: 1 });
    expect(() => parseBackup(text.replace('"version":1', '"version":999'))).toThrow(); expect(() => parseBackup('{}')).toThrow();
  });
});
