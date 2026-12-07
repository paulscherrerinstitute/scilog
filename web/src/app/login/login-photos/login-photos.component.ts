import { Component, computed, DestroyRef, inject, input, NgZone, signal } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { LoginPhoto } from 'src/app/app-config.service';

/** How long a photo is shown. */
export const PHOTO_MS = 7000;

/** The photos beside the sign-in form: they take turns, and each grows a little while it is shown. */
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
  /** The photos that are loaded, or being loaded: those so far and the next one. */
  readonly reached = signal(0);
  readonly wanted = computed(() => this.photos().slice(0, this.reached() + 1));
  private readonly ready = new Set<number>();

  constructor() {
    const destroyed = inject(DestroyRef);
    // Outside the zone, so that the timer alone does not run change detection over the whole app; a
    // new photo does, through its signal.
    this.zone.runOutsideAngular(() => {
      const turns = setInterval(() => this.turn(), PHOTO_MS);
      destroyed.onDestroy(() => clearInterval(turns));
    });
  }

  /** A photo has arrived. It takes part once it can be drawn without a wait. */
  async loaded(index: number, image: HTMLImageElement) {
    try {
      await image.decode();
      this.ready.add(index);
      if (index === 0) this.reach(1);
    } catch {
      this.failed(index);
    }
  }

  /** A photo that does not arrive, or cannot be drawn, is left out, and the one after it takes its turn. */
  failed(index: number) {
    this.reach(index + 1);
  }

  /** Shows the next photo that can be drawn, and has the one after it loaded. */
  turn() {
    if (this.paused() || document.hidden) return;
    const count = this.photos().length;
    for (let step = 1; step < count; step++) {
      const next = (this.shown() + step) % count;
      if (!this.ready.has(next)) continue;
      // Going back to the first waits for those still on their way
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
