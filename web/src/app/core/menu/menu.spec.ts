import { ChangeDetectionStrategy, Component, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Menu } from '@angular/aria/menu';
import { MENU } from './menu';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <button ngMenuTrigger #more="ngMenuTrigger" [menu]="menu()">More</button>
    <ng-template [appMenuPanel]="more">
      <div ngMenu #menu="ngMenu" (itemSelected)="chosen.push($event)">
        <div ngMenuItem value="edit" searchTerm="Edit">Edit</div>
        <div ngMenuItem value="delete" searchTerm="Delete">Delete</div>
      </div>
    </ng-template>
  `,
  imports: [...MENU],
})
class MenuHostComponent {
  readonly menu = viewChild<Menu<string>>('menu');
  readonly chosen: string[] = [];
}

describe('MenuPanelDirective', () => {
  let fixture: ComponentFixture<MenuHostComponent>;
  const button = (): HTMLButtonElement => fixture.nativeElement.querySelector('button');
  const panel = () => document.querySelector<HTMLElement>('[role="menu"]');

  async function settle() {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function press(key: string) {
    document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    await settle();
  }

  beforeEach(async () => {
    fixture = TestBed.createComponent(MenuHostComponent);
    await settle();
  });

  it('shows the menu only while it is open', async () => {
    expect(panel()).toBeNull();
    button().click();
    await settle();
    expect(panel()).not.toBeNull();
    expect(button().getAttribute('aria-expanded')).toBe('true');
    button().click();
    await settle();
    expect(panel()).toBeNull();
  });

  it('runs what is chosen with the keyboard, and gives the focus back to the button', async () => {
    button().focus();
    await press('ArrowDown');
    expect(document.activeElement.textContent).toBe('Edit');
    await press('ArrowDown');
    expect(document.activeElement.textContent).toBe('Delete');
    await press('Enter');
    expect(fixture.componentInstance.chosen).toEqual(['delete']);
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it('closes on Escape and runs nothing', async () => {
    button().focus();
    await press('ArrowDown');
    await press('Escape');
    expect(panel()).toBeNull();
    expect(fixture.componentInstance.chosen).toEqual([]);
    expect(document.activeElement).toBe(button());
  });
});
