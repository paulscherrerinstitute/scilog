import { thumbnail } from '../thumbnail';
import {
  Component,
  OnChanges,
  EventEmitter,
  Output,
  Input,
  ChangeDetectionStrategy,
} from '@angular/core';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { CollectionConfig } from '@model/config';
import {
  MatCard,
  MatCardHeader,
  MatCardTitle,
  MatCardImage,
  MatCardContent,
  MatCardActions,
} from '@angular/material/card';

import { MatButton } from '@angular/material/button';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-collection-widget',
  templateUrl: './collection-widget.component.html',
  styleUrls: ['./collection-widget.component.css'],
  imports: [
    MatCard,
    MatCardHeader,
    MatCardTitle,
    MatCardImage,
    MatCardContent,
    MatCardActions,
    MatButton,
  ],
})
export class CollectionWidgetComponent implements OnChanges {
  @Output() collectionSelection = new EventEmitter<CollectionConfig>();

  @Input()
  collection: CollectionConfig;

  protected readonly image = thumbnail((key) => this.logbookItemDataService.getFile$(key));

  constructor(private logbookItemDataService: LogbookItemDataService) {}

  ngOnChanges(): void {
    this.image.key.set(this.collection?.thumbnail);
  }

  selection($event) {
    this.collectionSelection.emit(this.collection);
    console.log($event);
  }
}
