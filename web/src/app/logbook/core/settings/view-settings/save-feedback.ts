import { DestroyRef, inject, signal } from '@angular/core';

/** Component-local feedback, including saves that finish after the dialog closes. */
export class SaveFeedback {
  private readonly destroyRef = inject(DestroyRef);
  private timer: ReturnType<typeof setTimeout>;
  readonly result = signal<string | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.timer));
  }

  clear(): void {
    clearTimeout(this.timer);
    this.result.set(null);
  }

  show(message: string): void {
    if (this.destroyRef.destroyed) return;
    this.clear();
    this.result.set(message);
    this.timer = setTimeout(() => this.result.set(null), 5000);
  }
}
