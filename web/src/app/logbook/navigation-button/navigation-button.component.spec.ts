import { TestBed } from '@angular/core/testing';
import { DashboardState } from '@shared/dashboard-state';
import { NavigationButtonComponent } from './navigation-button.component';

describe('NavigationButtonComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [DashboardState] });
  });

  it('emits the Tasks widget and reflects its visibility', () => {
    const fixture = TestBed.createComponent(NavigationButtonComponent);
    const dashboard = TestBed.inject(DashboardState);
    dashboard.mounted.set(true);
    fixture.componentRef.setInput('section', { type: 'tasks', icon: 'checklist', label: 'Tasks' });
    const tasks = { id: 'task', config: { general: { type: 'tasks' } } };
    fixture.componentRef.setInput('widgets', [tasks]);
    const selected = vi.fn();
    fixture.componentInstance.selected.subscribe(selected);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    expect(selected).toHaveBeenCalledExactlyOnceWith(tasks);
    dashboard.activeId.set('task');
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it.each([
    ['tasks', 'true'],
    ['snippetViewer', null],
  ])('reports the initial expanded state for %s', (type, expanded) => {
    const fixture = TestBed.createComponent(NavigationButtonComponent);
    const dashboard = TestBed.inject(DashboardState);
    dashboard.mounted.set(true);
    dashboard.activeId.set('current');
    fixture.componentRef.setInput('section', { type, icon: 'book', label: type });
    fixture.componentRef.setInput('widgets', [{ id: 'current', config: { general: { type } } }]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button').getAttribute('aria-expanded')).toBe(
      expanded,
    );
  });

  it('selects the second logbook by identity from the menu', async () => {
    const fixture = TestBed.createComponent(NavigationButtonComponent);
    const widgets = ['first', 'second'].map((id) => ({
      id,
      config: { general: { type: 'logbook', title: id } },
    }));
    fixture.componentRef.setInput('section', { type: 'logbook', icon: 'book', label: 'Logbook' });
    fixture.componentRef.setInput('widgets', widgets);
    const selected = vi.fn();
    fixture.componentInstance.selected.subscribe(selected);
    fixture.detectChanges();
    fixture.nativeElement.querySelector('button').click();
    await fixture.whenStable();
    expect(selected).not.toHaveBeenCalled();
    const entries = document.querySelectorAll<HTMLElement>('[role="menuitem"]');
    expect(entries[1].textContent.trim()).toBe('second');
    entries[1].click();
    expect(selected).toHaveBeenCalledExactlyOnceWith(widgets[1]);
  });
});
