import { ChangeDetectorRef, inject } from '@angular/core';
import {
  Component,
  OnInit,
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
export class CollectionWidgetComponent implements OnInit {
  private readonly cdr = inject(ChangeDetectorRef);
  @Output() collectionSelection = new EventEmitter<CollectionConfig>();

  @Input()
  collection: CollectionConfig;

  imageToShow: string | ArrayBuffer;
  isImageLoading: boolean;

  constructor(private logbookItemDataService: LogbookItemDataService) {}

  ngOnInit(): void {
    if (this.collection?.thumbnail) {
      this.getImageFromService();
    }
  }

  createImageFromBlob(image: Blob) {
    let reader = new FileReader();
    reader.addEventListener(
      'load',
      () => {
        this.imageToShow = reader.result;
        this.cdr.markForCheck();
      },
      false,
    );

    if (image) {
      reader.readAsDataURL(image);
    }
  }

  async getImageFromService() {
    this.isImageLoading = true;
    console.log(this.collection.thumbnail);
    let data = await this.logbookItemDataService.getFile(this.collection.thumbnail);
    this.createImageFromBlob(data);
    this.isImageLoading = false;
  }

  selection($event) {
    this.collectionSelection.emit(this.collection);
    console.log($event);
  }
}
