import {
  Component,
  OnInit,
  EventEmitter,
  Output,
  Input,
  ViewChild,
  ElementRef,
  AfterViewInit,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Logbooks } from '@model/logbooks';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { Router, RouterLink } from '@angular/router';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { ActionsMenuComponent } from '../actions-menu/actions-menu.component';
import { FullDateTimePipe, TimeAgoPipe } from 'src/app/core/format/when.pipe';
import { toneOf } from 'src/app/core/format/people';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-logbook-cover',
  templateUrl: './logbook-cover.component.html',
  styleUrls: ['./logbook-cover.component.css'],
  imports: [MatTooltip, MatIcon, ActionsMenuComponent, RouterLink, TimeAgoPipe, FullDateTimePipe],
})
export class LogbookWidgetComponent implements OnInit, AfterViewInit {
  @Output() logbookSelection = new EventEmitter<string>();
  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookDelete = new EventEmitter<string>();

  @Input()
  logbook: Logbooks;

  /** In the grid of the overview: the grid is what Tab goes to, not each of its cards. */
  @Input() inGrid = false;
  /** The card the grid's keyboard is at; Tab goes on to its menu. */
  @Input() isActive = false;

  @ViewChild('cardHeader') cardHeader: ElementRef;

  imageToShow: any;
  isImageLoading: boolean;
  isOverflowing = false;
  /** Picks the colour of the tile of a logbook without a picture; stable for a logbook. */
  tone = 1;
  /** What that tile shows: the first letter of the name. */
  letter = '';

  constructor(
    private logbookItemDataService: LogbookItemDataService,
    private logbookInfo: LogbookInfoService,
    private router: Router,
  ) {}

  ngOnInit(): void {
    this.tone = toneOf(this.logbook?.id ?? this.logbook?.name);
    this.letter = /[\p{L}\p{N}]/u.exec(this.logbook?.name ?? '')?.[0] ?? '·';
    if (this.logbook?.thumbnail) {
      this.getImageFromService();
    }
  }

  ngAfterViewInit() {
    setTimeout(() => {
      this.isOverflowing = this.isOverflown(this.cardHeader);
    });
  }

  createImageFromBlob(image: Blob) {
    let reader = new FileReader();
    reader.addEventListener(
      'load',
      () => {
        this.imageToShow = reader.result;
      },
      false,
    );

    if (image) {
      reader.readAsDataURL(image);
    }
  }

  async getImageFromService() {
    this.isImageLoading = true;
    let data = await this.logbookItemDataService.getImage(this.logbook.thumbnail);
    this.createImageFromBlob(data);
    this.isImageLoading = false;
  }

  /** Opens the logbook as a click on its title does. */
  open() {
    this.cardHeader.nativeElement.click();
  }

  selection() {
    this.logbookSelection.emit(this.logbook.id);
    this.logbookInfo.logbookInfo = this.logbook;
  }

  editLogbook() {
    this.logbookEdit.emit(this.logbook);
  }

  deleteLogbook() {
    this.logbookDelete.emit(this.logbook.id);
  }

  isOverflown(element: ElementRef) {
    const el = element?.nativeElement;
    if (!el) return false;
    return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
  }

  selectOnDoubleClick() {
    this.router.navigateByUrl(`/logbooks/${this.logbook.id}/dashboard`);
    this.selection();
  }
}
