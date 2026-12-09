import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { LoginPhoto } from 'src/app/app-config.service';

export const PHOTO_MS = 7000;

@Component({
  selector: 'app-login-photos',
  templateUrl: './login-photos.component.html',
  styleUrl: './login-photos.component.scss',
  imports: [MatIcon],
  host: { '[class.paused]': 'paused()' },
})
export class LoginPhotosComponent {
  private readonly destroyRef = inject(DestroyRef);

  readonly photos = input.required<readonly LoginPhoto[]>();
  readonly shown = signal(0);
  readonly photo = computed(() => this.photos()[this.shown()]);
  readonly paused = signal(false);
  readonly reached = signal(0);
  readonly wanted = computed(() => this.photos().slice(0, this.reached() + 1));
  readonly broken = signal<ReadonlySet<number>>(new Set());
  private readonly ready = new Set<number>();
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    const follow = (event: MediaQueryListEvent) => this.paused.set(event.matches);
    this.paused.set(calm.matches);
    calm.addEventListener('change', follow);
    this.destroyRef.onDestroy(() => {
      calm.removeEventListener('change', follow);
      clearTimeout(this.timer);
    });
  }

  async loaded(index: number, image: HTMLImageElement) {
    const drawable = await image.decode().then(
      () => true,
      () => false,
    );
    if (this.destroyRef.destroyed) return;
    if (!drawable) return this.failed(index);
    this.ready.add(index);
    if (this.broken().has(index)) {
      this.broken.update((broken) => new Set([...broken].filter((other) => other !== index)));
    }
    if (index === 0) this.reach(1);
    if (this.broken().has(this.shown())) this.show(index);
    else if (index === this.shown()) this.wait();
  }

  failed(index: number) {
    this.ready.delete(index);
    this.broken.update((broken) => new Set(broken).add(index));
    this.reach(index + 1);
    if (index !== this.shown()) return;
    const count = this.photos().length;
    for (let step = 1; step < count; step++) {
      const next = (index + step) % count;
      if (this.ready.has(next)) return this.show(next);
    }
  }

  turn() {
    this.wait();
    if (this.paused() || document.hidden) return;
    const count = this.photos().length;
    for (let step = 1; step < count; step++) {
      const next = (this.shown() + step) % count;
      if (!this.ready.has(next)) continue;
      if (next < this.shown() && this.reached() < count - 1) return;
      this.show(next);
      return;
    }
  }

  private show(index: number) {
    this.shown.set(index);
    this.reach(index + 1);
    this.wait();
  }

  private wait() {
    clearTimeout(this.timer);
    if (this.photos().length < 2) return;
    this.timer = setTimeout(() => this.turn(), PHOTO_MS);
  }

  private reach(index: number) {
    this.reached.update((reached) => Math.min(Math.max(reached, index), this.photos().length - 1));
  }
}
