import type { Mock } from 'vitest';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { AvatarComponent } from './avatar.component';
import { AvatarService } from './avatar.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [AvatarComponent],
  template: `<app-avatar
    class="sl-avatar"
    [author]="author"
    [avatarInitials]="initials"
  ></app-avatar>`,
})
class HostComponent {
  author = 'alice@example.org';
  initials = 'AL';
}

describe('AvatarComponent', () => {
  const imageUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7XcAAAAASUVORK5CYII=';
  let fixture: ComponentFixture<HostComponent>;
  let avatarService: { acquire: Mock<AvatarService['acquire']> };
  const image = (): HTMLImageElement | null => fixture.nativeElement.querySelector('img');

  beforeEach(() => {
    avatarService = { acquire: vi.fn<AvatarService['acquire']>() };
    avatarService.acquire.mockReturnValue({
      url: of(imageUrl),
      release: vi.fn().mockName('release'),
    });
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{ provide: AvatarService, useValue: avatarService }],
      teardown: { destroyAfterEach: true },
    });
    fixture = TestBed.createComponent(HostComponent);
  });

  async function render() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('keeps initials visible while the image loads and suppresses the referrer', async () => {
    await render();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
    expect(image()!.getAttribute('src')).toBe(imageUrl);
    expect(image()!.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(image()!.getAttribute('loading')).toBe('lazy');
    image()!.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(image()!.style.visibility).toBe('visible');
  });

  it('leaves initials when there is no email URL', async () => {
    avatarService.acquire.mockReturnValue({
      url: of(null),
      release: vi.fn().mockName('release'),
    });
    await render();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
  });

  it('removes a missing or blocked image and retains the initials', async () => {
    await render();
    image()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('AL');
  });

  it('does not display the previous author if its lookup finishes last', async () => {
    const first = new Subject<string | null>();
    avatarService.acquire.mockReturnValue({
      url: first,
      release: vi.fn().mockName('release'),
    });
    fixture.detectChanges();
    avatarService.acquire.mockReturnValue({
      url: of(null),
      release: vi.fn().mockName('release'),
    });
    fixture.componentInstance.author = 'bob@example.org';
    fixture.componentInstance.initials = 'BO';
    await render();
    first.next(imageUrl);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('BO');
  });

  it('releases the avatar when destroyed', async () => {
    await render();
    const lease = avatarService.acquire.mock.results.at(-1)!.value;
    fixture.destroy();
    expect(lease.release).toHaveBeenCalledTimes(1);
  });

  it('removes the previous image when the author changes', async () => {
    await render();
    avatarService.acquire.mockReturnValue({
      url: of(null),
      release: vi.fn().mockName('release'),
    });
    const previous = avatarService.acquire.mock.results.at(-1)!.value;
    fixture.componentInstance.author = 'bec';
    fixture.componentInstance.initials = 'BE';
    await render();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.textContent.trim()).toBe('BE');
    expect(previous.release).toHaveBeenCalledTimes(1);
  });
  it('displays a retried avatar without changing the author or remounting', async () => {
    const updates = new Subject<string | null>();
    avatarService.acquire.mockReturnValue({ url: updates, release: vi.fn().mockName('release') });
    await render();
    updates.next(null);
    fixture.detectChanges();
    expect(image()).toBeNull();
    updates.next(imageUrl);
    fixture.detectChanges();
    expect(image()!.getAttribute('src')).toBe(imageUrl);
    image()!.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(image()!.style.visibility).toBe('visible');
    expect(avatarService.acquire).toHaveBeenCalledTimes(1);
  });

  it('keeps a loaded cached image visible when only initials change', async () => {
    await render();
    const previous = image()!;
    previous.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    fixture.componentInstance.initials = 'AK';
    await render();
    expect(image()).toBe(previous);
    expect(image()!.style.visibility).toBe('visible');
  });
});
