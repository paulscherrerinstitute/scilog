import { Injectable, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import DOMPurify from 'dompurify';

import { renderEntryHtml } from './entry-html-renderer';

const purify = DOMPurify(window);

@Injectable({ providedIn: 'root' })
export class HtmlSanitizerService {
  private domSanitizer = inject(DomSanitizer);

  /**
   * Keep the browser guard for legacy entries that predate API sanitization.
   * The browser renderer prepares links before Angular displays the result.
   *
   * This is the only place that may bypass Angular's sanitizer for HTML. If a
   * Content Security Policy ever enforces Trusted Types, it must allow the
   * `angular#unsafe-bypass` and `dompurify` policies.
   */
  sanitize(html: string): SafeHtml {
    const body = purify.sanitize(html, {
      RETURN_DOM: true,
      FORBID_TAGS: ['style', 'form', 'input', 'button', 'select', 'textarea'],
      ADD_TAGS: ['oembed'],
      ADD_ATTR: (attr, tag) => tag === 'oembed' && attr === 'url',
    });
    return this.domSanitizer.bypassSecurityTrustHtml(renderEntryHtml(body));
  }
}
