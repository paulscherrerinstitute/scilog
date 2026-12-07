import { Component, Inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogActions,
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { AppConfigService } from 'src/app/app-config.service';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { MatAnchor, MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

/** How a key of a shortcut such as `control.shift.f` is written on its cap. */
const KEY_CAPS: Record<string, string> = {
  control: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Cmd',
  esc: 'Esc',
  enter: 'Enter',
};
const MODIFIER_ORDER = ['control', 'meta', 'alt', 'shift'];

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-hotkeys',
  templateUrl: './hotkeys.component.html',
  styleUrls: ['./hotkeys.component.scss'],
  imports: [
    CdkScrollable,
    MatDialogTitle,
    MatDialogContent,
    MatDialogActions,
    MatDialogClose,
    MatButton,
    MatAnchor,
    MatIcon,
  ],
})
export class HotkeysComponent implements OnInit {
  hotkeys = Array.from(this.data);
  hotkeysSorted: Object = {};
  hotkeyGroups: string[];
  help: string;

  constructor(
    @Inject(MAT_DIALOG_DATA) public data,
    private appConfigService: AppConfigService,
  ) {
    this.help = this.appConfigService.getConfig().help ?? '';
  }

  ngOnInit() {
    this.hotkeys.forEach((entry: any) => {
      let tmp = { key: entry[0], label: entry[1]['label'] };
      if (this.hotkeysSorted[entry[1]['group']]) {
        this.hotkeysSorted[entry[1]['group']].push(tmp);
      } else {
        this.hotkeysSorted[entry[1]['group']] = [tmp];
      }
    });

    this.hotkeyGroups = Object.keys(this.hotkeysSorted);
  }

  /** `shift.control.f` becomes Ctrl, Shift, F: modifiers first, always in the same order. */
  caps(keys: string): string[] {
    const parts = keys.split('.');
    const modifiers = MODIFIER_ORDER.filter((modifier) => parts.includes(modifier));
    const rest = parts.filter((part) => !MODIFIER_ORDER.includes(part));
    return [...modifiers, ...rest].map((part) => KEY_CAPS[part] ?? part.toUpperCase());
  }
}
