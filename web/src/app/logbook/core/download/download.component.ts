import { Component, OnInit, ViewChild, ElementRef, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { LogbookItemDataService } from '@shared/remote-data.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-download',
  templateUrl: './download.component.html',
  styleUrls: ['./download.component.scss'],
  imports: [MatAnchor, MatIcon, RouterLink],
})
export class DownloadComponent implements OnInit {
  @ViewChild('downloadLink') private downloadLink: ElementRef;
  failed = false;

  constructor(
    public route: ActivatedRoute,
    private logbookItemDataService: LogbookItemDataService,
  ) {}

  ngOnInit(): void {
    this.exportData();
  }

  async exportData() {
    try {
      let fileSnippet = await this.logbookItemDataService.getFilesnippet(
        this.route.snapshot.params.fileId,
      );
      const blob = await this.logbookItemDataService.getImage(this.route.snapshot.params.fileId);
      if (typeof blob != undefined && blob != null) {
        const url = window.URL.createObjectURL(blob);
        const link = this.downloadLink.nativeElement;
        link.href = url;
        link.download = fileSnippet.id + '.' + fileSnippet.fileExtension;
        link.click();

        window.URL.revokeObjectURL(url);
      }
    } catch (error) {
      console.error('Download failed', error);
      this.failed = true;
    }
  }
}
