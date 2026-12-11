import { Component, inject, effect, ViewChild, ElementRef } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { map, switchMap } from 'rxjs';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatAnchor } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { LogbookItemDataService } from '@shared/remote-data.service';

@Component({
  selector: 'app-download',
  templateUrl: './download.component.html',
  styleUrls: ['./download.component.scss'],
  imports: [MatAnchor, MatIcon, RouterLink],
})
export class DownloadComponent {
  @ViewChild('downloadLink', { static: true }) private downloadLink: ElementRef<HTMLAnchorElement>;
  private readonly data = inject(LogbookItemDataService);
  protected readonly fileId = toSignal(
    inject(ActivatedRoute).params.pipe(map((params) => params.fileId as string)),
  );
  protected readonly download = rxResource({
    params: this.fileId,
    stream: ({ params: id }) =>
      this.data.getFilesnippet$(id).pipe(
        switchMap((file) =>
          this.data.getImage$(id).pipe(
            map((blob) => {
              if (blob == null) throw new Error('The server sent no file');
              return { file, blob };
            }),
          ),
        ),
      ),
  });

  private readonly save = effect(() => {
    if (!this.download.hasValue()) return;
    const { file, blob } = this.download.value();
    const link = this.downloadLink.nativeElement;
    const url = window.URL.createObjectURL(blob);
    try {
      link.href = url;
      link.download = file.id + '.' + file.fileExtension;
      link.click();
    } finally {
      window.URL.revokeObjectURL(url);
    }
  });
}
