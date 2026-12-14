import { TestBed } from '@angular/core/testing';
import { DashboardState } from '@shared/dashboard-state';
import { NavigationButtonComponent } from './navigation-button.component';

describe('NavigationButtonComponent', () => {
  it('toggles the original task index even when it is zero', () => {
    TestBed.configureTestingModule({ providers: [DashboardState] });
    const fixture = TestBed.createComponent(NavigationButtonComponent);
    const dashboard = TestBed.inject(DashboardState);
    dashboard.mounted.set(true);
    fixture.componentRef.setInput('container', [0]);
    fixture.componentRef.setInput('section', { type: 'tasks', icon: 'checklist', label: 'Tasks' });
    fixture.componentRef.setInput('widgetConfigs', [
      { id: 'task', config: { general: { type: 'tasks' } } },
    ]);
    const selected = vi.fn();
    fixture.componentInstance.selected.subscribe(selected);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    expect(selected).toHaveBeenCalledWith(0);
    dashboard.activeId.set('task');
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });
});
