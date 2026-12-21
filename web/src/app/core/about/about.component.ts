import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconButton } from '@angular/material/button';
import { MatDialogClose } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { catchError, map, of, timeout } from 'rxjs';
import { AppConfigService } from 'src/app/app-config.service';
import { BrandMarkComponent } from '../brand/brand-mark.component';
import { BrandWordmarkComponent } from '../brand/brand-wordmark.component';
import { ServerSettingsService } from '../config/server-settings.service';

@Component({
  selector: 'app-about',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BrandMarkComponent, BrandWordmarkComponent, MatIconButton, MatDialogClose, MatIcon],
  templateUrl: './about.component.html',
  styleUrl: './about.component.scss',
})
export class AboutComponent {
  private readonly http = inject(HttpClient);
  private readonly server = inject(ServerSettingsService).getServerAddress().replace(/\/+$/, '');

  protected readonly documentation =
    inject(AppConfigService).getConfig().help || 'https://paulscherrerinstitute.github.io/scilog/';

  protected readonly version = toSignal(
    this.http.get<{ releaseId?: unknown }>(`${this.server}/health/live`).pipe(
      timeout(5000),
      map((response) => {
        const release = response?.releaseId;
        return typeof release === 'string' && release.trim()
          ? `Version ${release.trim()}`
          : 'Version unavailable';
      }),
      catchError(() => of('Version unavailable')),
    ),
    { initialValue: 'Loading version…' },
  );
}
