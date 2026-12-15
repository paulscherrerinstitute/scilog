import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, firstValueFrom, Subject, takeUntil, tap } from 'rxjs';
import { Logbooks } from '@model/logbooks';
import { AuthSessionService } from './auth-services/auth-session.service';
import { ViewsService } from './views.service';
import { LogbookDataService } from '@shared/remote-data.service';

@Injectable({
  providedIn: 'root',
})
export class LogbookInfoService {
  private readonly destroyRef = inject(DestroyRef);
  private readonly selectionChanged = new Subject<void>();
  private readonly available = signal<Logbooks[] | undefined>(undefined);
  private readonly refresh = new Subject<void>();
  private logbookInfoSource = new BehaviorSubject<Logbooks>(null);
  public currentLogbookInfo = this.logbookInfoSource.asObservable();

  private readonly selected = toSignal(this.currentLogbookInfo, { requireSync: true });

  constructor(
    private dataService: LogbookDataService,
    private views: ViewsService,
  ) {
    inject(AuthSessionService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.refresh.next();
        this.available.set(undefined);
        this.logbookInfo = null;
      });
  }

  /** Resolve a route until a newer route or explicit selection supersedes it. */
  async getLogbookInfo(id: string): Promise<void> {
    this.selectionChanged.next();
    const selected = this.selected();
    if (selected && selected.id !== id) this.publish(null);
    await firstValueFrom(
      this.dataService.getLogbookInfo$(id).pipe(
        takeUntil(this.selectionChanged),
        takeUntilDestroyed(this.destroyRef),
        tap((book) => this.publish(book)),
      ),
      { defaultValue: undefined },
    );
  }

  /** Refresh the widget picker. An empty result is a loaded list. */
  async getAvailLogbooks(): Promise<void> {
    this.refresh.next();
    await firstValueFrom(
      this.dataService.getAvailableLogbooks$().pipe(
        takeUntil(this.refresh),
        takeUntilDestroyed(this.destroyRef),
        tap((books) => this.available.set(books)),
      ),
      { defaultValue: undefined },
    );
  }

  /** Return the current session’s accessible logbooks. */
  get availLogbooks(): Logbooks[] {
    return this.available() ?? [];
  }

  /** Return the selected logbook or null during a switch. */
  get logbookInfo(): Logbooks | null {
    return this.selected();
  }

  set logbookInfo(logbook: Logbooks | null) {
    this.selectionChanged.next();
    this.publish(logbook);
  }

  private publish(logbook: Logbooks | null): void {
    const previous = this.selected();
    if (!logbook || previous?.id !== logbook.id || previous?.location !== logbook.location)
      this.views.setLogbook(logbook);
    this.logbookInfoSource.next(logbook);
  }
}
