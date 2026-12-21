import { Component, input } from '@angular/core';

@Component({
  selector: 'app-brand-wordmark',
  host: { role: 'img', 'aria-label': 'SciLog' },
  template: `
    @if (venus()) {
      SciL<svg class="venus" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" stroke-width="5" />
        <path d="M12 22V34M6 28H18" stroke-width="3.5" /></svg
      >g
    } @else {
      SciLog
    }
  `,
  styles: `
    .venus {
      width: 0.52em;
      height: 0.52em;
      margin-inline: 0.04em;
      vertical-align: -0.04em;
      overflow: visible;
      fill: none;
      stroke: var(--sl-venus, #7851b8);
    }
  `,
})
export class BrandWordmarkComponent {
  readonly venus = input(false);
}
