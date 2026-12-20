import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatController } from '@/src/chat/chat-controller';
import { ChatRepository, dataKey, emptyEnvelope } from '@/src/chat/chat-repository';
import { DEFAULT_MODEL_SETTINGS, type Conversation } from '@/src/chat/chat-data';
import { exportBackup, parseBackup, previewBackup, MAX_BACKUP_BYTES } from '@/src/chat/backup';
import type { LocalModel } from '@/lib/local-model-manager';
const mocked = vi.hoisted(() => ({ values: new Map<string, string>(), storage: {
  getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn(), getAllKeys: vi.fn(),
}, uuid: 0 }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: mocked.storage }));
vi.mock('expo-crypto', () => ({ randomUUID: () => `draft-${++mocked.uuid}`, CryptoDigestAlgorithm: { SHA256: 'sha256' },
  digestStringAsync: vi.fn(async (_algorithm: string, value: string) => `fixture-hash:${value}`) }));
const model: LocalModel = { id: 'm', name: 'Local', path: '/owned/m.gguf', size: 1, type: 'language', isLoaded: true,
  isActive: true, source: 'local', version: '1', description: '' };
const convo = (id: string, text = id): Conversation => ({ id, title: text, messages: [{ id: `${id}-u`, role: 'user', content: text, timestamp: 1 }],
  model, createdAt: 1, updatedAt: 1, retention: 'saved' });
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
beforeEach(() => {
  vi.resetModules(); mocked.values.clear(); mocked.uuid = 0;
  mocked.storage.getItem.mockReset().mockImplementation(async (key: string) => mocked.values.get(key) ?? null);
  mocked.storage.setItem.mockReset().mockImplementation(async (key: string, value: string) => { mocked.values.set(key, value); });
  mocked.storage.removeItem.mockReset().mockImplementation(async (key: string) => { mocked.values.delete(key); });
  mocked.storage.getAllKeys.mockReset().mockImplementation(async () => [...mocked.values.keys()]);
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
async function controller() {
  const repo = new ChatRepository(mocked.storage); let id = 0;
  const c = new ChatController({ repository: repo, uuid: () => `id-${++id}`, generate: async () => 'reply' });
  await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto'); return { c, repo };
}
describe('production per-model settings storage', () => {
  it('central defaults are independent and reset persists the same defaults', async () => {
    const store = await import('@/lib/model-settings-storage');
    const a = await store.getModelSettings('one'); a.temperature = 0;
    expect(await store.getModelSettings('two')).toEqual(DEFAULT_MODEL_SETTINGS);
    await store.saveModelSettings('one', { ...DEFAULT_MODEL_SETTINGS, temperature: 0.1 });
    await store.resetModelSettings('one'); expect(await store.getModelSettings('one')).toEqual(DEFAULT_MODEL_SETTINGS);
    await store.deleteModelSettings('one'); expect(await store.getModelSettings('one')).toEqual(DEFAULT_MODEL_SETTINGS);
  });
  it('fills new runtime controls when reading legacy per-model settings', async () => {
    const store = await import('@/lib/model-settings-storage');
    mocked.values.set('gassar_model_settings_v2:guest:legacy-runtime', JSON.stringify({ temperature: 0.3, nPredict: 3072 }));
    const settings = await store.getModelSettings('legacy-runtime');
    expect(settings).toMatchObject({ temperature: 0.3, nPredict: 3072, nCtx: 6144, nGpuLayers: -1, localGenerationTimeoutSeconds: 900, attachmentTimeoutSeconds: 300, contextPreparationTimeoutSeconds: 180 });
  });
  it('A/B/guest are isolated and guest-only legacy reads never delete originals', async () => {
    const store = await import('@/lib/model-settings-storage');
    mocked.values.set('modelSettings', JSON.stringify({ temperature: 0.2 }));
    mocked.values.set('gassar_model_settings_m', JSON.stringify({ temperature: 0.3 }));
    expect((await store.getModelSettings('m')).temperature).toBe(0.3);
    expect((await store.getModelSettings('m')).xtcProbability).toBe(0);
    expect((await store.getModelSettings('m', 'local:B')).temperature).toBe(0.7);
    await store.saveModelSettings('m', { ...DEFAULT_MODEL_SETTINGS, temperature: 0.4 }, 'local:A');
    expect((await store.getModelSettings('m', 'local:A')).temperature).toBe(0.4);
    expect((await store.getModelSettings('m', 'local:B')).temperature).toBe(0.7);
    expect(mocked.values.has('modelSettings')).toBe(true); expect(mocked.values.has('gassar_model_settings_m')).toBe(true);
  });
  it('invalid/read/write/remove errors reject rather than claiming success and queue recovers', async () => {
    const store = await import('@/lib/model-settings-storage');
    expect(() => store.saveModelSettings('m', { ...DEFAULT_MODEL_SETTINGS, topP: NaN })).toThrow();
    mocked.values.set('gassar_model_settings_v2:guest:m', '{broken');
    await expect(store.getModelSettings('m')).rejects.toThrow(); mocked.values.clear();
    mocked.storage.getItem.mockRejectedValueOnce(new Error('read')); await expect(store.getModelSettings('m')).rejects.toThrow('read');
    mocked.storage.setItem.mockRejectedValueOnce(new Error('write')); await expect(store.saveModelSettings('m', DEFAULT_MODEL_SETTINGS)).rejects.toThrow('write');
    await store.saveModelSettings('m', DEFAULT_MODEL_SETTINGS);
    mocked.storage.removeItem.mockRejectedValueOnce(new Error('remove')); await expect(store.deleteModelSettings('m')).rejects.toThrow('remove');
    expect(await store.getModelSettings('m')).toEqual(DEFAULT_MODEL_SETTINGS);
  });
  it('deleting A waits in-flight writes, suppresses queued writes, preserves B and legacy', async () => {
    const store = await import('@/lib/model-settings-storage'); const gate = deferred<void>();
    mocked.storage.setItem.mockImplementationOnce(async (key, value) => { await gate.promise; mocked.values.set(key, value); });
    const first = store.saveModelSettings('m', DEFAULT_MODEL_SETTINGS, 'local:A');
    await vi.waitFor(() => expect(mocked.storage.setItem).toHaveBeenCalledTimes(1));
    const queued = store.saveModelSettings('m2', DEFAULT_MODEL_SETTINGS, 'local:A');
    const queuedError = expect(queued).rejects.toThrow('محذوف');
    mocked.values.set('conversations', 'legacy'); await store.saveModelSettings('m', DEFAULT_MODEL_SETTINGS, 'local:B');
    const deletion = store.deleteModelSettingsNamespace('local:A'); gate.resolve(); await Promise.all([first, queuedError, deletion]);
    await store.allowModelSettingsNamespaceRecreation('local:A');
    expect([...mocked.values.keys()].some(key => key.startsWith('gassar_model_settings_v2:local:A:'))).toBe(false);
    expect(mocked.values.has('gassar_model_settings_v2:local:B:m')).toBe(true); expect(mocked.values.get('conversations')).toBe('legacy');
  });
  it('only recreates a settings namespace after successful deletion and explicit activation', async () => {
    const store = await import('@/lib/model-settings-storage');
    await store.saveModelSettings('m', { ...DEFAULT_MODEL_SETTINGS, temperature: 0.2 }, 'local:A');
    await store.deleteModelSettingsNamespace('local:A');
    await expect(store.getModelSettings('m', 'local:A')).rejects.toThrow('محذوف');
    await expect(store.saveModelSettings('m', DEFAULT_MODEL_SETTINGS, 'local:A')).rejects.toThrow('محذوف');

    await store.allowModelSettingsNamespaceRecreation('local:A');
    expect(await store.getModelSettings('m', 'local:A')).toEqual(DEFAULT_MODEL_SETTINGS);
    await store.saveModelSettings('m', { ...DEFAULT_MODEL_SETTINGS, temperature: 0.4 }, 'local:A');
    expect((await store.getModelSettings('m', 'local:A')).temperature).toBe(0.4);
  });
  it('keeps a settings namespace tombstoned when namespace removal fails', async () => {
    const store = await import('@/lib/model-settings-storage');
    mocked.values.set('gassar_model_settings_v2:local:A:m', JSON.stringify(DEFAULT_MODEL_SETTINGS));
    mocked.storage.removeItem.mockRejectedValueOnce(new Error('disk'));
    await expect(store.deleteModelSettingsNamespace('local:A')).rejects.toThrow('disk');
    await expect(store.allowModelSettingsNamespaceRecreation('local:A')).rejects.toThrow('اكتمال حذفه');
    await expect(store.getModelSettings('m', 'local:A')).rejects.toThrow('محذوف');
  });
  it('activation cannot read a later namespace; late settings read/save never mutates B', async () => {
    const reading = deferred<typeof DEFAULT_MODEL_SETTINGS>(); const saving = deferred<void>();
    const readSettings = vi.fn(async (_id: string, namespace: string) => namespace === 'local:A' ? reading.promise : { ...DEFAULT_MODEL_SETTINGS });
    const saveSettings = vi.fn(async () => saving.promise);
    const activate = vi.fn(async () => undefined);
    const c = new ChatController({ repository: new ChatRepository(mocked.storage), uuid: () => 'id', generate: async () => '',
      activate, readSettings, saveSettings });
    await c.switchIdentity({ kind: 'local', id: 'A' }); const selecting = c.selectModel(model);
    await vi.waitFor(() => expect(readSettings).toHaveBeenCalledWith('m', 'local:A'));
    await c.switchIdentity({ kind: 'local', id: 'B' }); reading.resolve({ ...DEFAULT_MODEL_SETTINGS }); await selecting;
    expect(activate).not.toHaveBeenCalled();
    c.restoreModel(model, 'auto'); const switching = c.switchIdentity({ kind: 'local', id: 'A' });
    await vi.waitFor(() => expect(readSettings).toHaveBeenCalledWith('m', 'local:A'));
    await c.switchIdentity({ kind: 'local', id: 'B' }); reading.resolve({ ...DEFAULT_MODEL_SETTINGS, temperature: 0.1 }); await switching;
    expect(c.getSnapshot().modelSettings.temperature).toBe(0.7);
    const update = c.updateModelSettings({ temperature: 0.2 }); expect(saveSettings).toHaveBeenCalledWith('m', expect.objectContaining({ temperature: 0.2 }), 'local:B');
    await c.switchIdentity({ kind: 'guest' }); saving.resolve(); await update;
    expect(c.getSnapshot().namespace).toBe('guest'); expect(c.getSnapshot().modelSettings.temperature).toBe(0.7);
  });
});
describe('production identity and owned deletion', () => {
  async function auth() {
    const { authService } = await import('@/lib/auth-service');
    const a = { id: 'A', name: 'A', email: 'a@fixture.invalid', createdAt: 1, lastLogin: 1 };
    const b = { ...a, id: 'B', name: 'B', email: 'b@fixture.invalid' };
    mocked.values.set('gassar_auth_session', JSON.stringify({ user: a, token: 'fixture-only', expiresAt: Date.now() + 10000 }));
    mocked.values.set(`gassar_user_${a.email}`, JSON.stringify({ user: a, password: 'fixture-hash:pw' }));
    mocked.values.set(`gassar_user_${b.email}`, JSON.stringify({ user: b, password: 'fixture-hash:pw' }));
    await authService.initialize(); return { authService, a, b };
  }
  it('login A/B/guest signals actual local identities; failed session persistence does not publish B', async () => {
    const { authService, b } = await auth(); const seen: string[] = [];
    authService.subscribeIdentity(i => { seen.push(i.kind === 'guest' ? 'guest' : i.id); });
    mocked.storage.setItem.mockImplementationOnce(async (key, value) => { mocked.values.set(key, value); }).mockRejectedValueOnce(new Error('disk'));
    const logging = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(authService.login(b.email, 'pw')).rejects.toThrow('disk'); expect(authService.getDataIdentity()).toEqual({ kind: 'local', id: 'A' }); expect(seen).toEqual([]);
    await authService.login(b.email, 'pw'); await authService.logout(); expect(seen).toEqual(['B', 'guest']); logging.mockRestore();
  });
  it('logout hides A immediately even when session removal fails', async () => {
    const { authService } = await auth(); const seen = vi.fn(); authService.subscribeIdentity(seen);
    mocked.storage.removeItem.mockRejectedValueOnce(new Error('disk')); vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(authService.logout()).rejects.toThrow('disk'); expect(seen).toHaveBeenCalledWith({ kind: 'guest' }); expect(authService.getCurrentUser()).toBeNull();
  });
  it('delete A fences queued repository writes and never deletes/logs out B signed in while cleanup waits', async () => {
    const { authService, a, b } = await auth(); const repo = new ChatRepository(mocked.storage); await repo.hydrate('local:A');
    authService.subscribeDataDeletion(i => repo.deleteNamespace(i.kind === 'guest' ? 'guest' : `local:${i.id}`));
    const gate = deferred<void>(); mocked.storage.setItem.mockImplementationOnce(async (key, value) => { await gate.promise; mocked.values.set(key, value); });
    const first = repo.persist('local:A', { ...emptyEnvelope(), conversations: [convo('A')] });
    await vi.waitFor(() => expect(mocked.storage.setItem).toHaveBeenCalled());
    const queued = repo.persist('local:A', { ...emptyEnvelope(), conversations: [convo('A2')] });
    mocked.values.set(dataKey('local:B'), JSON.stringify({ ...emptyEnvelope(), conversations: [convo('B')] }));
    mocked.values.set('conversations', 'legacy'); const deleting = authService.deleteAccount();
    expect(authService.getDataIdentity()).toEqual({ kind: 'guest' }); await authService.login(b.email, 'pw');
    gate.resolve(); await Promise.all([deleting, first, queued]);
    expect(mocked.values.has(dataKey('local:A'))).toBe(false); expect(mocked.values.has(`gassar_user_${a.email}`)).toBe(false);
    expect(mocked.values.has(dataKey('local:B'))).toBe(true); expect(mocked.values.get('conversations')).toBe('legacy');
    expect(authService.getDataIdentity()).toEqual({ kind: 'local', id: 'B' });
    expect(JSON.parse(mocked.values.get('gassar_auth_session')!).user.id).toBe('B');
  });
  it('old hydration read cannot override a synchronous no-save decision', async () => {
    const repo = new ChatRepository(mocked.storage); const gate = deferred<string | null>();
    mocked.storage.getItem.mockImplementationOnce(() => gate.promise); const loading = repo.hydrate('guest');
    await vi.waitFor(() => expect(mocked.storage.getItem).toHaveBeenCalled());
    const disabled = repo.setSaveHistory(false); gate.resolve('true'); expect((await loading).saveHistory).toBe(false); await disabled;
    await repo.persist('guest', { ...emptyEnvelope(), conversations: [convo('private')] }); expect(mocked.values.has(dataKey('guest'))).toBe(false);
  });
  it('allows explicit namespace recreation only after removal, without resurrecting old conversations', async () => {
    const repo = new ChatRepository(mocked.storage);
    mocked.values.set(dataKey('local:A'), JSON.stringify({ ...emptyEnvelope(), conversations: [convo('old-A')] }));
    await repo.hydrate('local:A');
    await repo.deleteNamespace('local:A');
    await expect(repo.hydrate('local:A')).rejects.toThrow('النطاق محذوف');
    await repo.allowNamespaceRecreation('local:A');
    const hydrated = await repo.hydrate('local:A');
    expect(hydrated.data.conversations).toEqual([]);
    expect(mocked.values.has(dataKey('local:A'))).toBe(false);
    await repo.persist('local:A', { ...emptyEnvelope(), conversations: [convo('new-A')] });
    expect(JSON.parse(mocked.values.get(dataKey('local:A'))!).conversations.map((item: Conversation) => item.id)).toEqual(['new-A']);
  });

  it('keeps the namespace tombstoned when storage deletion fails', async () => {
    const repo = new ChatRepository(mocked.storage);
    await repo.hydrate('local:A');
    mocked.storage.removeItem.mockRejectedValueOnce(new Error('disk'));
    await expect(repo.deleteNamespace('local:A')).rejects.toThrow('disk');
    await expect(repo.allowNamespaceRecreation('local:A')).rejects.toThrow('حذف بياناته');
    await expect(repo.hydrate('local:A')).rejects.toThrow('النطاق محذوف');
  });
});
describe('production controller additional async ownership edges', () => {
  it('local GGUF generation is not cancelled by the short cloud deadline', async () => {
    vi.useFakeTimers();
    const gate = deferred<string>();
    const repo = new ChatRepository(mocked.storage);
    const c = new ChatController({
      repository: repo,
      uuid: (() => { let n = 0; return () => `long-local-${++n}`; })(),
      generate: () => gate.promise,
    });
    await c.switchIdentity({ kind: 'guest' });
    c.restoreModel(model, 'auto');
    const conversationId = c.createNewConversation();
    const pending = c.sendMessage('اشرح بالتفصيل');
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    await vi.advanceTimersByTimeAsync(90_001);
    expect(c.getSnapshot().pending?.conversationId).toBe(conversationId);
    expect(c.getSnapshot().phase).toBe('thinking');
    gate.resolve('اكتمل الرد الطويل');
    await expect(pending).resolves.toMatchObject({ status: 'complete' });
  });

  it('cancellation marks the assistant incomplete immediately without waiting for a stuck generator', async () => {
    const gate = deferred<string>();
    const repo = new ChatRepository(mocked.storage);
    const c = new ChatController({
      repository: repo,
      uuid: (() => { let n = 0; return () => `cancel-${++n}`; })(),
      generate: async (_request, _signal, onDelta) => { onDelta?.({ text: 'جزء محفوظ' }); return gate.promise; },
    });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto');
    const conversationId = c.createNewConversation();
    const pending = c.sendMessage('سؤال');
    await vi.waitFor(() => expect(c.getSnapshot().store.byId[conversationId].messages).toHaveLength(2));
    await c.cancelGeneration();
    const assistant = c.getSnapshot().store.byId[conversationId].messages.find(message => message.role === 'assistant');
    expect(assistant?.generationStatus).toBe('cancelled');
    expect(assistant?.content).toBe('جزء محفوظ');
    expect(c.getSnapshot().pending).toBeNull();
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
    // The native/provider promise may remain unresolved even after cancellation.
    gate.resolve('نتيجة متأخرة لا يجب حفظها');
  });

  it('local cancellation keeps the admission lock until the generate promise finishes staging cleanup', async () => {
    const gate = deferred<string>();
    const repo = new ChatRepository(mocked.storage);
    const generate = vi.fn(async () => gate.promise);
    const cancelLocal = vi.fn(async () => undefined);
    const c = new ChatController({
      repository: repo,
      uuid: (() => { let n = 0; return () => `local-cancel-${++n}`; })(),
      generate,
      cancelLocal,
    });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto');
    const conversationId = c.createNewConversation();
    const pending = c.sendMessage('سؤال محلي');
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    await c.cancelGeneration();
    expect(cancelLocal).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().store.byId[conversationId].messages.find(message => message.role === 'assistant')?.generationStatus).toBe('cancelled');
    const overlapping = await c.sendMessage('طلب ثانٍ');
    expect(overlapping).toMatchObject({ status: 'refused', accepted: false });
    gate.resolve('نتيجة متأخرة لا تحفظ');
    await expect(pending).resolves.toMatchObject({ status: 'cancelled' });
    expect((await c.sendMessage('بعد اكتمال التنظيف')).status).not.toBe('refused');
  });

  it('A failure never puts its error onto B while A failed question remains retryable', async () => {
    const gate = deferred<string>(); const repo = new ChatRepository(mocked.storage); let n = 0;
    const c = new ChatController({ repository: repo, uuid: () => `r-${++n}`, generate: () => gate.promise });
    await c.switchIdentity({ kind: 'guest' }); c.restoreModel(model, 'auto'); const a = c.createNewConversation(); const pending = c.sendMessage('A-only');
    await vi.waitFor(() => expect(c.getSnapshot().store.byId[a].messages).toHaveLength(2)); await repo.flush();
    const b = c.createNewConversation(); gate.reject(new Error('network')); expect((await pending).status).toBe('failed');
    expect(c.getSnapshot().store.byId[a].messages[1].generationStatus).toBe('failed'); expect(c.getSnapshot().store.byId[b].messages).toEqual([]); expect(c.getSnapshot().error).toBeNull();
  });
  it('failed no-save policy write remains disabled across later identity hydration', async () => {
    const { c } = await controller(); mocked.values.set('gassar_save_history', 'true');
    mocked.storage.setItem.mockRejectedValue(new Error('disk')); await expect(c.setSaveHistory(false)).rejects.toThrow();
    await c.switchIdentity({ kind: 'local', id: 'B' }); expect(c.getSnapshot().saveHistory).toBe(false);
  });
  it('final persistence wait cannot return a successful generation to a later identity', async () => {
    const { c, repo } = await controller(); c.createNewConversation(); await repo.flush();
    const gate = deferred<void>(); let writes = 0;
    mocked.storage.setItem.mockImplementation(async (key, value) => { if (key === dataKey('guest') && ++writes === 2) await gate.promise; mocked.values.set(key, value); });
    const pending = c.sendMessage('A'); await vi.waitFor(() => expect(writes).toBe(2));
    const switching = c.switchIdentity({ kind: 'local', id: 'B' }); gate.resolve(); expect((await pending).status).toBe('cancelled'); await switching;
    expect(c.getSnapshot().namespace).toBe('local:B'); expect(Object.values(c.getSnapshot().store.byId)).toEqual([]);
  });
  it('single guest conversation deletion preserves unrelated unowned legacy Gemini history', async () => {
    mocked.values.set('conversations', JSON.stringify([convo('A'), convo('B')])); mocked.values.set('conversationHistory', 'unowned-history');
    const repo = new ChatRepository(mocked.storage); await repo.hydrate('guest'); await repo.deleteConversation('guest', 'A');
    expect(JSON.parse(mocked.values.get('conversations')!).map((c: Conversation) => c.id)).toEqual(['B']); expect(mocked.values.get('conversationHistory')).toBe('unowned-history');
  });
});

describe('production ephemeral draft routing', () => {
  it('route includes IDs only, draft copies isolate mutation, removal/identity clearing expires private state', async () => {
    const drafts = await import('@/lib/chat-drafts');
    const attachments = [{ type: 'file' as const, data: { name: 'private.txt', uri: 'file:///private', size: 1 } }];
    const id = drafts.createChatDraft('private prompt', attachments); attachments[0].data.name = 'changed';
    expect(drafts.chatDraftRoute('conversation', id)).toBe(`/chat/conversation?draftId=${id}`);
    expect(drafts.chatDraftRoute('conversation', id)).not.toContain('private');
    const draft = drafts.getChatDraft(id)!; draft.attachments[0].data.name = 'changed-again';
    expect(drafts.getChatDraft(id)!.attachments[0].data.name).toBe('private.txt');
    drafts.removeChatDraft(id); expect(drafts.getChatDraft(id)).toBeNull();
    const next = drafts.createChatDraft('secret'); drafts.clearChatDrafts(); expect(drafts.getChatDraft(next)).toBeNull();
    expect(mocked.storage.setItem).not.toHaveBeenCalled();
  });
  it('enforces 50 drafts/30-minute TTL without writing prompt or attachment URLs', async () => {
    vi.useFakeTimers(); const drafts = await import('@/lib/chat-drafts');
    const ids = Array.from({ length: 50 }, () => drafts.createChatDraft('q'));
    expect(new Set(ids).size).toBe(50); expect(() => drafts.createChatDraft('overflow')).toThrow();
    vi.advanceTimersByTime(30 * 60 * 1000 + 1); expect(drafts.getChatDraft(ids[0])).toBeNull(); expect(drafts.createChatDraft('fresh')).toBeTruthy();
  });
});
describe('production backup primitives and controller import', () => {
  it('merge preserves existing collisions/settings and adds new IDs; replace updates active settings', async () => {
    const { c, repo } = await controller(); await c.importData({ ...emptyEnvelope(), conversations: [convo('A', 'original')], modelSettings: { m: { ...DEFAULT_MODEL_SETTINGS, temperature: 0.1 } } }, 'replace');
    await c.importData({ ...emptyEnvelope(), conversations: [convo('A', 'incoming-collision'), convo('B')], modelSettings: { m: { ...DEFAULT_MODEL_SETTINGS, temperature: 0.2 } } }, 'merge');
    expect(c.getSnapshot().store.byId.A.title).toBe('original'); expect(c.getSnapshot().store.byId.B).toBeTruthy(); expect(c.getSnapshot().modelSettings.temperature).toBe(0.1);
    await c.importData({ ...emptyEnvelope(), conversations: [convo('C')], modelSettings: { m: { ...DEFAULT_MODEL_SETTINGS, temperature: 0.3 } } }, 'replace'); await repo.flush();
    expect(Object.keys(c.getSnapshot().store.byId)).toEqual(['C']); expect(c.getSnapshot().modelSettings.temperature).toBe(0.3);
    expect(JSON.parse(mocked.values.get(dataKey('guest'))!).conversations.map((v: Conversation) => v.id)).toEqual(['C']);
  });
  it('import storage/schema/version failures never replace current state and no-save rejects permanent import', async () => {
    const { c } = await controller(); await c.importData({ ...emptyEnvelope(), conversations: [convo('A')] }, 'replace');
    mocked.storage.setItem.mockRejectedValueOnce(new Error('disk')); await expect(c.importData({ ...emptyEnvelope(), conversations: [convo('B')] }, 'replace')).rejects.toThrow('disk');
    expect(Object.keys(c.getSnapshot().store.byId)).toEqual(['A']);
    const text = exportBackup(emptyEnvelope()); expect(() => parseBackup(text.replace('"version":1', '"version":999'))).toThrow();
    expect(() => parseBackup(text.replace('"version":2', '"version":999'))).toThrow(); expect(() => parseBackup('{broken')).toThrow();
    await c.setSaveHistory(false); await expect(c.importData(emptyEnvelope(), 'replace')).rejects.toThrow(); expect(Object.keys(c.getSnapshot().store.byId)).toEqual(['A']);
  });
  it('nested allowlist preserves original snapshots/versions/feedback but excludes keys, File and sessions', () => {
    const data = { ...emptyEnvelope(), apiKey: 'excluded-key', session: 'excluded-session', conversations: [{ ...convo('A'),
      model: { ...model, token: 'excluded-token' }, messages: [{ id: 'u', role: 'user' as const, content: 'q', timestamp: 1,
        attachments: [{ type: 'file' as const, data: { uri: 'file:///owned', file: 'excluded-file' } }],
        attachmentSnapshot: { version: 1 as const, context: 'source-sentinel', inline: [{ type: 'image' as const, name: 'img', mimeType: 'image/png', base64: 'source-bytes', apiKey: 'excluded-inline-key' }] } },
      { id: 'a', role: 'assistant' as const, timestamp: 2, content: 'selected', versions: ['first', 'selected'], activeVersion: 1, feedback: 'up' as const }] }] };
    const text = exportBackup(data); expect(text).not.toContain('excluded-'); const backup = parseBackup(text);
    expect(backup.data.conversations[0].messages[0].attachmentSnapshot!.inline[0].base64).toBe('source-bytes');
    expect(backup.data.conversations[0].messages[1]).toMatchObject({ feedback: 'up', versions: ['first', 'selected'], activeVersion: 1 });
    expect(previewBackup(text).media).toBe('snapshots-only-external-uri-not-portable');
  });
  it('rejects duplicate IDs, invalid versions, oversized snapshots and total byte budget', () => {
    expect(() => exportBackup({ ...emptyEnvelope(), conversations: [convo('A'), convo('A')] })).toThrow();
    const c = { ...convo('A'), branches: [{ id: 'b', label: 'branch', createdAt: 1, messages: [convo('A').messages[0], convo('A').messages[0]] }] };
    expect(() => exportBackup({ ...emptyEnvelope(), conversations: [c] })).toThrow();
    const invalid = { ...convo('A'), messages: [{ ...convo('A').messages[0], versions: ['one'], activeVersion: 2 }] };
    expect(() => exportBackup({ ...emptyEnvelope(), conversations: [invalid] })).toThrow();
    const large = { ...convo('A'), messages: [{ ...convo('A').messages[0], attachmentSnapshot: { version: 1 as const, context: 'x'.repeat(2000001), inline: [] } }] };
    expect(() => exportBackup({ ...emptyEnvelope(), conversations: [large] })).toThrow();
    expect(() => parseBackup(' '.repeat(MAX_BACKUP_BYTES + 1))).toThrow('الميزانية');
    const wide = Array.from({ length: 40 }, (_, n) => ({ ...convo(String(n)), title: 'م'.repeat(1024), messages: [{ id: `u${n}`, role: 'user' as const, timestamp: 1, content: 'م'.repeat(1000000) }] }));
    expect(() => exportBackup({ ...emptyEnvelope(), conversations: wide })).toThrow('الميزانية');
  });
});
