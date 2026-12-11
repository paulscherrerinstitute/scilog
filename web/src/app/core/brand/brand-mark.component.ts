import { Component, inject, input } from '@angular/core';
import { AppConfigService } from 'src/app/app-config.service';

@Component({
  selector: 'app-brand-mark',
  template: `
    @if (logo) {
      <img [src]="logo" alt="" />
    } @else {
      <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        @if (tile()) {
          <rect class="tile" width="100" height="100" rx="24" />
        }
        <path
          class="bend"
          d="M84.5 15.6C70 13 44.5 16 44.4 33.8C44.3 46 54.5 51 54.6 62.5C54.7 73 38 80 18.1 85.2C42 82.5 61.4 77 61.5 62.5C61.6 50 51.3 45 51.2 33.8C51.1 23 66 17.5 84.5 15.6Z"
        />
      </svg>
    }
  `,
  styles: `
    :host {
      display: inline-block;
      width: 32px;
      height: 32px;
      line-height: 0;
      flex: none;
    }

    svg,
    img {
      width: 100%;
      height: 100%;
    }

    img {
      object-fit: contain;
    }

    .tile {
      fill: var(--sl-brand-ink);
    }

    .bend {
      fill: currentColor;
    }

    .tile + .bend {
      fill: var(--sl-on-brand-ink);
    }
  `,
})
export class BrandMarkComponent {
  readonly tile = input(true);
  protected readonly logo = inject(AppConfigService, { optional: true })?.getConfig()?.logo;
}
