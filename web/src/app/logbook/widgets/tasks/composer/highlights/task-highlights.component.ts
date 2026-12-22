import { Component, ChangeDetectionStrategy, computed, input, signal } from '@angular/core';
import { EntrySpan } from '../task-entry';

/** The native textarea owns the text, caret and selection. Mirror its layout for styling. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-task-highlights',
  template: `
    <div class="backdrop" aria-hidden="true">
      <div
        class="mirror"
        [attr.data-title]="title()"
        [style.transform]="'translateY(' + -scrollTop() + 'px)'"
      >
        @for (part of parts(); track $index) {
          <span [attr.data-field]="part.field">{{ part.text }}</span>
        }
      </div>
    </div>
    <ng-content />
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      min-width: 0;
    }

    .backdrop {
      position: absolute;
      inset: 0;
      pointer-events: none;
      user-select: none;
      overflow: hidden;
      white-space: pre-wrap;
      overflow-wrap: break-word;
      padding: var(--task-entry-padding);
      border: var(--task-entry-border, 0px) solid transparent;
      box-sizing: border-box;
    }

    .mirror {
      position: relative;
    }

    /* A heavier font would change glyph widths and move wrapping away from the caret.
       Thicken the title in place, including every soft wrap before the first newline. */
    .mirror::before {
      content: attr(data-title);
      position: absolute;
      inset: 0;
      -webkit-text-stroke: 0.03em currentColor;
    }

    .mirror span {
      color: transparent;
    }

    [data-field='date'] {
      anchor-name: --suggested-date;
      text-decoration: underline dotted var(--sl-primary, #006b75);
      text-underline-offset: 3px;
    }

    [data-field]:not([data-field='date']) {
      background: color-mix(in srgb, var(--sl-primary, #006b75) 17%, transparent);
      border-radius: 3px;
      box-decoration-break: clone;
    }
  `,
})
export class TaskHighlightsComponent {
  readonly text = input.required<string>();
  readonly spans = input.required<EntrySpan[]>();

  readonly scrollTop = signal(0);

  protected readonly title = computed(() => this.text().split('\n', 1)[0]);

  protected readonly parts = computed(() => {
    const text = this.text();
    const parts: { text: string; field?: string }[] = [];
    let offset = 0;
    for (const span of this.spans()) {
      if (offset < span.start) parts.push({ text: text.slice(offset, span.start) });
      parts.push({ text: text.slice(span.start, span.end), field: span.field });
      offset = span.end;
    }

    if (offset && offset < text.length) parts.push({ text: text.slice(offset) });
    return parts;
  });
}
