import { Component, computed, DestroyRef, inject, input, NgZone, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { LoginPhoto } from 'src/app/app-config.service';

export const PHOTO_MS = 7000;

@Component({
  selector: 'app-login-photos',
  templateUrl: './login-photos.component.html',
  styleUrl: './login-photos.component.scss',
  imports: [MatIcon],
})
export class LoginPhotosComponent {
  private readonly zone = inject(NgZone);

  readonly photos = input.required<readonly LoginPhoto[]>();
  readonly shown = signal(0);
  readonly photo = computed(() => this.photos()[this.shown()]);
  readonly paused = signal(matchMedia('(prefers-reduced-motion: reduce)').matches);
  readonly reached = signal(0);
  readonly wanted = computed(() => this.photos().slice(0, this.reached() + 1));
  private readonly ready = new Set<number>();

  constructor() {
    const destroyed = inject(DestroyRef);
    this.zone.runOutsideAngular(() => {
      const turns = setInterval(() => this.turn(), PHOTO_MS);
      destroyed.onDestroy(() => clearInterval(turns));
    });
  }

  async loaded(index: number, image: HTMLImageElement) {
    try {
      await image.decode();
      this.ready.add(index);
      if (!this.ready.has(this.shown())) this.shown.set(index);
      if (index === this.shown()) this.reach(index + 1);
    } catch {
      this.failed(index);
    }
  }

  failed(index: number) {
    this.ready.delete(index);
    this.reach(index + 1);
  }

  turn() {
    if (this.paused() || document.hidden) return;
    const count = this.photos().length;
    for (let step = 1; step < count; step++) {
      const next = (this.shown() + step) % count;
      if (!this.ready.has(next)) continue;
      if (next < this.shown() && this.reached() < count - 1) return;
      this.shown.set(next);
      this.reach(next + 1);
      return;
    }
  }

  private reach(index: number) {
    this.reached.update((reached) => Math.min(Math.max(reached, index), this.photos().length - 1));
  }
}
