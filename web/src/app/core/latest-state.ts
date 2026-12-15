import { computed, signal, Signal } from '@angular/core';

/**
 * Serializes writes to one destination. Only use for complete, structured-cloneable
 * snapshots where a newer value supersedes every older one (never for commands).
 * A failed latest snapshot stays dirty until retry() or a newer save succeeds.
 */
export class LatestState<T> {
  private readonly latest = signal<{ value: T } | null>(null);
  private readonly running = signal(false);
  private readonly failure = signal<unknown>(null);
  private completion: Promise<void> = Promise.resolve();

  readonly saving = this.running.asReadonly();
  // Consumers may display the latest edit even after a successful write.
  // Keep their mutable copy separate from the snapshot used by retry().
  readonly snapshot = computed(() => structuredClone(this.latest()?.value));
  readonly dirty = computed(() => this.saving() || this.failure() !== null);
  readonly error = this.failure.asReadonly();

  constructor(
    private readonly persist: (snapshot: T) => Promise<void>,
    previous?: LatestState<T>,
  ) {
    if (previous?.error() != null) {
      this.latest.set(structuredClone(previous.latest()));
      this.failure.set(previous.error());
    }
  }

  /** Replace the pending snapshot while allowing the active request to finish. */
  save(value: T): void {
    this.latest.set({ value: structuredClone(value) });
    if (!this.running()) this.start();
  }

  /** Resubmit the latest failed snapshot. */
  retry(): void {
    if (!this.running() && this.dirty()) this.start();
  }

  private start(): void {
    this.running.set(true);
    this.failure.set(null);
    this.completion = this.drain();
  }

  /** Resolves on success or failure. Check dirty() before discarding the writer. */
  whenIdle(): Promise<void> {
    return this.completion;
  }

  private async drain(): Promise<void> {
    try {
      while (true) {
        const attempt = this.latest();
        try {
          await this.persist(attempt.value);
        } catch (error) {
          if (this.latest() !== attempt) continue;
          this.failure.set(error ?? new Error('Save failed'));
          return;
        }
        if (this.latest() === attempt) return;
      }
    } finally {
      this.running.set(false);
    }
  }
}

/** Overlay one replaceable field on the current remote entity. The domain owns its lifetime. */
export interface Persisted<R, T> {
  readonly value: Signal<R>;
  readonly writer: LatestState<T>;
}

/** Overlay explicit edits on a changing read model without saving remote refreshes. */
export function withPersistence<R, T>(
  source: () => R,
  options: {
    save: (snapshot: T) => Promise<void>;
    apply: (remote: R, snapshot: T) => R;
    previous?: LatestState<T>;
  },
): Persisted<R, T> {
  const writer = new LatestState(options.save, options.previous);
  const value = computed(() => {
    const snapshot = writer.snapshot();
    return snapshot === undefined ? source() : options.apply(source(), snapshot);
  });
  return { value, writer };
}
