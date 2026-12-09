import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ImageViewerComponent, ImageViewerData, openImageViewer } from './image-viewer.component';

function drawing(width: number, height: number, fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const SMALL = drawing(40, 30, '#345471');
const LARGE = drawing(2400, 1800, '#714534');
const BROKEN = 'data:image/png;base64,AAAA';

describe('ImageViewerComponent', () => {
  let fixture: ComponentFixture<ImageViewerComponent>;
  let ref: { close: Mock };

  function open(data: ImageViewerData) {
    ref = { close: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ImageViewerComponent, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: ref },
      ],
    });
    fixture = TestBed.createComponent(ImageViewerComponent);
    const host: HTMLElement = fixture.nativeElement;
    host.style.width = '640px';
    host.style.height = '480px';
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const picture = () => el().querySelector<HTMLImageElement>('.viewer__picture');
  const text = (selector: string) => el().querySelector(selector)?.textContent?.trim() ?? '';
  const button = (label: string) =>
    el().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

  const sizeOf = (src: string) => {
    const svg = decodeURIComponent(src);
    const [, width, height] = svg.match(/width="(\d+)" height="(\d+)"/) ?? [];
    return { width: Number(width), height: Number(height) };
  };

  // jsdom neither loads pictures nor lays them out.
  function arrive(image: HTMLImageElement) {
    if (image.src === BROKEN) return image.dispatchEvent(new Event('error'));
    const natural = sizeOf(image.src);
    const scale = Math.min(1, 640 / natural.width, 480 / natural.height);
    const shown = (side: number) => () => (image.closest('.is-zoomed') ? side : side * scale);
    Object.defineProperties(image, {
      naturalWidth: { configurable: true, value: natural.width },
      naturalHeight: { configurable: true, value: natural.height },
      clientWidth: { configurable: true, get: shown(natural.width) },
      clientHeight: { configurable: true, get: shown(natural.height) },
    });
    image.dispatchEvent(new Event('load'));
  }

  async function settled() {
    fixture.detectChanges();
    const loading = el().querySelector<HTMLImageElement>('.viewer__picture.is-loading');
    if (loading) arrive(loading);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const three: ImageViewerData = {
    index: 1,
    byline: 'mara.keller · Today 08:12',
    pictures: [
      { src: SMALL, alt: 'Alignment scan' },
      { src: drawing(60, 40, '#2d6a4f'), alt: 'Mesh scan', caption: 'Mesh of the sample holder' },
      { src: drawing(50, 50, '#6a2d4f'), alt: 'XANES' },
    ],
  };

  it('shows the picture asked for, whose entry it is from and its place among the others', async () => {
    open(three);
    await settled();

    expect(picture().alt).toBe('Mesh scan');
    expect(picture().src).toBe(three.pictures[1].src);
    expect(text('.viewer__byline')).toBe('mara.keller · Today 08:12');
    expect(text('.viewer__count')).toBe('Picture 2 of 3');
  });

  it('shows what the author wrote about a picture, for the pictures that have it', async () => {
    open(three);
    await settled();
    expect(text('.viewer__caption')).toBe('Mesh of the sample holder');

    button('Next picture').click();
    await settled();
    expect(el().querySelector('.viewer__caption')).toBeNull();

    button('Previous picture').click();
    await settled();
    expect(text('.viewer__caption')).toBe('Mesh of the sample holder');
    const spoken = el().querySelector('[aria-live="polite"]');
    expect(spoken.textContent).toContain('Picture 2 of 3');
    expect(spoken.textContent).toContain('Mesh of the sample holder');
  });

  it('steps through the pictures with the buttons and stops at both ends', async () => {
    open(three);
    await settled();

    button('Next picture').click();
    await settled();
    expect(picture().alt).toBe('XANES');
    expect(text('.viewer__count')).toBe('Picture 3 of 3');
    expect(button('Next picture').disabled).toBe(true);

    button('Previous picture').click();
    await settled();
    button('Previous picture').click();
    await settled();
    expect(picture().alt).toBe('Alignment scan');
    expect(button('Previous picture').disabled).toBe(true);
    expect(button('Next picture').disabled).toBe(false);
  });

  it('steps with the arrow keys, Home and End', async () => {
    open({ ...three, index: 0 });
    await settled();
    const press = async (key: string) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      el().querySelector('.viewer').dispatchEvent(event);
      await settled();
      return event;
    };

    expect((await press('ArrowRight')).defaultPrevented).toBe(true);
    expect(picture().alt).toBe('Mesh scan');
    await press('End');
    expect(picture().alt).toBe('XANES');
    await press('ArrowRight');
    expect(picture().alt).toBe('XANES');
    expect(el().querySelector('.viewer__busy')).toBeNull();
    await press('Home');
    expect(picture().alt).toBe('Alignment scan');
    await press('ArrowLeft');
    expect(picture().alt).toBe('Alignment scan');
    expect(el().querySelector('.viewer__busy')).toBeNull();
    expect((await press('a')).defaultPrevented).toBe(false);
  });

  it('takes the keys from the moment it shows, wherever the focus still is', async () => {
    open({ ...three, index: 0 });
    await settled();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);
    await settled();

    expect(picture().alt).toBe('Mesh scan');
    expect(event.defaultPrevented).toBe(true);

    const taken = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    taken.preventDefault();
    document.body.dispatchEvent(taken);
    await settled();
    expect(picture().alt).toBe('Mesh scan');
  });

  it('leaves the keys to a dialog opened over it', async () => {
    open({ ...three, index: 0 });
    await settled();
    vi.spyOn(TestBed.inject(MatDialog), 'openDialogs', 'get').mockReturnValue([
      ref,
      { componentInstance: {} },
    ] as any);
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);
    await settled();

    expect(picture().alt).toBe('Alignment scan');
    expect(event.defaultPrevented).toBe(false);
  });

  it('shows no count and no stepping for a single picture', async () => {
    open({ index: 0, pictures: [{ src: SMALL, alt: 'Alignment scan' }] });
    await settled();

    expect(el().querySelector('.viewer__count')).toBeNull();
    expect(el().querySelector('.viewer__step')).toBeNull();
    expect(el().querySelector('.viewer__byline')).toBeNull();
    expect(el().querySelector('.viewer__caption')).toBeNull();
  });

  it('closes with its button and with a click next to the picture, not with one on it', async () => {
    open(three);
    await settled();

    picture().click();
    expect(ref.close).not.toHaveBeenCalled();

    el().querySelector<HTMLElement>('.viewer__stage').click();
    expect(ref.close).toHaveBeenCalledTimes(1);

    el().querySelector<HTMLElement>('.viewer').click();
    expect(ref.close).toHaveBeenCalledTimes(2);

    el().querySelector<HTMLElement>('.viewer__bar').click();
    expect(ref.close).toHaveBeenCalledTimes(2);

    button('Close').click();
    expect(ref.close).toHaveBeenCalledTimes(3);
  });

  it('ignores the second click of a double click that opened it', async () => {
    open({ index: 0, pictures: [{ src: LARGE, alt: 'Detector frame' }] });
    await settled();
    const second = () => new MouseEvent('click', { bubbles: true, detail: 2 });

    picture().dispatchEvent(second());
    el().querySelector('.viewer__stage').dispatchEvent(second());
    el().querySelector('.viewer').dispatchEvent(second());
    await settled();
    expect(button('Real size').getAttribute('aria-pressed')).toBe('false');
    expect(ref.close).not.toHaveBeenCalled();
  });

  it('links to the file itself, in another tab', async () => {
    open(three);
    await settled();

    const link = el().querySelector<HTMLAnchorElement>('a.viewer__tool');
    expect(link.href).toBe(three.pictures[1].src);
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
  });

  it('offers the real size only for a picture larger than its room, and switches back', async () => {
    open({
      index: 0,
      pictures: [
        { src: LARGE, alt: 'Detector frame' },
        { src: SMALL, alt: 'Thumbnail' },
      ],
    });
    await settled();

    expect(button('Real size')).not.toBeNull();
    expect(button('Real size').getAttribute('aria-pressed')).toBe('false');

    picture().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settled();
    expect(button('Real size').getAttribute('aria-pressed')).toBe('true');
    expect(ref.close).not.toHaveBeenCalled();

    const stage = el().querySelector<HTMLElement>('.viewer__stage');
    stage.scrollBy = vi.fn();
    for (const key of ['ArrowRight', 'ArrowDown']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      el().querySelector('.viewer').dispatchEvent(event);
      expect(event.defaultPrevented, key).toBe(true);
    }
    await settled();
    expect(vi.mocked(stage.scrollBy).mock.calls).toEqual([
      [{ left: 120, top: 0 }],
      [{ left: 0, top: 120 }],
    ]);
    expect(picture().alt).toBe('Detector frame');

    button('Real size').click();
    await settled();
    expect(button('Real size').getAttribute('aria-pressed')).toBe('false');

    button('Next picture').click();
    await settled();
    expect(picture().alt).toBe('Thumbnail');
    expect(button('Real size')).toBeNull();
  });

  it('says so when a picture cannot be loaded, and recovers on the next one', async () => {
    open({
      index: 0,
      pictures: [
        { src: BROKEN, alt: 'Lost file' },
        { src: SMALL, alt: 'Alignment scan' },
      ],
    });
    await settled();

    expect(el().querySelector('[role="alert"]')?.textContent).toContain('could not be loaded');
    expect(picture()).toBeNull();
    expect(el().querySelector('.viewer__busy')).toBeNull();

    button('Next picture').click();
    await settled();
    expect(el().querySelector('[role="alert"]')).toBeNull();
    expect(picture().alt).toBe('Alignment scan');
  });
});

