import type { MockInstance } from 'vitest';
import { SecurityContext } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';

import { MatDialog } from '@angular/material/dialog';

import { SnippetContentComponent } from './snippet-content.component';
import { AppConfigService } from 'src/app/app-config.service';
import { entryContentFromEditorHtml } from '../../../../entries/entry-content';
import { ImageViewerData } from '../../image-viewer/image-viewer.component';
import { clockTime, dayLabel } from 'src/app/core/format/time';

let config: { lbBaseURL?: string } = {};
const getConfig = () => config;

describe('SnippetContentComponent', () => {
  let component: SnippetContentComponent;
  let fixture: ComponentFixture<SnippetContentComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SnippetContentComponent],
      providers: [{ provide: AppConfigService, useValue: { getConfig } }],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(SnippetContentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('renders a canonicalized relative attachment link as a usable download after sanitization', () => {
    const content = entryContentFromEditorHtml(
      '<p><a href="download/attachment-id">notes.txt</a></p>',
      [{ fileId: 'attachment-id', fileHash: 'attachment-hash' }],
      document.baseURI,
    );
    component.snippet = content;

    component.prepareContent();

    const rendered = TestBed.inject(DomSanitizer).sanitize(SecurityContext.HTML, component.html);
    const link = new DOMParser().parseFromString(rendered, 'text/html').querySelector('a');
    expect(link.href).toBe(new URL('download/attachment-id', document.baseURI).href);
    expect(link.textContent).toBe('notes.txt');
  });

  it('should load image with fileId', () => {
    vi.spyOn<any, any>(component, '_srcUrlFromImageId');
    let snippetMock = {
      id: '6061c0283587f37b851694c8',
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      defaultOrder: 1617018920128000,
      createdAt: '2021-03-29T11:55:20.128Z',
      createdBy: 'wakonig_k@psi.ch',
      updatedAt: '2021-03-29T12:43:20.630Z',
      updatedBy: 'wakonig_k@psi.ch',
      parentId: '602d4338daa91a637da213c4',
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent:
        '<figure class="image image_resized"><img src="" title="60f9799b-e8bb-41c8-a1a7-5f88d35ea851"></figure>',
      files: [
        {
          fileExtension: 'image/png',
          fileHash: '60f9799b-e8bb-41c8-a1a7-5f88d35ea851',
          fileId: '6061c0283587f37b851694c7',
        },
      ],
      id_session: '438',
    };
    component.snippet = snippetMock;
    component.prepareContent();

    expect(component.span.children.length).toBe(1);

    const figure = component.span.firstChild;
    const link = figure.firstChild;
    const img = link.firstChild;

    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(img).toBeInstanceOf(HTMLImageElement);

    expect(link.href).toEqual(`http://localhost:3000/images/${snippetMock.files[0].fileId}`);
    expect(img.src).toEqual(`http://localhost:3000/images/${snippetMock.files[0].fileId}`);
    expect(component['_srcUrlFromImageId']).toHaveBeenCalledWith(snippetMock.files[0].fileId);
    expect(component['_srcUrlFromImageId']).toHaveBeenCalledTimes(1);
  });

  it('should load image with accessHash', () => {
    vi.spyOn<any, any>(component, '_srcUrlFromImageId');
    let snippetMock = {
      id: '6061c0283587f37b851694c8',
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      defaultOrder: 1617018920128000,
      createdAt: '2021-03-29T11:55:20.128Z',
      createdBy: 'wakonig_k@psi.ch',
      updatedAt: '2021-03-29T12:43:20.630Z',
      updatedBy: 'wakonig_k@psi.ch',
      parentId: '602d4338daa91a637da213c4',
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent:
        '<figure class="image image_resized"><img src="" title="60f9799b-e8bb-41c8-a1a7-5f88d35ea851"></figure>',
      files: [
        {
          fileExtension: 'image/png',
          fileHash: '60f9799b-e8bb-41c8-a1a7-5f88d35ea851',
          fileId: '6061c0283587f37b851694c7',
          accessHash:
            '083f692e8a34f069ea50602167d75f1dd1a43e9f4bf7c03d9ba35cf1390bd22c80f6656eba46abbe5beb5832560050e2a996945e1a07934d0e90e98f6730e006',
        },
      ],
      id_session: '438',
    };
    component.snippet = snippetMock;
    component.prepareContent();

    expect(component.span.children.length).toBe(1);

    const figure = component.span.firstChild;
    const link = figure.firstChild;
    const img = link.firstChild;

    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(img).toBeInstanceOf(HTMLImageElement);

    expect(link.href).toEqual(`http://localhost:3000/images/${snippetMock.files[0].accessHash}`);
    expect(img.src).toEqual(`http://localhost:3000/images/${snippetMock.files[0].accessHash}`);
    expect(component['_srcUrlFromImageId']).toHaveBeenCalledWith(snippetMock.files[0].accessHash);
    expect(component['_srcUrlFromImageId']).toHaveBeenCalledTimes(1);
  });

  it('keeps the stored figure style and ignores the old files[].style', () => {
    component.snippet = {
      textcontent:
        '<figure class="image image_resized" style="width:42%;"><img src="" title="h1"></figure>',
      files: [
        {
          style: { width: '87.74%', height: '100px' },
          fileExtension: 'image/png',
          fileHash: 'h1',
          fileId: 'f1',
        },
      ],
    };
    component.prepareContent();

    const figure = component.span.querySelector('figure');
    const img = component.span.querySelector('img');
    expect(figure.style.width).toBe('42%');
    expect(img.hasAttribute('width')).toBe(false);
    expect(img.hasAttribute('height')).toBe(false);
  });

  it('leaves a picture where the author put it: above its caption and inside its line of text', () => {
    component.snippet = {
      textcontent:
        '<figure class="image"><img src="" title="h1"><figcaption>Scan 1018</figcaption></figure>' +
        '<p>before <img src="" title="h2"> after</p>',
      files: [
        { fileExtension: 'image/png', fileHash: 'h1', fileId: 'f1' },
        { fileExtension: 'image/png', fileHash: 'h2', fileId: 'f2' },
      ],
    };
    component.prepareContent();

    const figure = component.span.querySelector('figure');
    expect(Array.from(figure.children).map((child: Element) => child.tagName)).toEqual([
      'A',
      'FIGCAPTION',
    ]);
    expect(figure.querySelector('a > img')).not.toBeNull();
    const line = component.span.querySelector('p');
    expect(line.innerHTML).toBe(
      'before <a href="http://localhost:3000/images/f2">' +
        '<img src="http://localhost:3000/images/f2" title="h2"></a> after',
    );
  });

  it('should load file with accessHash', () => {
    let snippetMock = {
      id: '6061c0283587f37b851694c8',
      ownerGroup: 'p16298',
      accessGroups: ['slscsaxs'],
      snippetType: 'paragraph',
      isPrivate: false,
      defaultOrder: 1617018920128000,
      createdAt: '2021-03-29T11:55:20.128Z',
      createdBy: 'wakonig_k@psi.ch',
      updatedAt: '2021-03-29T12:43:20.630Z',
      updatedBy: 'wakonig_k@psi.ch',
      parentId: '602d4338daa91a637da213c4',
      tags: [],
      versionable: true,
      deleted: false,
      linkType: 'paragraph',
      textcontent:
        "<a class='fileLink' target='_blank' href='file:60f9799b-e8bb-41c8-a1a7-5f88d35ea851'>bec.png</a>",
      files: [
        {
          fileExtension: 'file/png',
          fileHash: '60f9799b-e8bb-41c8-a1a7-5f88d35ea851',
          fileId: '6061c0283587f37b851694c7',
          accessHash:
            '083f692e8a34f069ea50602167d75f1dd1a43e9f4bf7c03d9ba35cf1390bd22c80f6656eba46abbe5beb5832560050e2a996945e1a07934d0e90e98f6730e006',
        },
      ],
      id_session: '438',
    };
    component.snippet = snippetMock;
    component.prepareContent();

    expect(component.span.children.length).toBe(1);

    const link = component.span.firstChild;

    expect(link).toBeInstanceOf(HTMLAnchorElement);
    expect(link.href).toEqual(`${document.baseURI}download/${snippetMock.files[0].fileId}`);
  });

  it('should show the content of an edited entry as it is', () => {
    component.snippet = {
      createdAt: '2021-03-29T11:55:20.128Z',
      updatedAt: '2021-03-29T12:43:20.630Z',
      id_session: '438',
    };
    vi.spyOn(component.htmlContent, 'emit').mockReturnValue(undefined);
    component.content = '<p>some text</p>';
    expect(TestBed.inject(DomSanitizer).sanitize(SecurityContext.HTML, component.html)).toEqual(
      '<p>some text</p>',
    );
    expect(component.htmlContent.emit).toHaveBeenCalledWith('<p>some text</p>');
  });

  describe('pictures', () => {
    const base = `${location.origin}${location.pathname}?`;
    const written = '2021-03-29T11:55:20.128Z';
    const attached = (hash: string, alt = '') =>
      `<figure class="image"><img src="" title="${hash}" alt="${alt}"></figure>`;
    let open: MockInstance;

    beforeEach(() => {
      config = { lbBaseURL: base };
      open = vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue(undefined);
    });

    afterEach(() => {
      config = {};
    });

    function show(textcontent: string, hashes: string[] = []): HTMLElement {
      fixture.componentRef.setInput('snippet', {
        textcontent,
        files: hashes.map((hash) => ({
          fileHash: hash,
          fileId: `id-${hash}`,
          fileExtension: 'image/png',
        })),
        createdAt: written,
        createdBy: 'wakonig_k@psi.ch',
      });
      fixture.detectChanges();
      return fixture.nativeElement.querySelector('.snippet-content');
    }

    it.each(['load', 'error'])('reserves table image space only until %s', (event) => {
      const image = '<img src="image.png" width="918" height="747" style="width: 80%;">';
      const content = show(`<table><tr><td>${image}</td></tr></table>${image}`);
      const [inside, outside] = Array.from(content.querySelectorAll('img'));
      expect(decodeURIComponent(inside.style.content)).toContain('width="918" height="747"');
      expect(inside.getAttribute('src')).toBe('image.png');
      expect(component.content).not.toContain('data:image/svg');
      expect(outside.style.content).toBe('');
      inside.dispatchEvent(new Event(event));
      expect(inside.style.content).toBe('');
      expect(inside.style.width).toBe('80%');
    });

    it('skips table images without valid intrinsic dimensions', () => {
      const content = show(
        '<table><tr><td><img src="a.png" width="50%" height="100"><img src="b.png" width="100"></td></tr></table>',
      );
      for (const image of Array.from(content.querySelectorAll('img'))) {
        expect(image.style.content).toBe('');
      }
    });

    function click(target: Element, init: MouseEventInit = {}): boolean {
      let kept = false;
      const guard = (event: Event) => {
        kept = event.defaultPrevented;
        event.preventDefault();
      };
      fixture.nativeElement.addEventListener('click', guard);
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
      fixture.nativeElement.removeEventListener('click', guard);
      return kept;
    }

    function press(target: Element, key: string): boolean {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    }

    const shown = (): ImageViewerData => open.mock.lastCall[1].data;

    it('shows the pictures of an entry large, starting at the one clicked', () => {
      const content = show(
        attached('a', 'Alignment scan') + '<p>and the mesh</p>' + attached('b', 'Mesh scan'),
        ['a', 'b'],
      );

      const kept = click(content.querySelectorAll('img')[1]);

      expect(kept, 'the file must not open in another tab').toBe(true);
      expect(open).toHaveBeenCalledTimes(1);
      expect(shown()).toEqual({
        index: 1,
        byline: `wakonig_k · ${dayLabel(written)} ${clockTime(written)}`,
        pictures: [
          { src: `${base}images/id-a`, alt: 'Alignment scan', caption: 'Alignment scan' },
          { src: `${base}images/id-b`, alt: 'Mesh scan', caption: 'Mesh scan' },
        ],
      });
    });

    it('hands over what the author wrote under a picture, else its description', () => {
      const captioned = (hash: string, alt: string, caption: string) =>
        `<figure class="image"><img src="" title="${hash}" alt="${alt}">` +
        `<figcaption>${caption}</figcaption></figure>`;
      const content = show(
        captioned('a', 'A line scan', 'Scan 1018,\n  samx') +
          captioned('b', '', 'Mesh of the holder') +
          attached('c', 'Fe K-edge') +
          attached('d'),
        ['a', 'b', 'c', 'd'],
      );

      click(content.querySelector('img'));

      expect(shown().pictures).toEqual([
        { src: `${base}images/id-a`, alt: 'A line scan', caption: 'Scan 1018, samx' },
        { src: `${base}images/id-b`, alt: 'Mesh of the holder', caption: 'Mesh of the holder' },
        { src: `${base}images/id-c`, alt: 'Fe K-edge', caption: 'Fe K-edge' },
        { src: `${base}images/id-d`, alt: 'Picture 4 of 4' },
      ]);
      expect(content.querySelector('a').getAttribute('aria-label')).toBe(
        'View picture: Scan 1018, samx',
      );
    });

    it('shows a picture large for a click on the frame of its link', () => {
      const content = show(attached('a', 'Alignment scan'), ['a']);

      expect(click(content.querySelector('a'))).toBe(true);

      expect(shown().index).toBe(0);
      expect(shown().pictures).toEqual([
        { src: `${base}images/id-a`, alt: 'Alignment scan', caption: 'Alignment scan' },
      ]);
    });

    it('names pictures without a description by their place', () => {
      const several = show(attached('a') + attached('b'), ['a', 'b']);
      click(several.querySelector('img'));
      expect(shown().pictures.map((picture) => picture.alt)).toEqual([
        'Picture 1 of 2',
        'Picture 2 of 2',
      ]);

      const single = show(attached('a'), ['a']);
      click(single.querySelector('img'));
      expect(shown().pictures.map((picture) => picture.alt)).toEqual(['Picture']);
    });

    it('leaves a picture that links to another page a link', () => {
      const content = show(
        `<p><a href="https://example.org/paper"><img src="${base}figure" alt="Figure 2"></a></p>` +
          `<p><img src="${base}pasted" alt="Beam profile"></p>`,
      );
      const [elsewhere, pasted] = Array.from(content.querySelectorAll('img'));

      expect(click(elsewhere)).toBe(false);
      expect(open).not.toHaveBeenCalled();
      expect(content.querySelectorAll('.sl-zoom').length).toBe(1);
      expect(elsewhere.hasAttribute('role')).toBe(false);

      click(pasted);
      expect(shown().pictures).toEqual([
        { src: `${base}pasted`, alt: 'Beam profile', caption: 'Beam profile' },
      ]);
    });

    it('leaves a click with a modifier key or another mouse button to the browser', () => {
      const picture = show(attached('a'), ['a']).querySelector('img');

      for (const init of [
        { ctrlKey: true },
        { metaKey: true },
        { shiftKey: true },
        { altKey: true },
        { button: 1 },
      ]) {
        expect(click(picture, init), JSON.stringify(init)).toBe(false);
      }
      expect(open).not.toHaveBeenCalled();
    });

    it('leaves other links and plain text alone', () => {
      const content = show('<p>See <a href="https://example.org/manual">the manual</a>.</p>');

      expect(click(content.querySelector('a'))).toBe(false);
      expect(click(content.querySelector('p'))).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it('says what a click on a picture does', () => {
      const content = show(attached('a', 'Alignment scan') + attached('b'), ['a', 'b']);
      const [described, plain] = Array.from(content.querySelectorAll('a'));

      expect(described.classList).toContain('sl-zoom');
      expect(described.getAttribute('aria-label')).toBe('View picture: Alignment scan');
      expect(plain.getAttribute('aria-label')).toBe('View picture');
      expect(described.querySelector('img').hasAttribute('tabindex')).toBe(false);
    });

    it('lets the keyboard reach and open a picture that is no link', () => {
      const content = show(`<p><img src="${base}pasted" alt="Beam profile"></p>`);
      const picture = content.querySelector('img');

      expect(picture.classList).toContain('sl-zoom');
      expect(picture.getAttribute('role')).toBe('button');
      expect(picture.tabIndex).toBe(0);
      expect(picture.getAttribute('aria-label')).toBe('View picture: Beam profile');

      expect(press(picture, 'a')).toBe(false);
      expect(open).not.toHaveBeenCalled();

      expect(press(picture, 'Enter')).toBe(true);
      expect(press(picture, ' '), 'Space must not scroll the logbook').toBe(true);
      expect(open).toHaveBeenCalledTimes(2);
      expect(shown().pictures).toEqual([
        { src: `${base}pasted`, alt: 'Beam profile', caption: 'Beam profile' },
      ]);

      expect(click(picture)).toBe(true);
      expect(open).toHaveBeenCalledTimes(3);

      const held = new KeyboardEvent('keydown', {
        key: 'Enter',
        repeat: true,
        bubbles: true,
        cancelable: true,
      });
      picture.dispatchEvent(held);
      expect(held.defaultPrevented).toBe(true);
      expect(open).toHaveBeenCalledTimes(3);
    });

    it('leaves Enter on a picture link to the click the browser makes of it', () => {
      const content = show(attached('a'), ['a']);

      expect(press(content.querySelector('a'), 'Enter')).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it('marks the pictures again when the entry changes', () => {
      show('<p>No picture yet</p>');

      const content = show(attached('a', 'Alignment scan'), ['a']);

      expect(content.querySelector('a').classList).toContain('sl-zoom');
    });

    it('keeps its hands off pictures where the entry is only picked', () => {
      component.viewPictures = false;
      const content = show(
        attached('a', 'Alignment scan') + `<p><img src="${base}pasted" alt="Beam profile"></p>`,
        ['a'],
      );
      const [linked, pasted] = Array.from(content.querySelectorAll('img'));

      expect(click(linked)).toBe(false);
      expect(press(pasted, 'Enter')).toBe(false);
      expect(open).not.toHaveBeenCalled();
      expect(content.querySelector('.sl-zoom')).toBeNull();
      expect(pasted.hasAttribute('tabindex')).toBe(false);
      expect(pasted.hasAttribute('role')).toBe(false);
    });
  });
});
