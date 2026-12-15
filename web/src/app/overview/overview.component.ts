import { Component, OnInit, viewChild, OnDestroy } from '@angular/core';
import { Logbooks } from '@model/logbooks';
import { Subscription } from 'rxjs';
import { WidgetItemConfig } from '@model/config';
import { MatDialog, MatDialogConfig } from '@angular/material/dialog';
import { AddCollectionComponent } from './add-collection/add-collection.component';
import { AddLogbookComponent } from './add-logbook/add-logbook.component';
import { ImportElnComponent } from './import-eln/import-eln.component';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { CookiesService } from '@shared/cookies.service';
import { animate, style, transition, trigger } from '@angular/animations';
import { OverviewTableComponent } from './overview-table/overview-table.component';
import { OverviewScrollComponent } from './overview-scroll/overview-scroll.component';
import { ToolbarComponent } from '../core/toolbar/toolbar.component';
import { MatButtonToggleGroup, MatButtonToggle } from '@angular/material/button-toggle';
import { MatMenu, MatMenuItem, MatMenuTrigger } from '@angular/material/menu';
import { MatButton } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatTooltip } from '@angular/material/tooltip';

enum ContentType {
  COLLECTION = 'collection',
  LOGBOOK = 'logbook',
}

export type MatCardType = 'logbook-module' | 'logbook-headline';

@Component({
  selector: 'app-overview',
  templateUrl: './overview.component.html',
  styleUrls: ['./overview.component.css'],
  animations: [
    trigger('spinner', [
      transition(':enter', [
        style({ opacity: 0 }),
        animate('1ms 0.2s ease-out', style({ opacity: 1 })),
      ]),
    ]),
  ],
  imports: [
    ToolbarComponent,
    MatButtonToggleGroup,
    MatMenu,
    MatMenuItem,
    MatMenuTrigger,
    MatButton,
    FormsModule,
    MatButtonToggle,
    MatIcon,
    MatProgressSpinner,
    MatTooltip,
    OverviewTableComponent,
    OverviewScrollComponent,
  ],
})
export class OverviewComponent implements OnInit, OnDestroy {
  readonly config: WidgetItemConfig = {
    filter: {
      targetId: '',
    },
    general: {
      type: 'logbook',
      title: '',
      readonly: true,
    },
    view: {
      order: ['touchedAt DESC'],
      hideMetadata: false,
      showSnippetHeader: false,
    },
  };

  subscriptions: Subscription[] = [];
  readonly overviewTable = viewChild(OverviewTableComponent);
  readonly overviewScroll = viewChild(OverviewScrollComponent);
  private readonly toolbar = viewChild(ToolbarComponent);
  matCardType: MatCardType = 'logbook-module';
  search = '';

  constructor(
    public dialog: MatDialog,
    private logbookInfo: LogbookInfoService,
    private cookie: CookiesService,
  ) {}

  ngOnInit(): void {
    this.logbookInfo.logbookInfo = null;
  }

  get overviewComponent(): OverviewScrollComponent | OverviewTableComponent {
    return this.matCardType === 'logbook-module' ? this.overviewScroll() : this.overviewTable();
  }

  logbookSelected(logbookID: string): void {
    this.cookie.lastLogbook = logbookID;
  }

  editLogbook(logbook: Logbooks): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.data = logbook;
    const dialogRef = this.dialog.open(AddLogbookComponent, dialogConfig);

    this.subscriptions.push(
      dialogRef.afterClosed().subscribe(async (result: Logbooks) => {
        await this.reloadData(result, 'edit');
      }),
    );
  }

  async reloadData(logbook: Logbooks, action: 'edit' | 'add'): Promise<void> {
    if (!logbook) return;
    if (action === 'edit') await this.overviewComponent.afterLogbookEdit(logbook);
    if (action === 'add') await this.overviewComponent.reloadLogbooks();
  }

  addCollectionLogbook(contentType: string): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    let dialogRef: any;
    switch (contentType) {
      case ContentType.COLLECTION:
        dialogRef = this.dialog.open(AddCollectionComponent, dialogConfig);
        break;
      case ContentType.LOGBOOK:
        dialogRef = this.dialog.open(AddLogbookComponent, dialogConfig);
        break;
      default:
        break;
    }
    this.subscriptions.push(
      dialogRef.afterClosed().subscribe(async (result: Logbooks) => {
        await this.reloadData(result, 'add');
      }),
    );
  }

  importEln(): void {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    // The dialog navigates to the imported logbook itself, so no afterClosed handling here.
    this.dialog.open(ImportElnComponent, dialogConfig);
  }

  clearSearch(): void {
    if (this.toolbar()) this.toolbar().resetSearch();
    else this.setSearch('');
  }

  async setSearch(search: string): Promise<void> {
    this.search = search ?? '';
    await this.overviewComponent.reloadLogbooks(true, search);
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}
