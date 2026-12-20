import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const read = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

describe('voice TTS failure lifecycle contract', () => {
  it('returns the current voice screen and engine from speaking without auto-resuming', () => {
    const screen = read('app/voice/index.tsx');
    const sendVoiceMessage = screen.slice(
      screen.indexOf('const handleSendVoiceMessage'),
      screen.indexOf('useEffect(() => {\n    if (handsFreeEnabled && finalTranscriptPendingRef.current'),
    );
    const failure = sendVoiceMessage.slice(sendVoiceMessage.indexOf('} catch (error) {'));
    expect(failure).toContain('if (startedSpeaking)');
    expect(failure).toContain('autoResumeRef.current = false');
    expect(failure).toContain('liveVoiceEngineRef.current.finishSpeaking(failedSpeechSessionId, liveTurnIdRef.current)');
    expect(failure).toContain("setVoiceState('idle')");
    expect(failure).not.toContain('autoResumeRef.current = true');
    expect(sendVoiceMessage).toContain('if (!isCurrent()) return');
  });

  it('settles non-TTS completion, non-complete results, and request errors back to listening', () => {
    const screen = read('app/voice/index.tsx');
    const sendVoiceMessage = screen.slice(
      screen.indexOf('const handleSendVoiceMessage'),
      screen.indexOf('useEffect(() => {\\n    if (handsFreeEnabled && finalTranscriptPendingRef.current'),
    );
    expect(sendVoiceMessage).toContain('liveVoiceEngineRef.current.finishTurn(liveSessionIdRef.current, liveTurnIdRef.current)');
    expect(sendVoiceMessage).toContain("if (!startedSpeaking && liveSessionIdRef.current)");
    expect(sendVoiceMessage).toContain("Alert.alert('لم يكتمل الطلب', result.reason)");
  });

  it('fully releases voice resources when the microphone is muted', () => {
    const screen = read('app/voice/index.tsx');
    const toggleMute = screen.slice(screen.indexOf('const toggleMute'), screen.indexOf('const endSession'));
    expect(toggleMute).toContain('ExpoSpeechRecognitionModule.abort()');
    expect(toggleMute).toContain('liveVoiceEngineRef.current.end(sessionId)');
    expect(toggleMute).toContain('liveSessionIdRef.current = null');
    expect(toggleMute).toContain('liveTurnIdRef.current = 0');
    expect(toggleMute).toContain('void stopNativeVoiceSession()');
    expect(toggleMute).toContain('finalTranscriptPendingRef.current = false');
  });

  it('returns the live engine to listening when the user stops TTS playback', () => {
    const screen = read('app/voice/index.tsx');
    const stopSpeaking = screen.slice(
      screen.indexOf("if (voiceState === 'speaking')"),
      screen.indexOf("if (voiceState === 'processing')"),
    );
    expect(stopSpeaking).toContain('asyncSessionGuardRef.current.invalidate()');
    expect(stopSpeaking).toContain('autoResumeRef.current = false');
    expect(stopSpeaking).toContain('liveVoiceEngineRef.current.finishSpeaking(speakingSessionId, liveTurnIdRef.current)');
    expect(stopSpeaking).toContain("setVoiceState('idle')");
  });

  it('releases the live voice session and native service after recognition errors', () => {
    const screen = read('app/voice/index.tsx');
    const handler = screen.slice(
      screen.indexOf("useSpeechRecognitionEvent('error'"),
      screen.indexOf('useEffect(() => {', screen.indexOf("useSpeechRecognitionEvent('error'")),
    );
    expect(handler).toContain('autoResumeRef.current = false');
    expect(handler).toContain('finalTranscriptPendingRef.current = false');
    expect(handler).toContain('ExpoSpeechRecognitionModule.abort()');
    expect(handler).toContain('liveVoiceEngineRef.current.end(failedSessionId)');
    expect(handler).toContain('liveSessionIdRef.current = null');
    expect(handler).toContain('liveTurnIdRef.current = 0');
    expect(handler).toContain('void stopNativeVoiceSession()');
    expect(handler).toContain("setVoiceState('idle')");
  });

  it('keeps the engine transition valid when speech output fails', async () => {
    const { LiveVoiceConversationEngine } = await import('../lib/voice/live-voice-conversation-engine');
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-tts-failure');
    const turn = engine.beginTurn('session-tts-failure');
    engine.beginSpeaking('session-tts-failure', turn.turnId);
    expect(engine.finishSpeaking('session-tts-failure', turn.turnId).state).toBe('listening');
  });


  it('models replay playback as a speaking phase and returns to listening', () => {
    const screen = read('app/voice/index.tsx');
    const replay = screen.slice(screen.indexOf('const replayResponse'), screen.indexOf('const getStateLabel'));
    expect(replay).toContain("voiceState !== 'idle'");
    expect(replay).toContain('liveVoiceEngineRef.current.beginReplay(sessionId)');
    expect(replay).toContain('liveVoiceEngineRef.current.finishSpeaking(sessionId, liveTurnIdRef.current)');
    expect(replay).toContain("setVoiceState('speaking')");
    expect(replay).toContain("setVoiceState('idle')");
    expect(replay).toContain('autoResumeRef.current = false');
  });
});
