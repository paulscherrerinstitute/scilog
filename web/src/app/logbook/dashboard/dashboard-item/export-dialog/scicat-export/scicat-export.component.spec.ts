import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';

import { ScicatExportComponent } from './scicat-export.component';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { ScicatService } from '@shared/scicat.service';
import { RocrateService } from '@shared/rocrate.service';
import { SnackbarService } from '@shared/snackbar.service';
import { LogbookInfoService } from '@shared/logbook-info.service';
import { ScicatAuthService } from '@shared/auth-services/scicat-auth.service';
import { ServerSettingsService } from '@shared/config/server-settings.service';
import { deferred } from 'src/testing/deferred';
import { of, throwError } from 'rxjs';

describe('ScicatExportComponent', () => {
  let component: ScicatExportComponent;
  let fixture: ComponentFixture<ScicatExportComponent>;
  let logbookItemDataSpy: any;
  let scicatServiceSpy: any;
  let rocrateServiceSpy: any;
  let snackBarSpy: any;

  logbookItemDataSpy = {
    exportScicatRoCrate: vi.fn().mockName('LogbookItemDataService.exportScicatRoCrate'),
  };
  scicatServiceSpy = {
    getMyself: vi.fn().mockName('ScicatService.getMyself'),
    getDatasetDetailPageUrl: vi.fn().mockName('ScicatService.getDatasetDetailPageUrl'),
    getUserLinkedDatasetsSummary: vi.fn().mockName('ScicatService.getUserLinkedDatasetsSummary'),
  };
  rocrateServiceSpy = {
    importRoCrate: vi.fn().mockName('RocrateService.importRoCrate'),
  };
  snackBarSpy = {
    showSnackbarMessage: vi.fn().mockName('SnackbarService.showSnackbarMessage'),
  };

  const logbookInfoService = { logbookInfo: { ownerGroup: 'psi-demo', id: 'test-logbook-id' } };

  beforeEach(async () => {
    logbookItemDataSpy.exportScicatRoCrate.mockResolvedValue(
      new Blob(['zip'], { type: 'application/zip' }),
    );
    scicatServiceSpy.getMyself.mockReturnValue(
      of({ profile: { accessGroups: ['psi-demo', 'p22281'] } }),
    );
    scicatServiceSpy.getDatasetDetailPageUrl.mockReturnValue(
      'https://discovery.example/datasets/pid',
    );
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(of([]));
    rocrateServiceSpy.importRoCrate.mockReturnValue(of('20.500.11935/pid'));

    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, ScicatExportComponent],
      providers: [
        { provide: LogbookItemDataService, useValue: logbookItemDataSpy },
        { provide: ScicatService, useValue: scicatServiceSpy },
        { provide: RocrateService, useValue: rocrateServiceSpy },
        { provide: SnackbarService, useValue: snackBarSpy },
        { provide: LogbookInfoService, useValue: logbookInfoService },
        { provide: ServerSettingsService, useValue: {} },
      ],
    }).compileComponents();
    TestBed.inject(ScicatAuthService).setToken('initial');
  });

  async function createDialog(): Promise<void> {
    fixture = TestBed.createComponent(ScicatExportComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('logbookId', 'test-logbook-id');
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }
  beforeEach(createDialog);

  afterEach(() => {
    localStorage.removeItem('scicat_token');
    logbookItemDataSpy.exportScicatRoCrate.mockClear();
    rocrateServiceSpy.importRoCrate.mockClear();
    scicatServiceSpy.getMyself.mockClear();
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockClear();
    snackBarSpy.showSnackbarMessage.mockClear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should load access groups and preselect the matching logbook owner group', async () => {
    expect(component.accessGroups).toEqual(['psi-demo', 'p22281']);
    expect(component.ownerGroup).toBe('psi-demo');
  });

  it('should not preselect an owner group the user is not a member of', async () => {
    scicatServiceSpy.getMyself.mockReturnValue(of({ profile: { accessGroups: ['other-group'] } }));
    fixture.destroy();
    await createDialog();
    expect(component.accessGroups).toEqual(['other-group']);
    expect(component.ownerGroup).toBeNull();
  });

  it('should show the created dataset on a successful export', async () => {
    component.ownerGroup = 'psi-demo';
    await component.submit();
    expect(logbookItemDataSpy.exportScicatRoCrate).toHaveBeenCalledWith('test-logbook-id', []);
    expect(rocrateServiceSpy.importRoCrate).toHaveBeenCalledWith(expect.any(Blob), 'psi-demo');
    expect(component.showResult()).toBe(true);
    expect(component.createdPid).toBe('20.500.11935/pid');
    expect(component.datasetUrl).toBe('https://discovery.example/datasets/pid');
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith(expect.any(String), 'resolved');
  });

  it('should load the linked datasets when the dialog opens and export them', async () => {
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(
      of([
        { pid: 'pid/ds1', datasetName: 'ds1', creationTime: '2026-01-01' },
        { pid: 'pid/ds2', datasetName: 'ds2', creationTime: '2026-01-02' },
      ]),
    );
    fixture.destroy();
    await createDialog();
    expect(scicatServiceSpy.getUserLinkedDatasetsSummary).toHaveBeenCalledWith(
      'test-logbook-id',
      component.maxLinkedDatasets,
    );
    expect(component.linkedDatasetPids()).toEqual(['pid/ds1', 'pid/ds2']);
    expect(component.linkedDatasetsLimitReached).toBe(false);

    component.ownerGroup = 'psi-demo';
    await component.submit();
    expect(logbookItemDataSpy.exportScicatRoCrate).toHaveBeenCalledWith('test-logbook-id', [
      'pid/ds1',
      'pid/ds2',
    ]);
    expect(component.createdPid).toBe('20.500.11935/pid');
  });

  it('should note the limit when maxLinkedDatasets were loaded', async () => {
    const datasets = Array.from({ length: component.maxLinkedDatasets }, (_, i) => ({
      pid: `pid/ds${i}`,
      datasetName: `ds${i}`,
      creationTime: '2026-01-01',
    }));
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(of(datasets));
    fixture.destroy();
    await createDialog();
    expect(component.linkedDatasetsLimitReached).toBe(true);
  });

  it('should block the export when the linked datasets cannot be loaded', async () => {
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: 'SciCat down' })),
    );
    fixture.destroy();
    await createDialog();
    component.ownerGroup = 'psi-demo';
    expect(fixture.nativeElement.textContent).toContain('Could not load the SciCat datasets');
    expect(component.canSubmit).toBe(false);

    await component.submit();
    expect(logbookItemDataSpy.exportScicatRoCrate).not.toHaveBeenCalled();
    expect(component.showResult()).toBe(false);
  });

  it('should surface the backend error body when the export fails', async () => {
    const error = new HttpErrorResponse({
      status: 422,
      error: {
        isValid: false,
        errors: [{ errorType: 'PropertyError', message: 'Cardinality error' }],
      },
    });
    logbookItemDataSpy.exportScicatRoCrate.mockRejectedValue(error);
    component.ownerGroup = 'psi-demo';
    await component.submit();
    expect(component.showResult()).toBe(true);
    expect(component.createdPid).toBeNull();
    expect(component.errorMessage).toContain('422');
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('Cardinality error');
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith(expect.any(String), 'warning');
  });

  it('does not submit an archive under a replacement credential when local storage changes', async () => {
    const zip = deferred<Blob>();
    logbookItemDataSpy.exportScicatRoCrate.mockReturnValueOnce(zip.promise);
    const pending = component.submit();
    expect(logbookItemDataSpy.exportScicatRoCrate).toHaveBeenCalledOnce();
    localStorage.setItem('scicat_token', 'replacement');
    zip.resolve(new Blob(['archive']));
    await pending;
    expect(rocrateServiceSpy.importRoCrate).not.toHaveBeenCalled();
    expect(component.showResult()).toBe(false);
    expect(component.canSubmit).toBe(false);
  });

  it('clears a completed export and reloads groups and links after a local account switch', async () => {
    await component.submit();
    expect(component.showResult()).toBe(true);
    scicatServiceSpy.getMyself.mockReturnValue(of({ profile: { accessGroups: ['other'] } }));
    scicatServiceSpy.getUserLinkedDatasetsSummary.mockReturnValue(of([{ pid: 'new-link' }]));
    TestBed.inject(ScicatAuthService).setToken('replacement');
    await fixture.whenStable();
    expect(component.showResult()).toBe(false);
    expect(component.accessGroups).toEqual(['other']);
    expect(component.ownerGroup).toBeNull();
    expect(component.linkedDatasetPids()).toEqual(['new-link']);
    expect(component.canSubmit).toBe(false);
    component.ownerGroup = 'other';
    await component.submit();
    expect(logbookItemDataSpy.exportScicatRoCrate).toHaveBeenLastCalledWith('test-logbook-id', [
      'new-link',
    ]);
    expect(rocrateServiceSpy.importRoCrate).toHaveBeenLastCalledWith(expect.any(Blob), 'other');
  });

  it('should emit the closed event when dismissed', () => {
    vi.spyOn(component.closed, 'emit').mockReturnValue(undefined);
    component.close();
    expect(component.closed.emit).toHaveBeenCalledTimes(1);
  });
});
