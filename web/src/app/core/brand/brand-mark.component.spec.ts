import { TestBed } from '@angular/core/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { BrandMarkComponent } from './brand-mark.component';

describe('BrandMarkComponent', () => {
  const render = (config?: { logo?: string }, seasonal = false) => {
    TestBed.configureTestingModule({
      imports: [BrandMarkComponent],
      providers: config
        ? [{ provide: AppConfigService, useValue: { getConfig: () => config } }]
        : [],
    });
    const fixture = TestBed.createComponent(BrandMarkComponent);
    fixture.componentRef.setInput('seasonal', seasonal);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  afterEach(() => vi.useRealTimers());

  it.each([true, false])('only decorates opted-in marks in December (seasonal %s)', (seasonal) => {
    vi.setSystemTime(new Date(2026, 11, 22));
    const element = render({}, seasonal);
    expect(element.querySelectorAll('svg circle')).toHaveLength(seasonal ? 1 : 0);
  });

  it('removes Christmas decorations after midnight without recreating the mark', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 25, 23, 59, 50));
    const element = render({}, true);
    expect(element.querySelector('svg circle')).not.toBeNull();

    await vi.advanceTimersByTimeAsync(31_000);
    expect(element.querySelector('svg circle')).toBeNull();
    expect(element.querySelector('.bend')).not.toBeNull();
  });

  it('draws the SciLog mark without a configured logo', () => {
    const element = render({});
    expect(element.querySelector('svg')).not.toBeNull();
    expect(element.querySelector('img')).toBeNull();
  });

  it('draws the SciLog mark when no configuration is provided', () => {
    expect(render().querySelector('svg')).not.toBeNull();
  });

  it("shows the institute's logo from the configuration instead", () => {
    const element = render({ logo: 'assets/logo.png' }, true);
    expect(element.querySelector('img').getAttribute('src')).toBe('assets/logo.png');
    expect(element.querySelector('svg')).toBeNull();
  });
});
