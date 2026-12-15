import { of, throwError } from 'rxjs';
import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { LogbookDataService } from '@shared/remote-data.service';
import { SnackbarService } from '@shared/snackbar.service';
import { ImportElnComponent } from './import-eln.component';

function elnFile(name = 'archive.eln', size = 1024): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

function selectFile(component: ImportElnComponent, file: File): void {
  component.onFileSelected({ target: { files: [file] } } as unknown as Event);
}

describe('ImportElnComponent', () => {
  const mockDialogRef = { close: vi.fn().mockName('close') };
  let logbookDataSpy: MockedObject<Pick<LogbookDataService, 'getLocations$' | 'importELN'>>;
  let snackBarSpy: MockedObject<Pick<SnackbarService, 'showSnackbarMessage'>>;
  let routerSpy: MockedObject<Pick<Router, 'navigateByUrl'>>;

  let component: ImportElnComponent;
  let fixture: ComponentFixture<ImportElnComponent>;

  beforeEach(async () => {
    logbookDataSpy = {
      getLocations$: vi.fn().mockName('LogbookDataService.getLocations$'),
      importELN: vi.fn().mockName('LogbookDataService.importELN'),
    };
    logbookDataSpy.getLocations$.mockReturnValue(
      of([{ subsnippets: [{ id: 'loc1', location: 'Beamline 1' }] }]),
    );
    snackBarSpy = {
      showSnackbarMessage: vi.fn().mockName('SnackbarService.showSnackbarMessage'),
    };
    routerSpy = {
      navigateByUrl: vi.fn().mockName('Router.navigateByUrl'),
    };

    await TestBed.configureTestingModule({
      imports: [MatDialogModule, NoopAnimationsModule, ImportElnComponent],
      providers: [
        { provide: MatDialogRef, useValue: mockDialogRef },
        { provide: LogbookDataService, useValue: logbookDataSpy },
        { provide: SnackbarService, useValue: snackBarSpy },
        { provide: Router, useValue: routerSpy },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ImportElnComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    mockDialogRef.close.mockClear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('loads the selectable locations on init', async () => {
    await fixture.whenStable();
    expect(component.availLocations()).toEqual([{ id: 'loc1', location: 'Beamline 1' }] as any);
  });

  it('keeps import unavailable if locations fail to load', async () => {
    logbookDataSpy.getLocations$.mockReturnValueOnce(throwError(() => new Error('offline')));
    const dialog = TestBed.createComponent(ImportElnComponent);
    dialog.detectChanges();
    await dialog.whenStable();
    dialog.detectChanges();
    expect(dialog.componentInstance.canImport).toBe(false);
  });

  it('accepts a valid .eln file', () => {
    selectFile(component, elnFile('good.eln'));
    expect(component.file?.name).toBe('good.eln');
    expect(snackBarSpy.showSnackbarMessage).not.toHaveBeenCalled();
  });

  it('accepts an openBIS .zip export', () => {
    selectFile(component, elnFile('openbis.zip'));
    expect(component.file?.name).toBe('openbis.zip');
    expect(snackBarSpy.showSnackbarMessage).not.toHaveBeenCalled();
  });

  it('rejects a file that is neither .eln nor .zip with a warning', () => {
    selectFile(component, elnFile('notes.txt'));
    expect(component.file).toBeNull();
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith(expect.any(String), 'warning');
  });

  it('rejects a file larger than the limit', () => {
    selectFile(component, elnFile('huge.eln', 101 * 1024 * 1024));
    expect(component.file).toBeNull();
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith(expect.any(String), 'warning');
  });

  it('canImport requires a file and a location', () => {
    expect(component.canImport).toBe(false);
    selectFile(component, elnFile());
    expect(component.canImport).toBe(false);
    component.locationId = 'loc1';
    expect(component.canImport).toBe(true);
  });

  it('guards against repeated import while a request is pending', async () => {
    let fail!: (reason: Error) => void;
    logbookDataSpy.importELN.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    selectFile(component, elnFile());
    component.locationId = 'loc1';
    const cancel = fixture.nativeElement.querySelector('button[mat-dialog-close]');
    const pending = component.importEln();
    fixture.detectChanges();
    expect(component.canImport).toBe(false);
    expect(cancel.disabled).toBe(true);
    await component.importEln();
    expect(logbookDataSpy.importELN).toHaveBeenCalledTimes(1);
    fail(new Error('offline'));
    await pending;
    fixture.detectChanges();
    expect(component.canImport).toBe(true);
    expect(cancel.disabled).toBe(false);
  });

  it('imports, closes, and navigates to the new logbook on success', async () => {
    logbookDataSpy.importELN.mockResolvedValue({ id: 'lb1' } as any);
    const file = elnFile();
    selectFile(component, file);
    component.locationId = 'loc1';

    await component.importEln();

    expect(logbookDataSpy.importELN).toHaveBeenCalledWith(file, 'loc1');
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith('Import successful', 'resolved');
    expect(mockDialogRef.close).toHaveBeenCalledTimes(1);
    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/logbooks/lb1/dashboard');
  });

  it('renders 422 validation details and keeps the dialog open', async () => {
    logbookDataSpy.importELN.mockRejectedValue({
      error: {
        error: { details: [{ code: 'INVALID_PUBLISHER', message: 'Not a SciLog export' }] },
      },
    });
    selectFile(component, elnFile());
    component.locationId = 'loc1';

    await component.importEln();

    expect(component.errors).toEqual([
      { code: 'INVALID_PUBLISHER', message: 'Not a SciLog export' },
    ]);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
    expect(routerSpy.navigateByUrl).not.toHaveBeenCalled();
    expect(component.inProgress()).toBe(false);
  });

  it('shows a generic warning for a non-structured error', async () => {
    logbookDataSpy.importELN.mockRejectedValue(new Error('network'));
    selectFile(component, elnFile());
    component.locationId = 'loc1';

    await component.importEln();

    expect(component.errors).toEqual([]);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
    expect(snackBarSpy.showSnackbarMessage).toHaveBeenCalledWith(expect.any(String), 'warning');
    expect(component.inProgress()).toBe(false);
  });
});
