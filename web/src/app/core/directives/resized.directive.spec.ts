import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, DebugElement, ChangeDetectionStrategy } from '@angular/core';

import { ResizedDirective } from './resized.directive';
import { By } from '@angular/platform-browser';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<div style="width: 10px" (appResized)="hasBeenResized()">{{ isResized }}</div>`,
  imports: [ResizedDirective],
})
class TestComponent {
  isResized = false;
  hasBeenResized() {
    this.isResized = true;
  }
}

describe('resizedDirective', () => {
  let resize: ResizeObserverCallback;
  const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() };

  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          resize = callback;
          return observer;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  let fixture: ComponentFixture<TestComponent>;
  let component: TestComponent;
  let divElement: DebugElement;

  beforeEach(() => {
    fixture = TestBed.configureTestingModule({
      imports: [ResizedDirective, TestComponent],
    }).createComponent(TestComponent);
    component = fixture.componentInstance;
    divElement = fixture.debugElement.query(By.css('div'));
    fixture.autoDetectChanges();
  });

  it('should respond to resize event', async () => {
    expect(component.isResized).toEqual(false);
    expect(observer.observe).toHaveBeenCalledWith(divElement.nativeElement);
    resize([{ contentRect: new DOMRect(0, 0, 20, 10) } as ResizeObserverEntry], observer);
    expect(component.isResized).toEqual(true);
    await fixture.whenStable();
    expect(divElement.nativeElement.textContent).toBe('true');
    fixture.destroy();
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });
});
