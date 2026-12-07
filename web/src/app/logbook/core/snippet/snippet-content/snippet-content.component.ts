import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  ElementRef,
  AfterViewInit,
  AfterViewChecked,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ChangeStreamNotification } from '../../changestreamnotification.model';
import { AppConfigService } from 'src/app/app-config.service';
import { Filecontainer } from 'src/app/core/model/basesnippets';
import { PrismService } from '../../prism.service';
import { HtmlSanitizerService } from '../html-sanitizer.service';
import { SafeHtml } from '@angular/platform-browser';
import { MatDialog } from '@angular/material/dialog';
import { parseInertHtml } from '../../../../entries/parse-inert-html';
import { openImageViewer } from '../../image-viewer/image-viewer.component';
import { localPart } from 'src/app/core/format/people';
import { clockTime, dayLabel } from 'src/app/core/format/time';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-snippet-content',
  templateUrl: './snippet-content.component.html',
  styleUrls: ['./snippet-content.component.css'],
})
export class SnippetContentComponent implements OnInit, AfterViewInit, AfterViewChecked {
  @Input()
  snippet: ChangeStreamNotification;

  /**
   * A click on a picture shows it large, over the logbook. Off where a click on the entry already
   * means something else, as in a list to pick from.
   */
  @Input()
  viewPictures = true;

  @Output() htmlContent = new EventEmitter<string>();

  @Output() isLoading = new EventEmitter<boolean>();

  _content: string;
  html: SafeHtml;
  span: any;
  files: string[] = [];
  contentWidth = null;
  _prismed = false;

  @ViewChild('contentDiv') contentRef: ElementRef;

  constructor(
    private appConfigService: AppConfigService,
    private prismservice: PrismService,
    private htmlSanitizer: HtmlSanitizerService,
    private dialog: MatDialog,
  ) {}

  ngOnInit(): void {
    if (this.snippet) {
      this.prepareContent();
    }
  }

  ngAfterViewInit(): void {
    //Called after ngAfterContentInit when the component's view has been initialized. Applies to components only.
    //Add 'implements AfterViewInit' to the class.
    this.contentWidth = this.contentRef.nativeElement.parentElement.offsetWidth;
  }

  ngAfterViewChecked(): void {
    //Called after every check of the component's view. Applies to components only.
    //Add 'implements AfterViewChecked' to the class.
    if (!this._prismed) {
      this.prismservice.highlightAll();
      this._prismed = true;
      this.markPictures();
    }
  }

  /** A click on a picture shows it large instead of opening the file in another tab. */
  onContentClick(event: MouseEvent) {
    if (!this.viewPictures || event.defaultPrevented || event.button !== 0) return;
    // With a modifier key the browser opens the link its own way; that stays as it is.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const picture = this.pictureAt(event.target);
    if (!picture) return;
    event.preventDefault();
    this.openViewer(picture);
  }

