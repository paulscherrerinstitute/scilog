import { Component, OnInit, Inject, ChangeDetectionStrategy } from '@angular/core';
import { Location } from '@angular/common';
import { MatDialogRef, MAT_DIALOG_DATA } from '@angular/material/dialog';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { MatIconButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-settings',
  templateUrl: './settings.component.html',
  styleUrls: ['./settings.component.scss'],
  host: { class: 'sl-full' },
  imports: [MatIconButton, RouterLink, MatIcon, RouterOutlet],
})
export class SettingsComponent implements OnInit {
  data: any;
  private ownHistoryEntry: Promise<boolean>;

  constructor(
    private dialogRef: MatDialogRef<SettingsComponent>,
    @Inject(MAT_DIALOG_DATA) data,
    private router: Router,
    private location: Location,
  ) {
    this.data = data;
  }
  ngOnInit(): void {
    const replaceUrl = this.router.url.includes('(settings:');
    this.ownHistoryEntry = this.router
      .navigate([{ outlets: { settings: [this.data] } }], {
        replaceUrl,
        queryParamsHandling: 'preserve',
      })
      .then((opened) => opened && !replaceUrl);
  }

  get section(): string {
    return /\(settings:(\w+)/.exec(this.router.url ?? '')?.[1] ?? this.data;
  }

  async close() {
    this.dialogRef.close();
    if (await this.ownHistoryEntry) return this.location.back();
    await this.router.navigate([{ outlets: { settings: null } }], {
      replaceUrl: true,
      queryParamsHandling: 'preserve',
    });
  }

  applyChanges($event) {
    this.dialogRef.close(this.data);
  }
}
