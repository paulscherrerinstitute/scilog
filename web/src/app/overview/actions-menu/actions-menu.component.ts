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
import { MatDialog } from '@angular/material/dialog';
import { confirmWith } from 'src/app/core/confirm/confirm-dialog.component';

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

  constructor(
    protected isAllowedService: IsAllowedService,
    private dialog: MatDialog,
  ) {}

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

  /** Asks first: a logbook goes with everything written in it. */
  async deleteLogbook() {
    const confirmed = await confirmWith(this.dialog, {
      title: `Delete “${this.logbook?.name ?? 'this logbook'}”?`,
      message:
        'The logbook and every entry in it disappear for everyone who can open it. This cannot be undone.',
      confirmLabel: 'Delete logbook',
      danger: true,
    });
    if (confirmed) this.logbookDelete.emit(this.logbook.id);
  }
}
