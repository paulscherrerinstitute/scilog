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
  protected readonly index = signal(this.data.index);
  protected readonly picture = computed(() => this.data.pictures[this.index()]);
  protected readonly state = signal<LoadState>('loading');
  protected readonly zoomable = signal(false);
  protected readonly zoomed = signal(false);

  protected goTo(index: number) {
    if (index === this.index() || !this.data.pictures[index]) return;
    this.state.set('loading');
    this.zoomed.set(false);
    this.zoomable.set(false);
    this.index.set(index);
  }

  protected onLoad() {
    this.state.set('ready');
    this.measure();
  }

  protected measure() {
    const image = this.image()?.nativeElement;
    if (!image || this.state() !== 'ready' || this.zoomed()) return;
    this.zoomable.set(
      image.naturalWidth > image.clientWidth + 1 || image.naturalHeight > image.clientHeight + 1,
    );
  }

  /** To the real size around the place clicked, or the middle, and back. */
  protected toggleZoom(event?: MouseEvent) {
    if (!this.zoomable() || (event && event.detail > 1)) return;
    const image = this.image().nativeElement;
    const x = event ? event.offsetX / image.clientWidth : 0.5;
    const y = event ? event.offsetY / image.clientHeight : 0.5;
    this.zoomed.update((zoomed) => !zoomed);
    const place = () => {
      if (!this.zoomed()) return this.measure();
      const stage = this.stage().nativeElement;
      stage.scrollLeft = image.offsetLeft + x * image.offsetWidth - stage.clientWidth / 2;
      stage.scrollTop = image.offsetTop + y * image.offsetHeight - stage.clientHeight / 2;
    };
    afterNextRender({ mixedReadWrite: place }, { injector: this.injector });
  }

  protected onStageClick(event: MouseEvent) {
    // The second click of the double click that opened the viewer.
    if (event.detail > 1) return;
    if (event.target === event.currentTarget) this.close();
  }

  protected onKey(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const top = this.dialog.openDialogs.at(-1);
    if (top && top !== this.ref) return;
    const used = this.zoomed() ? this.pan(event.key) : this.goWith(event.key);
    if (used) event.preventDefault();
  }

  private goWith(key: string): boolean {
    const index = this.index();
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: this.count - 1 }[key];
    if (next === undefined) return false;
    this.goTo(next);
    return true;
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
