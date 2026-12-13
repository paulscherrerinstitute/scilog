import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { NavigationButtonComponent } from './navigation-button.component';

describe('NavigationButtonComponent', () => {
  it('follows deep links and redirects without another interaction', async () => {
    const events = new Subject<NavigationEnd>();
    const router = { events, url: '/logbooks/A/dashboard-item?id=1#note', navigate: vi.fn() };
    TestBed.configureTestingModule({
      imports: [NavigationButtonComponent],
      providers: [{ provide: Router, useValue: router }],
    });
    const fixture = TestBed.createComponent(NavigationButtonComponent);
    fixture.componentRef.setInput('container', [1]);
    fixture.componentRef.setInput('logbookId', 'A');
    fixture.componentRef.setInput('type', 'logbook');
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-current')).toBe('page');
    events.next(new NavigationEnd(1, router.url, '/logbooks/A/dashboard'));
    await fixture.whenStable();
    expect(button.hasAttribute('aria-current')).toBe(false);
    button.click();
    expect(router.navigate).toHaveBeenCalledWith(['/logbooks', 'A', 'dashboard-item'], {
      queryParams: { id: 1 },
    });
  });
});
