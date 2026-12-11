import { TestBed } from '@angular/core/testing';
import { AppConfigService } from 'src/app/app-config.service';
import { BrandMarkComponent } from './brand-mark.component';

describe('BrandMarkComponent', () => {
  const render = (config?: { logo?: string }) => {
    TestBed.configureTestingModule({
      imports: [BrandMarkComponent],
      providers: config
        ? [{ provide: AppConfigService, useValue: { getConfig: () => config } }]
        : [],
    });
    const fixture = TestBed.createComponent(BrandMarkComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('draws the SciLog mark without a configured logo', () => {
    const element = render({});
    expect(element.querySelector('svg')).not.toBeNull();
    expect(element.querySelector('img')).toBeNull();
  });

  it('draws the SciLog mark when no configuration is provided', () => {
    expect(render().querySelector('svg')).not.toBeNull();
  });

  it("shows the institute's logo from the configuration instead", () => {
    const element = render({ logo: 'assets/logo.png' });
    expect(element.querySelector('img').getAttribute('src')).toBe('assets/logo.png');
    expect(element.querySelector('svg')).toBeNull();
  });
});
