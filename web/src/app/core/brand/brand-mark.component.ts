import { Component, input } from '@angular/core';

/**
 * The SciLog mark, an "S". Drawn as vector so every theme can colour it;
 * `tile` puts it on the rounded brand tile, without it only the stroke is drawn in the text colour.
 */
@Component({
  selector: 'app-brand-mark',
  template: `
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      @if (tile()) {
        <rect class="tile" width="100" height="100" rx="24" />
      }
      <path
        class="bend"
        d="M84.5 15.6C70 13 44.5 16 44.4 33.8C44.3 46 54.5 51 54.6 62.5C54.7 73 38 80 18.1 85.2C42 82.5 61.4 77 61.5 62.5C61.6 50 51.3 45 51.2 33.8C51.1 23 66 17.5 84.5 15.6Z"
      />
    </svg>
  `,
  styles: `
    :host {
      display: inline-block;
      width: 32px;
      height: 32px;
      line-height: 0;
      flex: none;
    }

    svg {
      width: 100%;
      height: 100%;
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
}
