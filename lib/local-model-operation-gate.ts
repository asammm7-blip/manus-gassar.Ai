export type ReleaseModelOperation = () => void;
type Operation = { kind: 'model-change' | 'generation'; token: symbol };

/** A synchronous admission gate for native GGUF context lifecycle operations. */
export class LocalModelOperationGate {
  private current: Operation | null = null;

  private acquire(kind: Operation['kind']): ReleaseModelOperation | null {
    if (this.current) return null;
    const operation: Operation = { kind, token: Symbol(kind) };
    this.current = operation;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (this.current?.token === operation.token) this.current = null;
    };
  }

  tryBeginModelChange(): ReleaseModelOperation | null {
    return this.acquire('model-change');
  }

  tryBeginGeneration(): ReleaseModelOperation | null {
    return this.acquire('generation');
  }

  get activeKind(): Operation['kind'] | null {
    return this.current?.kind ?? null;
  }
}
