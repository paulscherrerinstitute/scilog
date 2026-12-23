import { Component, inject, input } from '@angular/core';
import { MatIcon } from '@angular/material/icon';
import { localPart } from '../format/people';
import { FeedFilterService } from './feed-filter.service';

@Component({
  selector: 'app-feed-filter-strip',
  templateUrl: './feed-filter-strip.component.html',
  styleUrl: './feed-filter-strip.component.scss',
  imports: [MatIcon],
})
export class FeedFilterStripComponent {
  readonly count = input<number | null>(null);

  protected readonly feedFilter = inject(FeedFilterService);
  protected readonly nameOf = localPart;
}
