import { Component, OnInit, Inject, ChangeDetectionStrategy } from '@angular/core';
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

  constructor(
    private dialogRef: MatDialogRef<SettingsComponent>,
    @Inject(MAT_DIALOG_DATA) data,
    private router: Router,
  ) {
    this.data = data;
  }
  ngOnInit(): void {
    this.router.navigate([{ outlets: { settings: [this.data] } }]);
  }

  get section(): string {
    return /\(settings:(\w+)/.exec(this.router.url ?? '')?.[1] ?? this.data;
  }

  close() {
    this.dialogRef.close();
    this.router.navigate([{ outlets: { settings: null } }], { replaceUrl: true });
  }

  applyChanges($event) {
    this.dialogRef.close(this.data);
  }
}
