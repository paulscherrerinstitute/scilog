import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScicatViewerComponent } from './scicat-viewer.component';
import { Dataset, ScicatService, ScicatUser } from '@shared/scicat.service';
import { of, Subject } from 'rxjs';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ScicatAuthService } from '@shared/auth-services/scicat-auth.service';
import { computed, signal, WritableSignal } from '@angular/core';
import { Logbooks } from '@model/logbooks';

describe('ScicatViewerComponent', () => {
  let component: ScicatViewerComponent;
  let fixture: ComponentFixture<ScicatViewerComponent>;
  let scicatServiceSpy: MockedObject<
    Pick<
      ScicatService,
      | 'getMyself'
      | 'getDatasetsSummary'
      | 'getProposalLinkedDatasets'
      | 'getDataset'
      | 'getDatasetDetailPageUrl'
      | 'getProposalPageUrl'
      | 'getUserLinkedDatasetsSummary'
      | 'linkLogbookToDataset'
      | 'unlinkLogbookFromDataset'
    >
  >;
  let logbookInfoServiceSpy: MockedObject<Pick<LogbookInfoService, 'logbookInfo'>>;
  let loggedIn: WritableSignal<boolean>;

  beforeEach(async () => {
    loggedIn = signal(false);
    scicatServiceSpy = {
      getMyself: vi.fn().mockName('ScicatService.getMyself'),
      getDatasetsSummary: vi.fn().mockName('ScicatService.getDatasetsSummary'),
      getProposalLinkedDatasets: vi.fn().mockName('ScicatService.getProposalLinkedDatasets'),
      getDataset: vi.fn().mockName('ScicatService.getDataset'),
      getDatasetDetailPageUrl: vi.fn().mockName('ScicatService.getDatasetDetailPageUrl'),
      getProposalPageUrl: vi.fn().mockName('ScicatService.getProposalPageUrl'),
      getUserLinkedDatasetsSummary: vi.fn().mockName('ScicatService.getUserLinkedDatasetsSummary'),
      linkLogbookToDataset: vi.fn(),
      unlinkLogbookFromDataset: vi.fn().mockName('ScicatService.unlinkLogbookFromDataset'),
    };

    scicatServiceSpy.getMyself.mockReturnValue(of(null));
    scicatServiceSpy.getDatasetsSummary.mockReturnValue(of([]));
    scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(of([]));
    scicatServiceSpy.getDataset.mockReturnValue(of({} as Dataset));
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(of([]));

    logbookInfoServiceSpy = {
      logbookInfo: undefined,
    };
    logbookInfoServiceSpy.logbookInfo = { id: 'book', ownerGroup: 'group1' } as Logbooks;

    await TestBed.configureTestingModule({
      imports: [ScicatViewerComponent],
      providers: [
        { provide: ScicatService, useValue: scicatServiceSpy },
        {
          provide: LogbookInfoService,
          useValue: logbookInfoServiceSpy,
        },
        {
          provide: ScicatAuthService,
          useValue: {
            loggedIn,
            session: computed(() => (loggedIn() ? { isCurrent: () => true } : null)),
            connect: () => {},
            markLoggedOut: () => {},
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScicatViewerComponent);
    component = fixture.componentInstance;
  });

  it('cancels A and keeps B selected when A finishes late', () => {
    const first = new Subject<Dataset>();
    scicatServiceSpy.getDataset
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(of({ pid: 'B' } as Dataset));
    component.onDatasetSelect({ value: 'A' } as any);
    TestBed.tick();
    expect(first.observed).toBe(true);
    component.onDatasetSelect({ value: 'B' } as any);
    TestBed.tick();
    expect(first.observed).toBe(false);
    first.next({ pid: 'A' } as Dataset);
    expect(component.selectedDataset?.pid).toBe('B');
    expect(component.datasetFetching).toBe(false);
  });
  it('links the submitted PID after the selection changes', () => {
    loggedIn.set(true);
    const ack = new Subject<boolean>();
    scicatServiceSpy.getDataset.mockImplementation((pid) => of({ pid } as Dataset));
    scicatServiceSpy.linkLogbookToDataset.mockReturnValue(ack);
    component.onDatasetSelect({ value: 'A' } as any);
    TestBed.tick();
    component.linkLogbook();
    component.linkLogbook();
    component.unlinkLogbook();
    expect(scicatServiceSpy.linkLogbookToDataset).toHaveBeenCalledTimes(1);
    expect(scicatServiceSpy.unlinkLogbookFromDataset).not.toHaveBeenCalled();
    component.onDatasetSelect({ value: 'B' } as any);
    TestBed.tick();
    ack.next(true);
    expect(scicatServiceSpy.linkLogbookToDataset).toHaveBeenCalledWith('book', 'A');
    expect(component.isUserLinkedDataset('A')).toBe(true);
    expect(component.isUserLinkedDataset('B')).toBe(false);
    expect(component.selectedDataset?.pid).toBe('B');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('populates dataset summary list on init', () => {
    scicatServiceSpy.getDatasetsSummary.mockReturnValue(
      of([
        { pid: '1', datasetName: 'Dataset 1', creationTime: '2024-01-01' },
        { pid: '2', datasetName: 'Dataset 2', creationTime: '2024-01-02' },
      ]),
    );

    TestBed.tick();

    expect(scicatServiceSpy.getDatasetsSummary).toHaveBeenCalled();
    expect(component.datasetSummary().length).toBe(2);
    expect(component.datasetSummary()[0].datasetName).toBe('Dataset 1');
  });

  it('appends new proposal linked datasets on init', () => {
    scicatServiceSpy.getDatasetsSummary.mockReturnValue(
      of([
        { pid: '1', datasetName: 'Dataset 1', creationTime: '2024-01-01' },
        { pid: '3', datasetName: 'Dataset 3', creationTime: '2022-01-01' },
      ]),
    );
    scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(
      of([
        { pid: '1', datasetName: 'Dataset 1', creationTime: '2024-01-01' },
        { pid: '2', datasetName: 'Dataset 2', creationTime: '2024-01-02' },
      ]),
    );

    TestBed.tick();

    expect(component.datasetSummary().length).toBe(3);
    expect(component.datasetSummary()[0].datasetName).toBe('Dataset 2');
  });

  it('retries a manually selected dataset when reselected', async () => {
    const first = new Subject<Dataset>();
    scicatServiceSpy.getDataset
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(of({ pid: 'A' } as Dataset));
    component.onDatasetSelect({ value: 'A' } as Parameters<typeof component.onDatasetSelect>[0]);
    TestBed.tick();
    first.error(new Error('Offline'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.selectedDataset).toBeNull();
    component.onDatasetSelect({ value: 'A' } as Parameters<typeof component.onDatasetSelect>[0]);
    TestBed.tick();
    expect(scicatServiceSpy.getDataset.mock.calls).toEqual([['A'], ['A']]);
    expect(component.selectedDataset?.pid).toBe('A');
  });

  it('allows retrying the only automatic selection after a detail failure', async () => {
    const dataset = { pid: 'A', datasetName: 'Measurement', creationTime: '2024-01-02' };
    scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(of([dataset]));
    const first = new Subject<Dataset>();
    scicatServiceSpy.getDataset
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(of(dataset as Dataset));
    TestBed.tick();
    first.error(new Error('Offline'));
    await fixture.whenStable();
    TestBed.tick();
    expect(component.selectedDataset).toBeNull();
    component.onDatasetSelect({ value: 'A' } as Parameters<typeof component.onDatasetSelect>[0]);
    TestBed.tick();
    expect(scicatServiceSpy.getDataset.mock.calls).toEqual([['A'], ['A']]);
    expect(component.selectedDataset?.pid).toBe('A');
  });

  it('selects the first proposal linked dataset on init', () => {
    scicatServiceSpy.getDatasetsSummary.mockReturnValue(
      of([{ pid: '3', datasetName: 'Dataset 3', creationTime: '2022-01-01' }]),
    );
    scicatServiceSpy.getDataset.mockReturnValue(
      of({ pid: '2', datasetName: 'Dataset 2', creationTime: '2024-01-02' } as Dataset),
    );
    scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(
      of([{ pid: '2', datasetName: 'Dataset 2', creationTime: '2024-01-02' }]),
    );

    TestBed.tick();

    expect(component.selectedDataset?.pid).toBe('2');
  });

  it('selects the first user linked dataset on init if no proposal linked datasets', () => {
    scicatServiceSpy.getDatasetsSummary.mockReturnValue(
      of([{ pid: '3', datasetName: 'Dataset 3', creationTime: '2022-01-01' }]),
    );
    scicatServiceSpy.getDataset.mockReturnValue(
      of({ pid: '4', datasetName: 'Dataset 4', creationTime: '2024-01-03' } as Dataset),
    );
    scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(of([]));
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(
      of([{ pid: '4', datasetName: 'Dataset 4', creationTime: '2024-01-03' }]),
    );

    TestBed.tick();

    expect(component.selectedDataset?.pid).toBe('4');
  });

  describe('filteredDatasetSummary', () => {
    // Test all four cases for when signals (showProposalLinked, showUserLinked) = (true x false)
    const ds1 = { pid: '1', datasetName: 'Proposal-only', creationTime: '2024-01-01' };
    const ds2 = { pid: '2', datasetName: 'User-only', creationTime: '2024-01-02' };
    const ds3 = { pid: '3', datasetName: 'Both-linked', creationTime: '2024-01-03' };
    const ds4 = { pid: '4', datasetName: 'Unlinked', creationTime: '2024-01-04' };

    beforeEach(() => {
      scicatServiceSpy.getDatasetsSummary.mockReturnValue(of([ds1, ds2, ds3, ds4]));
      scicatServiceSpy.getProposalLinkedDatasets.mockReturnValue(of([ds1, ds3]));
      scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(of([ds2, ds3]));
      scicatServiceSpy.getDataset.mockReturnValue(of({ pid: '1' } as Dataset));
      TestBed.tick();
    });

    const cases: {
      showProposalLinked: boolean;
      showUserLinked: boolean;
      expectedPids: string[];
    }[] = [
      {
        showProposalLinked: false,
        showUserLinked: false,
        expectedPids: ['1', '2', '3', '4'],
      },
      {
        showProposalLinked: true,
        showUserLinked: false,
        expectedPids: ['1', '3'],
      },
      {
        showProposalLinked: false,
        showUserLinked: true,
        expectedPids: ['2', '3'],
      },
      {
        showProposalLinked: true,
        showUserLinked: true,
        expectedPids: ['1', '2', '3'],
      },
    ];

    cases.forEach(({ showProposalLinked, showUserLinked, expectedPids }) => {
      it(`populates expected pids=[${expectedPids}] when showProposalLinked=${showProposalLinked}, showUserLinked=${showUserLinked}`, () => {
        component.showProposalLinked.set(showProposalLinked);
        component.showUserLinked.set(showUserLinked);

        expect(component.filteredDatasetSummary().map((ds) => ds.pid)).toEqual(expectedPids);
      });
    });
  });
  describe('hasWriteAccess', () => {
    const dataset = { pid: '1', ownerGroup: 'group1' } as Dataset;

    it('returns false when the scicat user is not available i.e. not logged in', () => {
      scicatServiceSpy.getMyself.mockReturnValue(of(null));

      TestBed.tick();

      expect(component.hasWriteAccess(dataset)).toBe(false);
    });

    it('returns true when the user access groups include the dataset owner group', () => {
      loggedIn.set(true);
      scicatServiceSpy.getMyself.mockReturnValue(
        of({ profile: { accessGroups: ['group2', 'group1'] } } as ScicatUser),
      );

      TestBed.tick();

      expect(component.hasWriteAccess(dataset)).toBe(true);
    });

    it('returns false after being logged out of SciCat, even with a stale user', () => {
      loggedIn.set(true);
      scicatServiceSpy.getMyself.mockReturnValue(
        of({ profile: { accessGroups: ['group1'] } } as ScicatUser),
      );
      TestBed.tick();

      loggedIn.set(false);

      expect(component.hasWriteAccess(dataset)).toBe(false);
    });

    it('returns false when the user access groups do not include the dataset owner group', () => {
      loggedIn.set(true);
      scicatServiceSpy.getMyself.mockReturnValue(
        of({ profile: { accessGroups: ['group2'] } } as ScicatUser),
      );

      TestBed.tick();

      expect(component.hasWriteAccess(dataset)).toBe(false);
    });
  });

  describe('unlinkLogbook', () => {
    it('removes pid from userLinkedPids on success', () => {
      scicatServiceSpy.getDatasetsSummary.mockReturnValue(
        of([{ pid: '5', datasetName: 'Dataset 5', creationTime: '2024-01-05' }]),
      );
      scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(
        of([{ pid: '5', datasetName: 'Dataset 5', creationTime: '2024-01-05' }]),
      );
      scicatServiceSpy.getDataset.mockReturnValue(
        of({ pid: '5', datasetName: 'Dataset 5', creationTime: '2024-01-05' } as Dataset),
      );
      loggedIn.set(true);
      scicatServiceSpy.unlinkLogbookFromDataset.mockReturnValue(of(true));
      logbookInfoServiceSpy.logbookInfo = { ownerGroup: 'group1', id: 'lb1' } as any;

      TestBed.tick();
      expect(component.isUserLinkedDataset('5')).toBe(true);

      expect(component.selectedDataset?.pid).toBe('5');
      component.unlinkLogbook();

      expect(scicatServiceSpy.unlinkLogbookFromDataset).toHaveBeenCalledWith('lb1', '5');
      expect(component.isUserLinkedDataset('5')).toBe(false);
    });
  });
});
