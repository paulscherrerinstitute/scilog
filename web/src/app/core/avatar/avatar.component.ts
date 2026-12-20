import {
  ChangeDetectionStrategy,
  Component,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  signal,
} from '@angular/core';
import { initialsOf } from '../format/people';
import { Subscription } from 'rxjs';
import { AvatarService } from './avatar.service';

/** Display an avatar with the existing size, colours and initials as its fallback. */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!url() || !loaded()) {
      {{ avatarInitials ?? initialsOf(author) }}
    }
    @if (url()) {
      <img
        [src]="url()"
        alt=""
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        [style.visibility]="loaded() ? 'visible' : 'hidden'"
        (load)="loaded.set(true)"
        (error)="url.set(null)"
      />
    }
  `,
  styles: `
    :host {
      position: relative;
      overflow: hidden;
    }
    img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
  `,
})
export class AvatarComponent implements OnChanges, OnDestroy {
  @Input() author: string | null | undefined;
  @Input() avatarInitials: string | null | undefined;

  protected readonly initialsOf = initialsOf;
  protected readonly url = signal<string | null>(null);
  protected readonly loaded = signal(false);
  private readonly avatarService = inject(AvatarService);
  private subscription?: Subscription;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['author']) return;
    this.subscription?.unsubscribe();
    this.subscription = this.avatarService.urlFor(this.author).subscribe((url) => {
      if (url === this.url()) return;
      this.loaded.set(false);
      this.url.set(url);
    });
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
