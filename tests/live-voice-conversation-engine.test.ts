import { describe, expect, it } from 'vitest';
import { LiveVoiceConversationEngine } from '../lib/voice/live-voice-conversation-engine';

describe('LiveVoiceConversationEngine', () => {
  it('runs one turn and returns to listening after speech', () => {
    const engine = new LiveVoiceConversationEngine();
    expect(engine.start('session-1')).toMatchObject({ state: 'listening', turnId: 0 });
    const turn = engine.beginTurn('session-1');
    expect(turn).toMatchObject({ state: 'thinking', turnId: 1 });
    expect(engine.beginSpeaking('session-1', turn.turnId).state).toBe('speaking');
    expect(engine.finishSpeaking('session-1', turn.turnId).state).toBe('listening');
  });

  it('returns a thinking turn to listening when no speech output is requested', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-no-tts');
    const turn = engine.beginTurn('session-no-tts');
    expect(engine.finishTurn('session-no-tts', turn.turnId)).toMatchObject({
      state: 'listening',
      sessionId: 'session-no-tts',
      turnId: turn.turnId,
    });
  });

  it('does not change a completed or speaking turn when finishTurn is called', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-finish-idempotent');
    const turn = engine.beginTurn('session-finish-idempotent');
    engine.beginSpeaking('session-finish-idempotent', turn.turnId);
    expect(engine.finishTurn('session-finish-idempotent', turn.turnId).state).toBe('speaking');
    expect(engine.finishSpeaking('session-finish-idempotent', turn.turnId).state).toBe('listening');
    expect(engine.finishTurn('session-finish-idempotent', turn.turnId).state).toBe('listening');
  });

  it('ignores repeated start calls without creating overlapping sessions', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-1');
    expect(engine.start('session-2')).toMatchObject({ state: 'listening', sessionId: 'session-1' });
  });

  it('rejects stale sessions and stale turns', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-1');
    const turn = engine.beginTurn('session-1');
    expect(() => engine.beginSpeaking('session-2', turn.turnId)).toThrow('Stale voice session');
    expect(() => engine.beginSpeaking('session-1', 99)).toThrow('Stale voice turn');
  });

  it('ends and permits a new session only after ended', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-1');
    expect(engine.end('session-1').state).toBe('ended');
    expect(engine.start('session-2')).toMatchObject({ state: 'listening', sessionId: 'session-2', turnId: 0 });
  });
});


  it('supports replay playback without creating a new conversational turn', () => {
    const engine = new LiveVoiceConversationEngine();
    engine.start('session-replay');
    const before = engine.snapshot();
    expect(engine.beginReplay('session-replay')).toMatchObject({
      state: 'speaking',
      sessionId: 'session-replay',
      turnId: before.turnId,
    });
    expect(engine.finishSpeaking('session-replay', before.turnId)).toMatchObject({
      state: 'listening',
      turnId: before.turnId,
    });
  });
