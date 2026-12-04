import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { Component, Input, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Basesnippets } from '@model/basesnippets';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { FormsModule } from '@angular/forms';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-info-section',
  templateUrl: './snippet-info-section.component.html',
  styleUrls: ['./snippet-info-section.component.css'],
  imports: [MatFormField, MatLabel, MatInput, CdkTextareaAutosize, FormsModule],
})
export class SnippetInfoSectionComponent {
  @Input()
  infoSnippets: string[];

  @Input()
  data: Basesnippets;

  @ViewChild('autosize') autosize: CdkTextareaAutosize;

  infoFieldsGeneral = ['id', 'dashboardName'];
  infoFieldsPermissions = ['ownerGroup', 'accessGroups'];
  infoFieldsType = ['snippetType'];
  infoFieldsCreated = ['createdBy', 'createdAt'];
  infoFieldsUpdated = ['updatedBy', 'updatedAt'];

  triggerResize() {
    // Wait for changes to be applied, then trigger textarea resize.
    requestAnimationFrame(() => this.autosize?.resizeToFitContent(true));
  }
}