  /** Enter or Space on a picture that is not a link. A link gets its click from the browser. */
  onContentKey(event: KeyboardEvent) {
    if (!this.viewPictures || (event.key !== 'Enter' && event.key !== ' ')) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !this.opensViewer(target)) return;
    event.preventDefault();
    // A key that is held down opens the viewer once.
    if (!event.repeat) this.openViewer(target);
  }

  private pictures(): HTMLImageElement[] {
    const content: HTMLElement | undefined = this.contentRef?.nativeElement;
    return Array.from(content?.querySelectorAll?.('img') ?? []);
  }

  /** The picture a click or a key press on `target` is meant for, if the viewer shows it. */
  private pictureAt(target: EventTarget | null): HTMLImageElement | null {
    if (!(target instanceof Element)) return null;
    const picture = target.closest('img') ?? target.closest('a')?.querySelector('img');
    if (!picture || !this.contentRef?.nativeElement?.contains(picture)) return null;
    return this.opensViewer(picture) ? picture : null;
  }

  /** A picture that links to something other than its own file stays a link. */
  private opensViewer(picture: HTMLImageElement): boolean {
    if (!picture.getAttribute('src')) return false;
    const link = picture.closest('a');
    return !link || !link.getAttribute('href') || link.href === picture.src;
  }

  /** Says what a click on a picture does, and lets the keyboard reach the ones that are no link. */
  private markPictures() {
    if (!this.viewPictures) return;
    for (const picture of this.pictures()) {
      if (!this.opensViewer(picture)) continue;
      const about = this.captionOf(picture);
      const label = about ? `View picture: ${about}` : 'View picture';
      const link = picture.closest('a');
      const control = link?.getAttribute('href') ? link : picture;
      control.classList.add('sl-zoom');
      control.setAttribute('aria-label', label);
      if (control === picture) {
        picture.tabIndex = 0;
        picture.setAttribute('role', 'button');
      }
    }
  }

  private openViewer(picture: HTMLImageElement) {
    const shown = this.pictures().filter((candidate) => this.opensViewer(candidate));
    const createdAt = this.snippet?.createdAt;
    const written = createdAt ? `${dayLabel(createdAt)} ${clockTime(createdAt)}`.trim() : '';
    openImageViewer(this.dialog, {
      index: Math.max(shown.indexOf(picture), 0),
      byline: [localPart(this.snippet?.createdBy), written].filter(Boolean).join(' · '),
      pictures: shown.map((item, at) => {
        const caption = this.captionOf(item);
        const place = shown.length > 1 ? `Picture ${at + 1} of ${shown.length}` : 'Picture';
        return {
          src: item.currentSrc || item.src,
          alt: item.alt || caption || place,
          ...(caption ? { caption } : {}),
        };
      }),
    });
  }

  /** The line the author wrote under a picture or, failing that, the description they gave it. */
  private captionOf(picture: HTMLImageElement): string {
    const under = picture.closest('figure')?.querySelector('figcaption')?.textContent ?? '';
    return (under.trim() || picture.alt.trim()).replace(/\s+/g, ' ');
  }

  prepareContent() {
    if (!this.snippet.files || this.snippet.files.length == 0) {
      this.content = this.snippet?.textcontent;
      return;
    }

    this.span = parseInertHtml(this.snippet?.textcontent);
    const images = this.span.querySelectorAll('img');
    this.addLinksToImages(images);

    images.forEach((img: HTMLImageElement) => {
      const file = this.snippet.files.find((file: Filecontainer) => file.fileHash == img.title);
      if (file == undefined) {
        return;
      }
      let imageId = file.accessHash ?? file.fileId;
      this.setImageUrl(img, imageId);
    });

    const fileLinks = this.span.querySelectorAll('.fileLink');
    fileLinks.forEach((fileRef) => {
      let file = this.snippet.files.find((file) => {
        return file['fileHash'] == fileRef['pathname'].substring(1);
      });
      if (typeof file != 'undefined') {
        fileRef['href'] = document.baseURI + 'download/' + file.fileId;
      }
    });
    this.content = this.span.innerHTML;
  }

  private setImageUrl(img: HTMLImageElement, id: string) {
    const srcUrl = this._srcUrlFromImageId(id);
    img.src = srcUrl;
    (img.parentElement as HTMLAnchorElement).href = srcUrl;
  }

  private _srcUrlFromImageId(imageId: string) {
    return `${this.appConfigService.getConfig().lbBaseURL ?? 'http://localhost:3000/'}images/${imageId}`;
  }

  private addLinksToImages(images: any) {
    if (images.length === 0) return images;
    for (const image of images) {
      if (!image.parentElement.firstChild.href) {
        const hrefElement = document.createElement('a');
        // The link takes the place of the picture: a caption stays under it, text around it.
        image.replaceWith(hrefElement);
        hrefElement.appendChild(image);
      }
      if (image.parentElement.firstChild != image)
        image.parentElement.insertBefore(image, image.parentElement.firstChild);
    }
  }

  set content(value: string) {
    this._content = value;
    this.html = this.htmlSanitizer.sanitize(value ?? '');
    this.htmlContent.emit(this._content);
    this._prismed = false;
  }

  get content() {
    return this._content;
  }
}
