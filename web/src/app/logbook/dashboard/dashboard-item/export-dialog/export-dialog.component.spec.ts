import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ExportDialogComponent } from './export-dialog.component';
import {
  MatDialogModule,
  MatDialogRef,
  MatDialogState,
  MAT_DIALOG_DATA,
} from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { LogbookItemDataService } from '@shared/remote-data.service';
import { HttpErrorResponse } from '@angular/common/http';
import { of } from 'rxjs';
import { AppConfigService } from 'src/app/app-config.service';

const mockDialogRef = {
  getState: vi.fn(() => MatDialogState.OPEN),
  close: vi.fn().mockName('close'),
};

class NativeElementMock {
  href: string = '';
  download: string = '';
  click() {}
}

const enabledScicatSettings = {
  scicatWidgetEnabled: true,
  lbBaseURL: 'https://scicat.example',
  frontendBaseURL: 'https://discovery.example',
  rocrateBaseURL: 'https://scicat-rocrate.example',
};

describe('ExportDialogComponent', () => {
  let component: ExportDialogComponent;
  let fixture: ComponentFixture<ExportDialogComponent>;
  let logbookItemDataSpy: any;
  logbookItemDataSpy = {
    exportLogbook: vi.fn().mockName('LogbookItemDataService.exportLogbook'),
    exportELN: vi.fn().mockName('LogbookItemDataService.exportELN'),
  };
  const resolveExport = () =>
    of(new Blob(['data:image/png;base64,iVBORw0KGgoAAAANSUhE'], { type: 'image/png' })).toPromise();
  logbookItemDataSpy.exportLogbook.mockImplementation(resolveExport);
  logbookItemDataSpy.exportELN.mockImplementation(resolveExport);
  const appConfigServiceSpy = {
    getConfig: vi.fn().mockName('AppConfigService.getConfig'),
    getScicatSettings: vi.fn().mockName('AppConfigService.getScicatSettings'),
  };
  appConfigServiceSpy.getConfig.mockReturnValue({});

  beforeEach(async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-download');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue(undefined);
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, NoopAnimationsModule, ExportDialogComponent],
      providers: [
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { filter: { targetId: 'test-logbook-id' } } },
        { provide: LogbookItemDataService, useValue: logbookItemDataSpy },
        { provide: AppConfigService, useValue: appConfigServiceSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    appConfigServiceSpy.getScicatSettings.mockReturnValue(enabledScicatSettings);
    fixture = TestBed.createComponent(ExportDialogComponent);
    component = fixture.componentInstance;
    fixture.autoDetectChanges();
  });

  afterEach(() => {
    logbookItemDataSpy.exportLogbook.mockImplementation(resolveExport);
    logbookItemDataSpy.exportLogbook.mockClear();
    logbookItemDataSpy.exportELN.mockImplementation(resolveExport);
    logbookItemDataSpy.exportELN.mockClear();
    mockDialogRef.close.mockClear();
  });

  it('should create', () => {
    vi.spyOn(component, 'exportData').mockReturnValue(undefined);
    expect(component).toBeTruthy();
    expect(component.exportData).toHaveBeenCalledTimes(0);
  });

  it('should close the dialog', () => {
    component.close();
    expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
  });

  it('should export to PDF and close the dialog', async () => {
    component['downloadLink'].nativeElement = new NativeElementMock();
    vi.spyOn(component['downloadLink'].nativeElement, 'click').mockReturnValue(undefined);
    const datePrefix = '2023-02-1';
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(`${datePrefix}5`));
    await component.exportData('pdf');
    expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
    expect(component['downloadLink'].nativeElement.click).toHaveBeenCalledTimes(1);
    expect(component['downloadLink'].nativeElement.download.slice(0, 18)).toEqual(
      `export - ${datePrefix}`,
    );
  });

  it('should export to ELN and close the dialog', async () => {
    component['downloadLink'].nativeElement = new NativeElementMock();
    vi.spyOn(component['downloadLink'].nativeElement, 'click').mockReturnValue(undefined);
    component.config = { filter: { targetId: 'logbook-123' } };
    await component.exportData('eln');
    expect(logbookItemDataSpy.exportELN).toHaveBeenCalledTimes(1);
    expect(logbookItemDataSpy.exportELN).toHaveBeenCalledWith('logbook-123');
    expect(logbookItemDataSpy.exportLogbook).not.toHaveBeenCalled();
    expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
    expect(component['downloadLink'].nativeElement.click).toHaveBeenCalledTimes(1);
    expect(component['downloadLink'].nativeElement.download.endsWith('.eln')).toBe(true);
  });

  it('should show the parsed server message when the export fails with a LoopBack error', async () => {
    const message = 'Entity not found: Filesnippet with id "69245ac1a46515a17eb31fe6"';
    const errorBody = new Blob(
      [
        JSON.stringify({
          error: { statusCode: 404, name: 'Error', message, code: 'ENTITY_NOT_FOUND' },
        }),
      ],
      { type: 'application/json' },
    );
    logbookItemDataSpy.exportELN.mockRejectedValue(
      new HttpErrorResponse({ error: errorBody, status: 404, statusText: 'ignored' }),
    );
    component.config = { filter: { targetId: 'logbook-123' } };
    await component.exportData('eln');
    expect(component.errMessage()).toBe(`Export failed (404): ${message}`);
    expect(component.inProgress()).toBe(false);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('should omit the status code in the generic message for a network error (status 0)', async () => {
    const error = new HttpErrorResponse({
      error: new ProgressEvent('error'),
      status: 0,
      statusText: 'ignored',
    });
    logbookItemDataSpy.exportELN.mockRejectedValue(error);
    component.config = { filter: { targetId: 'logbook-123' } };
    await component.exportData('eln');
    expect(component.errMessage()).toBe('Export failed: contact support if the problem persists.');
    expect(component.inProgress()).toBe(false);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('should include the status code in the generic message when the body is not parseable', async () => {
    logbookItemDataSpy.exportELN.mockRejectedValue(
      new HttpErrorResponse({
        error: new Blob([], { type: 'text/html' }),
        status: 504,
        statusText: 'ignored',
      }),
    );
    component.config = { filter: { targetId: 'logbook-123' } };
    await component.exportData('eln');
    expect(component.errMessage()).toBe(
      'Export failed (504): contact support if the problem persists.',
    );
    expect(component.inProgress()).toBe(false);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('should enable SciCat export when scicat is fully configured', () => {
    expect(component.scicatEnabled).toBe(true);
  });

  it('should not enable SciCat export when scicat is not configured', () => {
    appConfigServiceSpy.getScicatSettings.mockReturnValue(undefined);
    expect(component.scicatEnabled).toBe(false);
  });

  it('should not enable SciCat export when the rocrate URL is missing', () => {
    appConfigServiceSpy.getScicatSettings.mockReturnValue({
      ...enabledScicatSettings,
      rocrateBaseURL: '',
    });
    expect(component.scicatEnabled).toBe(false);
  });

  it('should not enable SciCat export when the scicat lbBaseURL is missing', () => {
    appConfigServiceSpy.getScicatSettings.mockReturnValue({
      ...enabledScicatSettings,
      lbBaseURL: '',
    });
    expect(component.scicatEnabled).toBe(false);
  });

  it('should not enable SciCat export when the frontendBaseURL is missing', () => {
    appConfigServiceSpy.getScicatSettings.mockReturnValue({
      ...enabledScicatSettings,
      frontendBaseURL: '',
    });
    expect(component.scicatEnabled).toBe(false);
  });

  it('should render the error message in the template when an export fails', async () => {
    logbookItemDataSpy.exportELN.mockRejectedValueOnce('something went wrong');
    await component.exportData('eln');
    await fixture.whenStable();
    const errorMessage: HTMLElement = fixture.nativeElement.querySelector('.error-message');
    expect(errorMessage).not.toBeNull();
    expect(errorMessage.textContent!.trim()).toBe('Export failed: something went wrong');
  });

  it('keeps export options visible for a legacy feed without a primary book', async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(ExportDialogComponent);
    component = fixture.componentInstance;
    component.config = { ...component.config, filter: { additionalLogbooks: ['B', 'C'] } };
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Export to PDF');
    expect(text).toContain('Export to ELN');
    expect(text).toContain('Export to SciCat');
    await component.exportData('eln');
    expect(logbookItemDataSpy.exportELN).not.toHaveBeenCalled();
  });

  it('does not download while the dialog is closing', async () => {
    const pending = component.exportData('pdf');
    mockDialogRef.getState.mockReturnValueOnce(MatDialogState.CLOSING);
    await pending;
    expect(mockDialogRef.getState).toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });

  it('disables export buttons and ignores duplicate requests until completion', async () => {
    let finish: (blob: Blob) => void;
    logbookItemDataSpy.exportELN.mockReturnValueOnce(
      new Promise<Blob>((resolve) => (finish = resolve)),
    );
    const pending = component.exportData('eln');
    await component.exportData('pdf');
    await fixture.whenStable();
    expect(logbookItemDataSpy.exportLogbook).not.toHaveBeenCalled();
    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('button'),
    );
    const exportButtons = buttons.filter((b) =>
      ['Export to PDF', 'Export to ELN', 'Export to SciCat'].includes(b.textContent!.trim()),
    );
    expect(exportButtons.length).toBe(3);
    exportButtons.forEach((b) => expect(b.disabled).toBe(true));
    fixture.destroy();
    finish(new Blob());
    await pending;
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(mockDialogRef.close).not.toHaveBeenCalled();
  });
});
