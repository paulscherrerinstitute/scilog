import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';

import { ChartComponent } from './chart.component';
import { ViewsService } from '@shared/views.service';
import { PlotDataService } from '@shared/remote-data.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { of } from 'rxjs';

class ViewsServiceMock {
  currentWidgetConfigs = of({});
}

class LogbookInfoMock {
  logbookInfo = {
    id: '1234',
  };
}

describe('ChartComponent', () => {
  let component: ChartComponent;
  let fixture: ComponentFixture<ChartComponent>;
  let plotSpy: any;
  // let logbookSpy:any;
  let changestreamSpy: any;

  beforeEach(waitForAsync(() => {
    plotSpy = jasmine.createSpyObj('PlotDataService', ['getPlotSnippets']);
    // logbookSpy = jasmine.createSpyObj("LogbookInfoService", ['currentView']);

    changestreamSpy = jasmine.createSpyObj('ChangeStreamService', ['getNotification']);
    changestreamSpy.getNotification.and.returnValue(of({}));

    TestBed.configureTestingModule({
      imports: [ChartComponent],
      providers: [
        { provide: ViewsService, useClass: ViewsServiceMock },
        { provide: PlotDataService, useValue: plotSpy },
        { provide: LogbookInfoService, useClass: LogbookInfoMock },
        { provide: ChangeStreamService, useValue: changestreamSpy },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(ChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders plot updates with logarithmic counts and the registered chart components', () => {
    component.snippetData = {
      name: 'Intensity',
      plottable: [
        { x: 1, y: 10 },
        { x: 2, y: 100 },
      ],
    } as any;
    component.updateChartData();
    fixture.detectChanges();

    const chart = component.chart.chart;
    expect(chart.data.datasets[0].label).toBe('Intensity');
    expect(chart.data.datasets[0].data).toEqual([10, 100]);
    expect(chart.data.labels).toEqual([1, 2]);
    expect(chart.scales['y'].type).toBe('logarithmic');
    expect(chart.options.scales['y']).toEqual(
      jasmine.objectContaining({ title: jasmine.objectContaining({ text: 'Counts' }) }),
    );
    expect(chart.options.scales['x'].ticks.maxTicksLimit).toBe(5);

    component.snippetData = {
      name: 'Updated intensity',
      plottable: [{ x: 3, y: 1000 }],
    } as any;
    component.updateChartData();
    fixture.detectChanges();
    expect(chart.data.datasets[0].label).toBe('Updated intensity');
    expect(chart.data.datasets[0].data).toEqual([1000]);
    expect(chart.data.labels).toEqual([3]);
  });
});
