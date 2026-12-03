import {
  Component,
  Input,
  OnInit,
  ViewChild,
  OnDestroy,
  AfterViewInit,
  ElementRef,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Subscription } from 'rxjs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ChangeStreamService } from '@shared/change-stream.service';
import { Basesnippets } from '@model/basesnippets';
import { ViewsService } from '@shared/views.service';
import { PlotDataService } from '@shared/remote-data.service';
import { WidgetConfig, WidgetItemConfig } from '@model/config';
import { BaseChartDirective, provideCharts, withDefaultRegisterables } from 'ng2-charts';
import { ChartConfiguration } from 'chart.js';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-chart',
  templateUrl: './chart.component.html',
  styleUrls: ['./chart.component.css'],
  imports: [BaseChartDirective],
  providers: [provideCharts(withDefaultRegisterables())],
})
export class ChartComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input()
  configIndex: number;

  @ViewChild(BaseChartDirective) chart: BaseChartDirective;
  @ViewChild('graph') graph: ElementRef<HTMLDivElement>;
  private resizeObserver: ResizeObserver;

  config: WidgetItemConfig;
  snippetId: string;
  snippetData: Basesnippets = null;

  public lineChartLabels = [];
  public lineChartData = [
    { data: [], label: '' },
    // {data: [90, 150, 200, 45], label: '2018'}
  ];
  public lineChartType = 'line' as const;

  subscriptions: Subscription[] = [];

  lineChartOptions: ChartConfiguration<'line'>['options'] = {
    responsive: true,
    maintainAspectRatio: false,
    scales: {
      y: {
        title: { display: true, text: 'Counts' },
        type: 'logarithmic',
      },
      x: { ticks: { maxTicksLimit: 5 } },
    },
    animation: { duration: 50 },
  };
  snippetSubscription: any;
  notificationSubscription: any;

  constructor(
    private views: ViewsService,
    private dataService: PlotDataService,
    private logbookInfo: LogbookInfoService,
    private notificationService: ChangeStreamService,
  ) {}

  ngOnInit(): void {
    console.log('create chartComponent');
    this.subscriptions.push(
      this.views.currentWidgetConfigs.subscribe((config: WidgetConfig[]) => {
        console.log(this.configIndex);
        console.log(config);
        if (
          config != null &&
          typeof this.configIndex != 'undefined' &&
          this.configIndex < config.length
        ) {
          console.log(config);
          this.snippetId = config[this.configIndex].config.filter.targetId;
          this.config = config[this.configIndex].config;
          if (this.snippetId) {
            this.getPlotSnippets();
          }
          this.startNotificationManager();
        }
      }),
    );
  }

  ngAfterViewInit(): void {
    // Gridster can lay out the widget after Chart.js has measured a zero-sized
    // container. Resize from the final container bounds, also when widgets move.
    this.resizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) this.chart?.chart?.resize(width, height);
    });
    this.resizeObserver.observe(this.graph.nativeElement);
  }

  startNotificationManager() {
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
    console.log(this.logbookInfo.logbookInfo.id);
    let configPlot = this.config;
    configPlot.filter.snippetType = ['plot'];
    this.notificationSubscription = this.notificationService
      .getNotification(this.logbookInfo.logbookInfo.id, configPlot)
      .subscribe((data) => {
        console.log(data);
        if (this.snippetData != null) {
          if (data.id == this.snippetData.id) {
            for (const key in data.content) {
              this.snippetData[key] = data.content[key];
            }
          }
          this.updateChartData();
        }
      });
  }

  async getPlotSnippets() {
    let snippet = await this.dataService.getPlotSnippets(this.snippetId);
    this.snippetData = snippet[0];
    console.log(this.snippetData);
    if (typeof this.snippetData != 'undefined') {
      this.updateChartData();
    }
  }

  updateChartData() {
    this.lineChartLabels = [];
    this.lineChartData[0]['data'] = [];
    this.lineChartData[0]['label'] = this.snippetData['name'];
    if (typeof this.snippetData['plottable'] != 'undefined') {
      this.snippetData['plottable'].forEach((entry) => {
        this.lineChartLabels.push(entry['x']);
        this.lineChartData[0]['data'].push(entry['y']);
      });
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    //Called once, before the instance is destroyed.
    //Add 'implements OnDestroy' to the class.
    console.log('destroy snippetViewerComponent');
    this.subscriptions.forEach((sub) => {
      sub.unsubscribe();
    });
    if (this.snippetSubscription != null) {
      this.snippetSubscription.unsubscribe();
    }
    if (this.notificationSubscription != null) {
      this.notificationSubscription.unsubscribe();
    }
  }
}
