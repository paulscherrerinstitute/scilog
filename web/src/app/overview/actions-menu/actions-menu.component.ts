import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import { IsAllowedService } from '../is-allowed.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { MatIconButton } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { MatDivider } from '@angular/material/divider';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-actions-menu',
  templateUrl: './actions-menu.component.html',
  providers: [IsAllowedService],
  imports: [MatIconButton, MatMenuTrigger, MatTooltip, MatIcon, MatMenu, MatMenuItem, MatDivider],
})
export class ActionsMenuComponent implements OnInit {
  @Input() logbook: Logbooks;
  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookDelete = new EventEmitter<string>();

  constructor(protected isAllowedService: IsAllowedService) {}

  ngOnInit(): void {
    this.enableActions();
  }

  private enableActions() {
    this.isAllowedService.snippet = this.logbook;
    this.isAllowedService.isAnyEditAllowed();
  }

  editLogbook() {
    this.logbookEdit.emit(this.logbook);
  }

  deleteLogbook() {
    this.logbookDelete.emit(this.logbook.id);
  }
}
