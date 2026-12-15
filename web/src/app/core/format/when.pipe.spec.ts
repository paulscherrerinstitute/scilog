import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Clock, TimeAgoPipe } from './when.pipe';

@Component({
  template: '{{ opened | timeAgo }}',
  imports: [TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class OpenedComponent {
  opened = new Date();
}

describe('TimeAgoPipe', () => {
  let fixture: ComponentFixture<OpenedComponent>;

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(OpenedComponent);
    fixture.autoDetectChanges();
  });

  afterEach(() => vi.useRealTimers());

  it('stops updating when its injector is destroyed', async () => {
    const clock = TestBed.inject(Clock);
    const previous = clock.now();
    TestBed.resetTestingModule();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clock.now()).toBe(previous);
  });

  it('moves on with the clock while the time it shows stays the same', async () => {
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.nativeElement.textContent).toBe('just now');

    await vi.advanceTimersByTimeAsync(2 * 60_000 + 100);
    expect(fixture.nativeElement.textContent).toBe('2 min ago');
  });
});
