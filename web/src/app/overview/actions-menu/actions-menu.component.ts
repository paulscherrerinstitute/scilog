import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ChangeDetectionStrategy,
  afterRenderEffect,
  input,
  viewChild,
} from '@angular/core';
import { IsAllowedService } from '../is-allowed.service';
import { Logbooks } from 'src/app/core/model/logbooks';
import { MatIconButton } from '@angular/material/button';
import { Menu, MenuTrigger } from '@angular/aria/menu';
import { MatTooltip } from '@angular/material/tooltip';
import { MatIcon } from '@angular/material/icon';
import { MENU } from 'src/app/core/menu/menu';
import { MatDialog } from '@angular/material/dialog';
import { confirmWith } from 'src/app/core/confirm/confirm-dialog.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-actions-menu',
  templateUrl: './actions-menu.component.html',
  providers: [IsAllowedService],
  imports: [MatIconButton, MatTooltip, MatIcon, ...MENU],
})
export class ActionsMenuComponent implements OnInit {
  @Input() logbook: Logbooks;
  @Output() logbookEdit = new EventEmitter<Logbooks>();
  @Output() logbookDelete = new EventEmitter<string>();

  /** Whether Tab stops at the button. In a grid the arrow keys lead to it instead. */
  readonly tabStop = input(true);

  protected readonly menu = viewChild<Menu<string>>('menu');
  private readonly button = viewChild.required(MenuTrigger);

  constructor(
    protected isAllowedService: IsAllowedService,
    private dialog: MatDialog,
  ) {
    // The menu sets the button's place in the tab order; this comes after it.
    afterRenderEffect({
      write: () => {
        const tabIndex = this.button().tabIndex();
        this.button().element.tabIndex = this.tabStop() ? tabIndex : -1;
      },
    });
  }

  ngOnInit(): void {
    this.enableActions();
  }

  private enableActions() {
    this.isAllowedService.snippet = this.logbook;
    this.isAllowedService.isAnyEditAllowed();
  }

  open() {
    if (!this.isAllowedService.tooltips.edit) this.button().open();
  }

  protected onMenu(choice: string) {
    if (choice === 'edit') this.editLogbook();
    else if (choice === 'delete') this.deleteLogbook();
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
