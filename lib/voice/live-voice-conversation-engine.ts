export type LiveVoiceState =
  | 'idle'
  | 'initializing'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'paused'
  | 'ending'
  | 'ended'
  | 'error';

export type LiveVoiceTransition = {
  state: LiveVoiceState;
  sessionId: string;
  turnId: number;
};

const ALLOWED: Record<LiveVoiceState, LiveVoiceState[]> = {
  idle: ['initializing'],
  initializing: ['listening', 'error', 'ending'],
  listening: ['thinking', 'paused', 'ending', 'error'],
  thinking: ['speaking', 'listening', 'error', 'ending'],
  speaking: ['listening', 'paused', 'ending', 'error'],
  paused: ['listening', 'speaking', 'ending'],
  ending: ['ended'],
  ended: ['initializing'],
  error: ['initializing', 'ending'],
};

export class LiveVoiceConversationEngine {
  private state: LiveVoiceState = 'idle';
  private sessionId = '';
  private turnId = 0;

  snapshot(): LiveVoiceTransition {
    return { state: this.state, sessionId: this.sessionId, turnId: this.turnId };
  }

  start(sessionId: string): LiveVoiceTransition {
    if (!sessionId.trim()) throw new Error('sessionId is required');
    if (this.state !== 'idle' && this.state !== 'ended' && this.state !== 'error') {
      return this.snapshot();
    }
    this.sessionId = sessionId;
    this.turnId = 0;
    this.transition('initializing');
    this.transition('listening');
    return this.snapshot();
  }

  beginTurn(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state !== 'listening') return this.snapshot();
    this.turnId += 1;
    this.transition('thinking');
    return this.snapshot();
  }

  finishTurn(sessionId: string, turnId: number): LiveVoiceTransition {
    this.assertCurrentTurn(sessionId, turnId);
    if (this.state === 'thinking') this.transition('listening');
    return this.snapshot();
  }

  beginSpeaking(sessionId: string, turnId: number): LiveVoiceTransition {
    this.assertCurrentTurn(sessionId, turnId);
    if (this.state !== 'thinking') return this.snapshot();
    this.transition('speaking');
    return this.snapshot();
  }

  finishSpeaking(sessionId: string, turnId: number): LiveVoiceTransition {
    this.assertCurrentTurn(sessionId, turnId);
    if (this.state === 'speaking') this.transition('listening');
    return this.snapshot();
  }

  beginReplay(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state === 'listening') this.transition('paused');
    if (this.state === 'paused') this.transition('speaking');
    return this.snapshot();
  }

  pause(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state === 'listening' || this.state === 'speaking') this.transition('paused');
    return this.snapshot();
  }

  resume(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state === 'paused') this.transition('listening');
    return this.snapshot();
  }

  end(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state !== 'ended') {
      if (this.state !== 'ending') this.transition('ending');
      this.transition('ended');
    }
    return this.snapshot();
  }

  fail(sessionId: string): LiveVoiceTransition {
    this.assertCurrentSession(sessionId);
    if (this.state !== 'ended') this.transition('error');
    return this.snapshot();
  }

  isCurrent(sessionId: string, turnId?: number): boolean {
    return this.sessionId === sessionId && (turnId === undefined || this.turnId === turnId);
  }

  private transition(next: LiveVoiceState): void {
    if (!ALLOWED[this.state].includes(next)) {
      throw new Error(`Invalid live voice transition: ${this.state} -> ${next}`);
    }
    this.state = next;
  }

  private assertCurrentSession(sessionId: string): void {
    if (!this.isCurrent(sessionId)) throw new Error('Stale voice session');
  }

  private assertCurrentTurn(sessionId: string, turnId: number): void {
    this.assertCurrentSession(sessionId);
    if (this.turnId !== turnId) throw new Error('Stale voice turn');
  }
}
