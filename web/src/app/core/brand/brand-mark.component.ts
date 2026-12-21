import { Component, computed, inject, input } from '@angular/core';
import { AppConfigService } from 'src/app/app-config.service';
import { Clock } from '../format/when.pipe';
import { brandSeason } from './brand-season';

@Component({
  selector: 'app-brand-mark',
  templateUrl: './brand-mark.component.html',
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

    .synchrotron {
      overflow: visible;
      position: relative;
      pointer-events: none;
    }

    .beam {
      transform: scaleX(var(--sl-beam-length, 0.25));
    }

    .spark {
      transform: translate(calc(100% * var(--sl-beam-length, 0.25)), 9px);
    }

    .tile {
      fill: var(--sl-brand-ink);
    }

    .bend {
      fill: currentColor;
    }

    .tile ~ .bend {
      fill: var(--sl-on-brand-ink);
    }
  `,
})
export class BrandMarkComponent {
  private readonly config = inject(AppConfigService, { optional: true })?.getConfig();
  private readonly today = inject(Clock).today;
  readonly seasonal = input(false);
  readonly tile = input(true);
  protected readonly logo = this.config?.logo;
  protected readonly season = computed(() => {
    if (!this.seasonal() || this.logo || this.config?.seasonalLogo === false) return null;
    return brandSeason(new Date(this.today()));
  });
  readonly showVenus = computed(() => this.season() === 'women-in-science');
}
