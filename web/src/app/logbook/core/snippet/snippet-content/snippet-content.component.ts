import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  AfterViewChecked,
  ViewChild,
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
  selector: 'app-snippet-content',
  templateUrl: './snippet-content.component.html',
  styleUrls: ['./snippet-content.component.css'],
})
export class SnippetContentComponent implements OnChanges, AfterViewChecked {
  @Input()
  snippet: ChangeStreamNotification;

  @Input()
  viewPictures = true;

  @Output() htmlContent = new EventEmitter<string>();

  _content: string;
  html: SafeHtml;
  span: any;
  _prismed = false;

  @ViewChild('contentDiv') contentRef: ElementRef;

  constructor(
    private appConfigService: AppConfigService,
    private prismservice: PrismService,
    private htmlSanitizer: HtmlSanitizerService,
    private dialog: MatDialog,
  ) {}

  ngOnChanges(): void {
    if (this.snippet) this.prepareContent();
    else this.content = '';
  }

  ngAfterViewChecked(): void {
    if (!this._prismed) {
      this.prismservice.highlightAll();
      this._prismed = true;
      this.markPictures();
    }
  }

  onContentClick(event: MouseEvent) {
    if (!this.viewPictures || event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const picture = this.pictureAt(event.target);
    if (!picture) return;
    event.preventDefault();
    this.openViewer(picture);
  }

  onContentKey(event: KeyboardEvent) {
    if (!this.viewPictures || (event.key !== 'Enter' && event.key !== ' ')) return;
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !this.opensViewer(target)) return;
    event.preventDefault();
    if (!event.repeat) this.openViewer(target);
  }

  private pictures(): HTMLImageElement[] {
    const content: HTMLElement | undefined = this.contentRef?.nativeElement;
    return Array.from(content?.querySelectorAll?.('img') ?? []);
  }

  private pictureAt(target: EventTarget | null): HTMLImageElement | null {
    if (!(target instanceof Element)) return null;
    const picture = target.closest('img') ?? target.closest('a')?.querySelector('img');
    if (!picture || !this.contentRef?.nativeElement?.contains(picture)) return null;
    return this.opensViewer(picture) ? picture : null;
  }

  private opensViewer(picture: HTMLImageElement): boolean {
    if (!picture.getAttribute('src')) return false;
    const link = picture.closest('a');
    return !link || !link.getAttribute('href') || link.href === picture.src;
  }

  private markPictures() {
    for (const picture of this.pictures()) {
      if (!picture.complete && picture.closest('table')) this.reserveTableImageSpace(picture);
      if (!this.viewPictures || !this.opensViewer(picture)) continue;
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

  // Auto-sized table columns need an intrinsic width even when CSS scales
  // the image to a percentage. Keep src loading and only replace the painted
  // content, so neither the saved HTML nor the viewer gets the placeholder.
  private reserveTableImageSpace(image: HTMLImageElement) {
    const width = Number(image.getAttribute('width'));
    const height = Number(image.getAttribute('height'));
    if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0)) return;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`;
    image.style.content = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    const clear = () => {
      image.style.removeProperty('content');
      image.removeEventListener('load', clear);
      image.removeEventListener('error', clear);
    };
    image.addEventListener('load', clear);
    image.addEventListener('error', clear);
  }

  private openViewer(picture: HTMLImageElement) {
    const shown = this.pictures().filter((candidate) => this.opensViewer(candidate));
    const createdAt = this.snippet?.createdAt;
    const written = createdAt ? `${dayLabel(createdAt)} ${clockTime(createdAt)}`.trim() : '';
    openImageViewer(this.dialog, {
      index: shown.indexOf(picture),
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

  private captionOf(picture: HTMLImageElement): string {
    const under = picture.closest('figure')?.querySelector('figcaption')?.textContent ?? '';
    return (under.trim() || picture.alt.trim()).replace(/\s+/g, ' ');
  }

  prepareContent(): void {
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
