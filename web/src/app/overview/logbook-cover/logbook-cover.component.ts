import { thumbnail } from '../thumbnail';
import {
  Component,
  OnChanges,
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
export class LogbookWidgetComponent implements OnChanges, AfterViewInit {
  @Output() logbookSelection = new EventEmitter<string>();
  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookDelete = new EventEmitter<string>();

  @Input()
  logbook: Logbooks;

  @ViewChild('cardHeader') cardHeader: ElementRef;

  protected readonly image = thumbnail((key) => this.logbookItemDataService.getImage$(key));

  isOverflowing = false;
  tone = 1;
  letter = '';

  constructor(
    private logbookItemDataService: LogbookItemDataService,
    private logbookInfo: LogbookInfoService,
    private router: Router,
  ) {}

  ngOnChanges(): void {
    this.tone = toneOf(this.logbook?.id ?? this.logbook?.name);
    this.letter = /[\p{L}\p{N}]/u.exec(this.logbook?.name ?? '')?.[0] ?? '·';
    this.image.key.set(this.logbook?.thumbnail);
  }

  ngAfterViewInit() {
    setTimeout(() => {
      this.isOverflowing = this.isOverflown(this.cardHeader);
    });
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
