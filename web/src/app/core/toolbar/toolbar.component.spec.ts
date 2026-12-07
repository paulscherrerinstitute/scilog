import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { MatMenuModule } from '@angular/material/menu';

import { ToolbarComponent } from './toolbar.component';
import { AppConfigService } from 'src/app/app-config.service';
import { By } from '@angular/platform-browser';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';

const getConfig = () => ({});

describe('ToolbarComponent', () => {
  let component: ToolbarComponent;
  let fixture: ComponentFixture<ToolbarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, MatDialogModule, MatMenuModule, ToolbarComponent],
      providers: [
        { provide: AppConfigService, useValue: { getConfig } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(ToolbarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('logs out to the local login page when OAuth is not configured', () => {
    const logout = spyOn(component['authService'], 'logout');
    const token = spyOnProperty(component['cookie'], 'idToken', 'set');
    const clear = spyOn(component['cookie'], 'clearIdToken');
    const location = { href: '' };
    Object.defineProperty(component, 'location', { value: location });
    component.appConfig = {};
    component.logout();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(token).not.toHaveBeenCalled();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('/login');
  });

  it('preserves the configured OAuth logout redirect', () => {
    spyOn(localStorage, 'getItem')
      .and.callThrough()
      .withArgs('id_token')
      .and.returnValue('oauth-token');
    const clear = spyOn(component['cookie'], 'clearIdToken');
    const token = spyOnProperty(component['cookie'], 'idToken', 'set').and.callFake(() => {
      expect(clear).toHaveBeenCalledTimes(1);
    });
    const logout = spyOn(component['authService'], 'logout').and.callFake(() => {
      expect(token).toHaveBeenCalledOnceWith('oauth-token');
    });
    const location = { href: '' };
    Object.defineProperty(component, 'location', { value: location });
    component.appConfig = {
      lbBaseURL: 'https://api.example/v1',
      oAuth2Endpoint: { displayText: 'Login', authURL: 'auth/oidc' },
    };
    component.logout();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(token).toHaveBeenCalledOnceWith('oauth-token');
    expect(logout).toHaveBeenCalledTimes(1);
    expect(location.href).toBe('https://api.example/v1/auth/oidc/logout');
  });

  it('should setSearch', () => {
    component.showSearch = true;
    fixture.detectChanges();
    fixture.debugElement
      .query(By.css('app-search-window'))
      .triggerEventHandler('overviewSearch', 'searched');
    expect(component.searched).toEqual('searched');
  });
});
