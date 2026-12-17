import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoginPhotosComponent, PHOTO_MS } from './login-photos.component';
import { LoginPhoto } from 'src/app/app-config.service';

const photo = (name: string): LoginPhoto => ({ src: `data:,${name}`, caption: `Photo ${name}` });
const PHOTOS = ['a', 'b', 'c', 'd'].map(photo);

describe('LoginPhotosComponent', () => {
  let fixture: ComponentFixture<LoginPhotosComponent>;
  let component: LoginPhotosComponent;
  let calm: boolean;
  let motionChanged: ((event: { matches: boolean }) => void) | undefined;

  const create = (photos = PHOTOS) => {
    fixture = TestBed.createComponent(LoginPhotosComponent);
    fixture.componentRef.setInput('photos', photos);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };
  const image = (drawable = true) =>
    ({ decode: () => (drawable ? Promise.resolve() : Promise.reject()) }) as HTMLImageElement;
  const all = <T extends Element>(selector: string) =>
    Array.from<T>(fixture.nativeElement.querySelectorAll(selector));
  const on = () => {
    const shown = all<HTMLImageElement>('.photo--on');
    expect(shown.length).toBe(1);
    return shown[0];
  };

  beforeEach(() => {
    calm = false;
    motionChanged = undefined;
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduced-motion') && calm,
      addEventListener: (_: string, listener: typeof motionChanged) => (motionChanged = listener),
      removeEventListener: () => (motionChanged = undefined),
    }));
    vi.useFakeTimers();
  });

  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts with the first photo and loads no other before it is there', async () => {
    create();
    expect(all('.photo').length).toBe(1);
    expect(all('.photo--on').length).toBe(1);
    expect(all('.caption')[0].textContent).toContain(PHOTOS[0].caption);

    await component.loaded(0, image());
    fixture.detectChanges();
    expect(all('.photo').length).toBe(2);
  });

  it.each([2, 4])('shows %i photos in turn, and the first again after the last', async (count) => {
    create(PHOTOS.slice(0, count));
    for (let index = 0; index < count; index++) {
      expect(component.shown()).toBe(index);
      fixture.detectChanges();
      expect(on().getAttribute('src')).toBe(PHOTOS[index].src);
      expect(all('.caption')[0].textContent).toContain(PHOTOS[index].caption);
      await component.loaded(index, image());
      await component.loaded((index + 1) % count, image());
      vi.advanceTimersByTime(PHOTO_MS);
    }
    expect(component.shown()).toBe(0);
  });

  it('keeps the photo until the next one is there', async () => {
    create();
    await component.loaded(0, image());
    vi.advanceTimersByTime(3 * PHOTO_MS);
    expect(component.shown()).toBe(0);

    await component.loaded(1, image());
    vi.advanceTimersByTime(PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('waits for a slow photo instead of going back to the first', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    vi.advanceTimersByTime(2 * PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('leaves out a photo that does not arrive or cannot be drawn', async () => {
    create();
    await component.loaded(0, image());
    component.failed(1);
    await component.loaded(2, image(false));
    await component.loaded(3, image());
    vi.advanceTimersByTime(PHOTO_MS);
    expect(component.shown()).toBe(3);
  });

  it('puts the next photo up at once when the shown one breaks', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());

    component.failed(0);
    fixture.detectChanges();

    expect(component.shown()).toBe(1);
    expect(on().getAttribute('src')).toBe(PHOTOS[1].src);
  });

  it('does not come back to a photo that broke after it was shown', async () => {
    create();
    for (let index = 0; index < PHOTOS.length; index++) await component.loaded(index, image());
    vi.advanceTimersByTime(PHOTO_MS);
    expect(component.shown()).toBe(1);

    component.failed(0);
    vi.advanceTimersByTime(3 * PHOTO_MS);
    fixture.detectChanges();

    expect(component.shown()).toBe(1);
    expect(on().getAttribute('src')).toBe(PHOTOS[1].src);
  });

  it('shows a photo again once it can be drawn after all', async () => {
    create();
    for (let index = 0; index < 3; index++) await component.loaded(index, image());
    component.failed(2);
    await component.loaded(2, image());
    vi.advanceTimersByTime(2 * PHOTO_MS);

    expect(component.shown()).toBe(2);
    expect(component.broken().has(2)).toBe(false);
  });

  it('stops and goes on with the button', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    const [button] = all<HTMLButtonElement>('.pause');
    expect(button.getAttribute('aria-label')).toBe('Pause the photos');

    button.click();
    fixture.detectChanges();
    vi.advanceTimersByTime(2 * PHOTO_MS);
    expect(component.shown()).toBe(0);
    expect(button.getAttribute('aria-label')).toBe('Play the photos');
    expect(fixture.nativeElement.classList, 'the zoom stops too').toContain('paused');

    button.click();
    vi.advanceTimersByTime(PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('stands still for those who want less motion', async () => {
    calm = true;
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    vi.advanceTimersByTime(2 * PHOTO_MS);
    expect(component.shown()).toBe(0);
    expect(component.paused()).toBe(true);
  });

  it('stops when less motion is asked for while the page is open', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());

    motionChanged({ matches: true });
    vi.advanceTimersByTime(2 * PHOTO_MS);

    expect(component.shown()).toBe(0);
  });

  it('gives the first photo its full time, however long it took to arrive', async () => {
    create();
    vi.advanceTimersByTime(PHOTO_MS - 1000);
    await component.loaded(0, image());
    await component.loaded(1, image());

    vi.advanceTimersByTime(PHOTO_MS - 1000);
    expect(component.shown()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(component.shown()).toBe(1);
  });

  it('puts the next photo up as soon as it is there when the first cannot be shown', async () => {
    create();
    await component.loaded(0, image(false));
    fixture.detectChanges();
    expect(all('.caption').length, 'no caption for a photo that is not there').toBe(0);

    await component.loaded(1, image());
    fixture.detectChanges();

    expect(component.shown()).toBe(1);
    expect(all('.caption')[0].textContent).toContain(PHOTOS[1].caption);
  });

  it('waits for no further turn after sign-in', async () => {
    create();
    const turn = vi.spyOn(component, 'turn');
    await component.loaded(0, image());

    fixture.destroy();
    vi.advanceTimersByTime(PHOTO_MS);

    expect(turn).not.toHaveBeenCalled();
  });

  it.each([
    { outcome: 'can be drawn', drawable: true },
    { outcome: 'cannot be drawn', drawable: false },
  ])('waits for no further turn when a photo $outcome only after sign-in', async ({ drawable }) => {
    create();
    const turn = vi.spyOn(component, 'turn');
    await component.loaded(1, image());
    const late = component.loaded(0, image(drawable));

    fixture.destroy();
    await late;
    vi.advanceTimersByTime(PHOTO_MS);

    expect(turn).not.toHaveBeenCalled();
  });

  it('waits for no turn with a single photo', async () => {
    create([PHOTOS[0]]);
    const turn = vi.spyOn(component, 'turn');
    await component.loaded(0, image());
    vi.advanceTimersByTime(PHOTO_MS);
    expect(turn).not.toHaveBeenCalled();
  });

  it('shows a single photo without a button', () => {
    create([{ ...PHOTOS[0], credit: 'Somebody', focus: '20% 80%', srcset: 'data:,x 1200w' }]);
    const [image] = all<HTMLImageElement>('.photo--on');
    expect(image.style.objectPosition).toBe('20% 80%');
    expect(image.getAttribute('srcset')).toBe('data:,x 1200w');
    expect(all('.credit')[0].textContent).toContain('Somebody');
    expect(all('.pause').length).toBe(0);
  });
});
