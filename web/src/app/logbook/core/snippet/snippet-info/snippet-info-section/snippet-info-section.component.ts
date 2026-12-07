import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { CdkCopyToClipboard } from '@angular/cdk/clipboard';
import { MatIcon } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { Basesnippets } from '@model/basesnippets';
import { fullDateTime } from '@shared/format/time';

const LABELS: Record<string, string> = {
  id: 'ID',
  dashboardName: 'Dashboard name',
  ownerGroup: 'Owner group',
  accessGroups: 'Access groups',
  snippetType: 'Type',
  createdBy: 'Created by',
  createdAt: 'Created',
  updatedBy: 'Last changed by',
  updatedAt: 'Last changed',
};
const CODE_FIELDS = ['id', 'ownerGroup', 'accessGroups'];
const DATE_FIELDS = ['createdAt', 'updatedAt'];

/** A group of read-only facts about an entry, as a definition list. */
@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-info-section',
  templateUrl: './snippet-info-section.component.html',
  styleUrls: ['./snippet-info-section.component.scss'],
  imports: [CdkCopyToClipboard, MatIcon, MatTooltip],
})
export class SnippetInfoSectionComponent {
  @Input()
  infoSnippets: string[];

  @Input()
  data: Basesnippets;

  copied = false;

  labelFor(field: string): string {
    return LABELS[field] ?? field;
  }

  isCode(field: string): boolean {
    return CODE_FIELDS.includes(field);
  }

  valueOf(field: string): string {
    const value = this.data?.[field];
    if (value == null || value === '') return '';
    if (Array.isArray(value)) return value.join(', ');
    if (DATE_FIELDS.includes(field)) return fullDateTime(value);
    return String(value);
  }

  markCopied(done: boolean) {
    if (!done) return;
    this.copied = true;
    setTimeout(() => (this.copied = false), 1600);
  }
}
