import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LoginPhotosComponent, PHOTO_MS } from './login-photos.component';
import { LoginPhoto } from 'src/app/app-config.service';

const photo = (name: string): LoginPhoto => ({ src: `data:,${name}`, caption: `Photo ${name}` });
const PHOTOS = ['a', 'b', 'c', 'd'].map(photo);

describe('LoginPhotosComponent', () => {
  let fixture: ComponentFixture<LoginPhotosComponent>;
  let component: LoginPhotosComponent;
  let calm: boolean;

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

  beforeEach(() => {
    calm = false;
    const matchMedia = window.matchMedia.bind(window);
    spyOn(window, 'matchMedia').and.callFake((query: string) =>
      query.includes('reduced-motion') ? ({ matches: calm } as MediaQueryList) : matchMedia(query),
    );
    jasmine.clock().install();
  });

  afterEach(() => {
    fixture.destroy();
    jasmine.clock().uninstall();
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

  it('goes to the next photo after a while, and back to the first after the last', async () => {
    create();
    for (let index = 0; index < PHOTOS.length; index++) {
      expect(component.shown()).toBe(index);
      await component.loaded(index, image());
      await component.loaded((index + 1) % PHOTOS.length, image());
      jasmine.clock().tick(PHOTO_MS);
    }
    expect(component.shown()).toBe(0);
  });

  it('keeps the photo until the next one is there', async () => {
    create();
    await component.loaded(0, image());
    jasmine.clock().tick(3 * PHOTO_MS);
    expect(component.shown()).toBe(0);

    await component.loaded(1, image());
    jasmine.clock().tick(PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('waits for a slow photo instead of going back to the first', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    jasmine.clock().tick(2 * PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('leaves out a photo that does not arrive or cannot be drawn', async () => {
    create();
    await component.loaded(0, image());
    component.failed(1);
    await component.loaded(2, image(false));
    await component.loaded(3, image());
    jasmine.clock().tick(PHOTO_MS);
    expect(component.shown()).toBe(3);
  });

  it('stops and goes on with the button', async () => {
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    const [button] = all<HTMLButtonElement>('.pause');
    expect(button.getAttribute('aria-label')).toBe('Pause the photos');

    button.click();
    fixture.detectChanges();
    jasmine.clock().tick(2 * PHOTO_MS);
    expect(component.shown()).toBe(0);
    expect(button.getAttribute('aria-label')).toBe('Play the photos');

    button.click();
    jasmine.clock().tick(PHOTO_MS);
    expect(component.shown()).toBe(1);
  });

  it('stands still for those who want less motion', async () => {
    calm = true;
    create();
    await component.loaded(0, image());
    await component.loaded(1, image());
    jasmine.clock().tick(2 * PHOTO_MS);
    expect(component.shown()).toBe(0);
    expect(component.paused()).toBeTrue();
  });

  it('shows another photo when the first one fails, also without motion', async () => {
    calm = true;
    create();
    component.failed(0);
    fixture.detectChanges();
    expect(all('.photo').length).toBe(2);

    await component.loaded(1, image());
    fixture.detectChanges();
    expect(component.shown()).toBe(1);
    expect(all('.photo')[1].classList).toContain('photo--on');
    expect(all('.caption')[0].textContent).toContain(PHOTOS[1].caption);

    await component.loaded(2, image());
    expect(component.shown()).toBe(1);
  });

  it('looks further when the second one fails as well', async () => {
    calm = true;
    create();
    await component.loaded(0, image(false));
    component.failed(1);
    await component.loaded(2, image());
    expect(component.shown()).toBe(2);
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
