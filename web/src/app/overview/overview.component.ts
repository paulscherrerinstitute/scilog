import {
  Component,
  OnInit,
  ViewChild,
  OnDestroy,
  ChangeDetectionStrategy,
  viewChild,
} from '@angular/core';
import { Logbooks } from '@model/logbooks';
import { Subscription } from 'rxjs';
import { UserPreferencesService } from '@shared/user-preferences.service';
import { CollectionConfig, WidgetItemConfig } from '@model/config';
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
import { Menu } from '@angular/aria/menu';
import { MENU } from '../core/menu/menu';
import { MatButton } from '@angular/material/button';
import { FormsModule } from '@angular/forms';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatTooltip } from '@angular/material/tooltip';
import { LogbookDataService } from '@shared/remote-data.service';

enum ContentType {
  COLLECTION = 'collection',
  LOGBOOK = 'logbook',
}

export type MatCardType = 'logbook-module' | 'logbook-headline';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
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
    ...MENU,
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
  config: WidgetItemConfig;

  showViewSelection = false;
  collections: CollectionConfig[];
  viewMode: string;

  fileToUpload: File = null;

  subscriptions: Subscription[] = [];
  @ViewChild(OverviewTableComponent) overviewTable: OverviewTableComponent;
  @ViewChild(OverviewScrollComponent) overviewSroll: OverviewScrollComponent;
  @ViewChild(ToolbarComponent) private toolbar?: ToolbarComponent;
  protected readonly addMenu = viewChild<Menu<string>>('addMenu');
  matCardType: MatCardType = 'logbook-module';
  /** What the list is filtered by, as typed into the app bar. */
  search = '';

  constructor(
    private userPreferences: UserPreferencesService,
    public dialog: MatDialog,
    private logbookInfo: LogbookInfoService,
    private cookie: CookiesService,
    private logbookData: LogbookDataService,
  ) {}

  ngOnInit(): void {
    this.logbookInfo.logbookInfo = null;
    // The data service outlives this page; start from the full list, as the empty search field says.
    this.logbookData.searchString = '';
    this.subscriptions.push(
      this.userPreferences.currentCollectionsConfig.subscribe((data) => {
        this.collections = data;

        // if there is only one collection, select it! -- TODO: save last collection in userPreferences
        if (this.collections.length == 1) {
          this.collectionSelected(this.collections[0]);
        }
        this.config = this._prepareConfig();
      }),
    );
  }

  get overviewComponent() {
    return this.matCardType === 'logbook-module' ? this.overviewSroll : this.overviewTable;
  }

  collectionSelected(collection: CollectionConfig) {
    this.showViewSelection = true;
  }

  logbookSelected(logbookID: string) {
    this.cookie.lastLogbook = logbookID;
  }

  setView(view: string) {
    this.viewMode = view;
  }

  handleFileInput(files: FileList) {
    this.fileToUpload = files.item(0);
  }

  editLogbook(logbook: Logbooks) {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.data = logbook;
    let dialogRef: any;
    dialogRef = this.dialog.open(AddLogbookComponent, dialogConfig);

    this.subscriptions.push(
      dialogRef.afterClosed().subscribe(async (result: Logbooks) => {
        await this.reloadData(result, 'edit');
      }),
    );
  }

  async reloadData(logbook: Logbooks, action: 'edit' | 'add') {
    if (!logbook) return;
    if (action === 'edit') await this.overviewComponent.afterLogbookEdit(logbook);
    if (action === 'add') await this.overviewComponent.reloadLogbooks();
  }

  protected onAddMenu(choice: string) {
    if (choice === 'new') this.addCollectionLogbook('logbook');
    else if (choice === 'import') this.importEln();
  }

  addCollectionLogbook(contentType: string) {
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

  importEln() {
    const dialogConfig = new MatDialogConfig();
    dialogConfig.autoFocus = true;
    dialogConfig.disableClose = true;
    // The dialog navigates to the imported logbook itself, so no afterClosed handling here.
    this.dialog.open(ImportElnComponent, dialogConfig);
  }

  private _prepareConfig() {
    // let searchResult = this._parseSearchString();
    let _config: WidgetItemConfig = {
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
    return _config;
  }

  /** Back to every logbook, from the "Show all" links. The search field lives in the app bar. */
  clearSearch() {
    if (this.toolbar) this.toolbar.resetSearch();
    else this.setSearch('');
  }

  async setSearch(search: string) {
    this.search = search ?? '';
    await this.overviewComponent.reloadLogbooks(true, search);
  }

  ngOnDestroy(): void {
    this.subscriptions.forEach((subscription) => subscription.unsubscribe());
  }
}
