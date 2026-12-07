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
  let ref: jasmine.SpyObj<MatDialogRef<ImageViewerComponent>>;

  function open(data: ImageViewerData) {
    ref = jasmine.createSpyObj('MatDialogRef', ['close']);
    TestBed.configureTestingModule({
      imports: [ImageViewerComponent, NoopAnimationsModule],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: ref },
      ],
    });
    fixture = TestBed.createComponent(ImageViewerComponent);
    // The viewer fills the dialog; here it gets a window of its own size.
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

  /** Resolves once the picture on screen has loaded or failed, and the page shows it. */
  async function settled() {
    for (let waited = 0; waited < 300; waited++) {
      fixture.detectChanges();
      if (!el().querySelector('.viewer__busy')) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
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
    // read out together with the place of the picture, which changes with it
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
    expect(button('Next picture').disabled).toBeTrue();

    button('Previous picture').click();
    await settled();
    button('Previous picture').click();
    await settled();
    expect(picture().alt).toBe('Alignment scan');
    expect(button('Previous picture').disabled).toBeTrue();
    expect(button('Next picture').disabled).toBeFalse();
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

    expect((await press('ArrowRight')).defaultPrevented).toBeTrue();
    expect(picture().alt).toBe('Mesh scan');
    await press('End');
    expect(picture().alt).toBe('XANES');
    // nothing after the last one: the picture stays, and it is not loaded again
    await press('ArrowRight');
    expect(picture().alt).toBe('XANES');
    expect(el().querySelector('.viewer__busy')).toBeNull();
    await press('Home');
    expect(picture().alt).toBe('Alignment scan');
    await press('ArrowLeft');
    expect(picture().alt).toBe('Alignment scan');
    expect(el().querySelector('.viewer__busy')).toBeNull();
    // a key that means something else is left alone
    expect((await press('a')).defaultPrevented).toBeFalse();
  });

  it('takes the keys from the moment it shows, wherever the focus still is', async () => {
    open({ ...three, index: 0 });
    await settled();
    // A dialog moves the focus in once it has opened; a key pressed before that starts elsewhere.
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(event);
    await settled();

    expect(picture().alt).toBe('Mesh scan');
    expect(event.defaultPrevented).toBeTrue();

    // A key that something else has dealt with is not used a second time.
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

  it('shows no count and no stepping for a single picture', async () => {
    open({ index: 0, pictures: [{ src: SMALL, alt: 'Alignment scan' }] });
    await settled();

    expect(el().querySelector('.viewer__count')).toBeNull();
    expect(el().querySelector('.viewer__step')).toBeNull();
    expect(el().querySelector('.viewer__byline')).toBeNull();
    expect(el().querySelector('.viewer__caption')).toBeNull();
  });

  it('starts with the first picture when the place asked for does not exist', async () => {
    open({ ...three, index: 7 });
    await settled();

    expect(picture().alt).toBe('Alignment scan');
  });

  it('closes with its button and with a click next to the picture, not with one on it', async () => {
    open(three);
    await settled();

    picture().click();
    expect(ref.close).not.toHaveBeenCalled();

    el().querySelector<HTMLElement>('.viewer__stage').click();
    expect(ref.close).toHaveBeenCalledTimes(1);

    // beside the buttons that page through the pictures is next to the picture too
    el().querySelector<HTMLElement>('.viewer').click();
    expect(ref.close).toHaveBeenCalledTimes(2);

    // the bar is not
    el().querySelector<HTMLElement>('.viewer__bar').click();
    expect(ref.close).toHaveBeenCalledTimes(2);

    button('Close').click();
    expect(ref.close).toHaveBeenCalledTimes(3);
  });

  it('keeps the buttons that page through the pictures beside the picture, never on it', async () => {
    open({
      ...three,
      pictures: [{ src: LARGE, alt: 'Detector frame' }, three.pictures[0]],
      index: 0,
    });
    await settled();

    const shown = picture().getBoundingClientRect();
    const back = button('Previous picture').getBoundingClientRect();
    const on = button('Next picture').getBoundingClientRect();
    expect(back.right).toBeLessThanOrEqual(shown.left);
    expect(on.left).toBeGreaterThanOrEqual(shown.right);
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

    const fitted = picture().getBoundingClientRect();
    expect(fitted.width).toBeLessThanOrEqual(640);
    expect(fitted.height).toBeLessThanOrEqual(480);
    expect(button('Real size')).not.toBeNull();
    expect(button('Real size').getAttribute('aria-pressed')).toBe('false');

    // a click in the middle of the picture: that spot stays in view at the real size
    picture().dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        clientX: fitted.left + fitted.width / 2,
        clientY: fitted.top + fitted.height / 2,
      }),
    );
    await settled();
    expect(picture().getBoundingClientRect().width).toBe(2400);
    expect(button('Real size').getAttribute('aria-pressed')).toBe('true');
    const stage = el().querySelector<HTMLElement>('.viewer__stage');
    const middle = stage.scrollLeft + stage.clientWidth / 2 - picture().offsetLeft;
    expect(Math.abs(middle - 1200)).toBeLessThan(2);
    expect(ref.close).not.toHaveBeenCalled();

    // at its real size the arrow keys move the picture instead of going to the next one
    const before = { left: stage.scrollLeft, top: stage.scrollTop };
    for (const key of ['ArrowRight', 'ArrowDown']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      el().querySelector('.viewer').dispatchEvent(event);
      expect(event.defaultPrevented).withContext(key).toBeTrue();
    }
    await settled();
    expect(stage.scrollLeft).toBe(before.left + 120);
    expect(stage.scrollTop).toBe(before.top + 120);
    expect(picture().alt).toBe('Detector frame');

    button('Real size').click();
    await settled();
    expect(picture().getBoundingClientRect().width).toBeLessThanOrEqual(640);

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
    const dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
    const one: ImageViewerData = { index: 0, pictures: [{ src: SMALL, alt: 'Alignment scan' }] };

    openImageViewer(dialog, one);
    const [component, config] = dialog.open.calls.mostRecent().args;
    expect(component).toBe(ImageViewerComponent as any);
    expect(config.data).toBe(one);
    expect(config.ariaLabel).toBe('Picture of this entry');
    expect(config.panelClass).toBe('sl-viewer-pane');
    expect(config.backdropClass).toBe('sl-viewer-backdrop');
    expect(config.width).toBe('100vw');

    openImageViewer(dialog, { index: 0, pictures: [one.pictures[0], one.pictures[0]] });
    expect(dialog.open.calls.mostRecent().args[1].ariaLabel).toBe('Pictures of this entry');
  });
});
