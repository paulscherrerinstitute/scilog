import type { Mock } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, finalize, of, Subject } from 'rxjs';
import { AvatarComponent } from './avatar.component';
import { AvatarService } from './avatar.service';

describe('AvatarComponent', () => {
  const imageUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7XcAAAAASUVORK5CYII=';
  let fixture: ComponentFixture<AvatarComponent>;
  let avatarService: { urlFor: Mock<AvatarService['urlFor']> };
  const image = (): HTMLImageElement | null => fixture.nativeElement.querySelector('img');

  beforeEach(() => {
    avatarService = { urlFor: vi.fn<AvatarService['urlFor']>() };
    avatarService.urlFor.mockReturnValue(of(imageUrl));
    TestBed.configureTestingModule({
      imports: [AvatarComponent],
      providers: [{ provide: AvatarService, useValue: avatarService }],
      teardown: { destroyAfterEach: true },
    });
    fixture = TestBed.createComponent(AvatarComponent);
    fixture.componentRef.setInput('author', 'alice@example.org');
    fixture.componentRef.setInput('avatarInitials', 'AL');
  });

  it('keeps initials visible while the image loads and suppresses the referrer', async () => {
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
    expect(image()!.getAttribute('src')).toBe(imageUrl);
    expect(image()!.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(image()!.getAttribute('loading')).toBe('lazy');
    image()!.dispatchEvent(new Event('load'));
    await fixture.whenStable();
    expect(image()!.style.visibility).toBe('visible');
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  it('leaves initials when there is no email URL', async () => {
    avatarService.urlFor.mockReturnValue(of(null));
    await fixture.whenStable();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
  });

  it('removes a missing or blocked image and retains the initials', async () => {
    await fixture.whenStable();
    image()!.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
  });

  it('does not display the previous author if its lookup finishes last', async () => {
    const first = new Subject<string | null>();
    avatarService.urlFor.mockReturnValue(first);
    await fixture.whenStable();
    avatarService.urlFor.mockReturnValue(of(null));
    fixture.componentRef.setInput('author', 'bob@example.org');
    fixture.componentRef.setInput('avatarInitials', 'BO');
    await fixture.whenStable();
    first.next(imageUrl);
    await fixture.whenStable();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('BO');
  });

  it('releases the avatar when destroyed', async () => {
    const released = vi.fn();
    avatarService.urlFor.mockReturnValue(
      new BehaviorSubject<string | null>(imageUrl).pipe(finalize(released)),
    );
    await fixture.whenStable();
    fixture.destroy();
    expect(released).toHaveBeenCalledTimes(1);
  });

  it('removes the previous image when the author changes', async () => {
    const released = vi.fn();
    avatarService.urlFor.mockReturnValue(
      new BehaviorSubject<string | null>(imageUrl).pipe(finalize(released)),
    );
    await fixture.whenStable();
    avatarService.urlFor.mockReturnValue(of(null));
    fixture.componentRef.setInput('author', 'bec');
    fixture.componentRef.setInput('avatarInitials', 'BE');
    await fixture.whenStable();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('BE');
    expect(released).toHaveBeenCalledTimes(1);
  });
  it('displays a retried avatar without changing the author or remounting', async () => {
    const updates = new Subject<string | null>();
    avatarService.urlFor.mockReturnValue(updates);
    await fixture.whenStable();
    updates.next(null);
    await fixture.whenStable();
    expect(image()).toBeNull();
    updates.next(imageUrl);
    await fixture.whenStable();
    expect(image()!.getAttribute('src')).toBe(imageUrl);
    image()!.dispatchEvent(new Event('load'));
    await fixture.whenStable();
    expect(image()!.style.visibility).toBe('visible');
    expect(avatarService.urlFor).toHaveBeenCalledTimes(1);
  });

  it('keeps a loaded cached image visible when only initials change', async () => {
    await fixture.whenStable();
    const previous = image()!;
    previous.dispatchEvent(new Event('load'));
    await fixture.whenStable();
    fixture.componentRef.setInput('avatarInitials', 'AK');
    await fixture.whenStable();
    expect(image()).toBe(previous);
    expect(image()!.style.visibility).toBe('visible');
  });
});
