import { describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_SETTINGS, type Message } from '../src/chat/chat-data';
import { buildRequest } from '../src/chat/request-builder';
import type { LocalModel } from '../lib/local-model-manager';

const localModel = (audioInput: boolean): LocalModel => ({
  id: 'local-model', name: 'Local model', path: '', size: 1, type: 'language', isLoaded: true,
  isActive: true, source: 'local', version: '1', description: '',
  capabilities: { vision: false, thinking: false, tools: false, embeddings: false, audioInput },
});
const cloudModel = (provider: 'gemini' | 'openai'): LocalModel => ({
  id: 'cloud-model', name: 'Cloud model', path: '', size: 1, type: 'language', isLoaded: true,
  isActive: true, source: 'cloud', provider, remoteModel: 'test-model', version: '1', description: '',
  capabilities: { vision: false, thinking: false, tools: false, embeddings: false },
});
const cachedMessage = (type: 'audio' | 'video'): Message => ({
  id: `cached-${type}`, role: 'user', content: 'راجع المرفق', timestamp: 1,
  attachmentSnapshot: { version: 1, context: '', inline: [{
    type, name: `cached.${type}`, mimeType: type === 'audio' ? 'audio/mpeg' : 'video/mp4', base64: 'AA==',
  }] },
});

describe('cached attachment compatibility after model changes', () => {
  it('rejects cached audio when the newly active local model has no audio input', async () => {
    await expect(buildRequest({
      mode: 'offline', model: localModel(false), settings: DEFAULT_MODEL_SETTINGS,
      target: cachedMessage('audio'), before: [],
    })).rejects.toThrow(/لا يدعم إدخال الصوت/);
  });

  it('keeps cached audio when the newly active local model supports audio input', async () => {
    const request = await buildRequest({
      mode: 'offline', model: localModel(true), settings: DEFAULT_MODEL_SETTINGS,
      target: cachedMessage('audio'), before: [],
    });
    expect(request.attachments).toHaveLength(1);
    expect(request.attachments[0].type).toBe('audio');
  });

  it('rejects cached video on the local route instead of forwarding unsupported media', async () => {
    await expect(buildRequest({
      mode: 'offline', model: localModel(true), settings: DEFAULT_MODEL_SETTINGS,
      target: cachedMessage('video'), before: [],
    })).rejects.toThrow(/الفيديو المباشر غير مدعوم/);
  });

  it('rejects cached audio/video when switching from Gemini to another cloud provider', async () => {
    for (const type of ['audio', 'video'] as const) {
      await expect(buildRequest({
        mode: 'online', model: cloudModel('openai'), settings: DEFAULT_MODEL_SETTINGS,
        target: cachedMessage(type), before: [],
      })).rejects.toThrow(/لا يدعم مصدر الصوت\/الفيديو المحفوظ/);
    }
  });

  it('retains cached audio on Gemini cloud route', async () => {
    const request = await buildRequest({
      mode: 'online', model: cloudModel('gemini'), settings: DEFAULT_MODEL_SETTINGS,
      target: cachedMessage('audio'), before: [],
    });
    expect(request.attachments[0].type).toBe('audio');
  });
});
