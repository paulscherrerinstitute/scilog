import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { DashboardItemComponent } from './dashboard-item.component';
import { ViewsService } from '@shared/views.service';
import { ViewsServiceMock } from 'src/testing/logbook-mocks';

describe('DashboardItemComponent', () => {
  let component: DashboardItemComponent;
  let fixture: ComponentFixture<DashboardItemComponent>;
  let viewsSpy: any;
  viewsSpy = {
    getLogbookViews: vi.fn().mockName('ViewsService.getLogbookViews'),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [{ provide: ViewsService, useClass: ViewsServiceMock }],
      imports: [MatDialogModule, RouterTestingModule, DashboardItemComponent],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(DashboardItemComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