describe('openImageViewer', () => {
  it('opens over the whole window and names the dialog after what it shows', () => {
    const dialog = { open: vi.fn(), openDialogs: [] };
    const one: ImageViewerData = { index: 0, pictures: [{ src: SMALL, alt: 'Alignment scan' }] };

    openImageViewer(dialog as unknown as MatDialog, one);
    const [component, config] = dialog.open.mock.lastCall;
    expect(component).toBe(ImageViewerComponent as any);
    expect(config.data).toBe(one);
    expect(config.ariaLabel).toBe('Picture of this entry');
    expect(config.panelClass).toBe('sl-viewer-pane');
    expect(config.backdropClass).toBe('sl-viewer-backdrop');
    expect(config.width).toBe('100vw');

    openImageViewer(dialog as unknown as MatDialog, {
      index: 0,
      pictures: [one.pictures[0], one.pictures[0]],
    });
    expect(dialog.open.mock.lastCall[1].ariaLabel).toBe('Pictures of this entry');
  });

  it('keeps to the viewer that is open when asked again before it shows', () => {
    const shown = { componentInstance: Object.create(ImageViewerComponent.prototype) };
    const dialog = { open: vi.fn(), openDialogs: [{ componentInstance: {} }, shown] };

    const ref = openImageViewer(dialog as unknown as MatDialog, {
      index: 0,
      pictures: [{ src: SMALL, alt: 'Alignment scan' }],
    });

    expect(dialog.open).not.toHaveBeenCalled();
    expect(ref).toBe(shown as any);
  });
});
