import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatTooltip } from '@angular/material/tooltip';

export interface ViewerPicture {
  src: string;
  alt: string;
  caption?: string;
}

export interface ImageViewerData {
  pictures: ViewerPicture[];
  index: number;
  byline?: string;
}

type LoadState = 'loading' | 'ready' | 'failed';

const PAN_STEP = 120;
const PAN: Record<string, [right: number, down: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

@Component({
  selector: 'app-image-viewer',
  templateUrl: './image-viewer.component.html',
  styleUrls: ['./image-viewer.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIcon, MatProgressSpinner, MatTooltip],
  host: {
    '(document:keydown)': 'onKey($event)',
    '(window:resize)': 'measure()',
  },
})
export class ImageViewerComponent {
  protected readonly data = inject<ImageViewerData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ImageViewerComponent>>(MatDialogRef);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);

  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly image = viewChild<ElementRef<HTMLImageElement>>('image');

  protected readonly count = this.data.pictures.length;
  protected readonly index = signal(this.startIndex());
  protected readonly picture = computed(() => this.data.pictures[this.index()]);
  protected readonly shown = computed(() => [{ key: this.index(), picture: this.picture() }]);
  protected readonly state = signal<LoadState>('loading');
  protected readonly zoomable = signal(false);
  protected readonly zoomed = signal(false);

  private startIndex(): number {
    const index = Math.trunc(this.data.index);
    return index >= 0 && index < this.data.pictures.length ? index : 0;
  }

  protected step(by: number) {
    const next = this.index() + by;
    if (next === this.index() || next < 0 || next >= this.count) return;
    this.state.set('loading');
    this.zoomed.set(false);
    this.zoomable.set(false);
    this.index.set(next);
  }

  protected onLoad() {
    this.state.set('ready');
    this.measure();
  }

  protected onError() {
    this.state.set('failed');
    this.zoomed.set(false);
    this.zoomable.set(false);
  }

  protected measure() {
    const image = this.image()?.nativeElement;
    if (!image || this.state() !== 'ready' || this.zoomed()) return;
    this.zoomable.set(
      image.naturalWidth > image.clientWidth + 1 || image.naturalHeight > image.clientHeight + 1,
    );
  }

  protected toggleZoom(event?: MouseEvent) {
    event?.stopPropagation();
    if (!this.zoomed() && !this.zoomable()) return;
    const image = this.image()?.nativeElement;
    let x = 0.5;
    let y = 0.5;
    if (event && image && !this.zoomed()) {
      const box = image.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        x = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
        y = Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1);
      }
    }
    this.zoomed.update((zoomed) => !zoomed);
    if (!this.zoomed()) {
      afterNextRender({ read: () => this.measure() }, { injector: this.injector });
      return;
    }
    afterNextRender(
      {
        mixedReadWrite: () => {
          const stage = this.stage()?.nativeElement;
          const large = this.image()?.nativeElement;
          if (!stage || !large) return;
          stage.scrollLeft = large.offsetLeft + x * large.offsetWidth - stage.clientWidth / 2;
          stage.scrollTop = large.offsetTop + y * large.offsetHeight - stage.clientHeight / 2;
        },
      },
      { injector: this.injector },
    );
  }

  protected onStageClick(event: MouseEvent) {
    if (event.target === event.currentTarget) this.close();
  }

  protected onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const top = this.dialog.openDialogs.at(-1);
    if (top && top !== this.ref) return;
    const used = this.zoomed() ? this.pan(event.key) : this.stepWith(event.key);
    if (used) event.preventDefault();
  }

  private stepWith(key: string): boolean {
    switch (key) {
      case 'ArrowLeft':
        this.step(-1);
        return true;
      case 'ArrowRight':
        this.step(1);
        return true;
      case 'Home':
        this.step(-this.index());
        return true;
      case 'End':
        this.step(this.count - 1 - this.index());
        return true;
      default:
        return false;
    }
  }

  private pan(key: string): boolean {
    const stage = this.stage()?.nativeElement;
    const [right, down] = PAN[key] ?? [0, 0];
    if (!stage || (!right && !down)) return false;
    stage.scrollBy({ left: right * PAN_STEP, top: down * PAN_STEP });
    return true;
  }

  protected close() {
    this.ref.close();
  }
}

export function openImageViewer(
  dialog: MatDialog,
  data: ImageViewerData,
): MatDialogRef<ImageViewerComponent> {
  const open = dialog.openDialogs.find(
    (ref) => ref.componentInstance instanceof ImageViewerComponent,
  );
  if (open) return open;
  return dialog.open(ImageViewerComponent, {
    data,
    ariaLabel: data.pictures.length > 1 ? 'Pictures of this entry' : 'Picture of this entry',
    panelClass: 'sl-viewer-pane',
    backdropClass: 'sl-viewer-backdrop',
    width: '100vw',
    height: '100dvh',
    maxWidth: '100vw',
    maxHeight: '100dvh',
  });
}
