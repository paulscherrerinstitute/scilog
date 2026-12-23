import { basename } from 'node:path';
import { expect, type FileChooser, type Locator, type Page } from '@playwright/test';

interface ViewSelection {
  isEqual(other: ViewSelection): boolean;
}

interface ModelNode {
  data?: string;
  is(type: string, name?: string): boolean;
  getAttribute(name: string): unknown;
  getChildren?(): Iterable<ModelNode>;
}

interface ModelPosition {
  isTouching(other: ModelPosition): boolean;
}

interface ModelSelection {
  isCollapsed: boolean;
  containsEntireContent(root: ModelNode): boolean;
  getLastPosition(): ModelPosition | null;
  getSelectedElement(): ModelNode | null;
}

type EditorElement = HTMLElement & {
  ckeditorInstance?: {
    state: string;
    editing: {
      view: {
        document: { isFocused: boolean; selection: ViewSelection };
        domConverter: {
          mapDomToView(node: Node): { is(type: string): boolean } | undefined;
          domSelectionToView(selection: Selection): ViewSelection;
        };
      };
    };
    fileAttachments?: { file: { name: string } }[];
    model: {
      document: { getRoot(): ModelNode | null; selection: ModelSelection };
      createPositionAt(root: ModelNode, offset: 'end'): ModelPosition;
      schema: { isObject(node: ModelNode): boolean };
    };
  };
};

function readEditorState(element: HTMLElement) {
  const editor = (element as EditorElement).ckeditorInstance;
  // CKEditor's seven-word-joiner inline filler is absent from saved content.
  const text = (node: Node): string => (node.textContent ?? '').replace(/\u2060{7}/g, '');
  function* modelNodes(node: ModelNode): Generator<ModelNode> {
    yield node;
    for (const child of node.getChildren?.() ?? []) yield* modelNodes(child);
  }
  const root = editor?.model.document.getRoot();
  const nodes = root ? [...modelNodes(root)] : [];
  const model = root
    ? nodes
        .filter((node) => node.is('$text'))
        .map((node) => node.data ?? '')
        .join('')
    : undefined;
  const modelImages = nodes.filter(
    (node) => node.is('element', 'imageBlock') || node.is('element', 'imageInline'),
  );
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  const content: Node[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (editor?.editing.view.domConverter.mapDomToView(node)?.is('uiElement')) continue;
    if (node.parentElement?.closest('.ck-fake-selection-container')) continue;
    if ((node.nodeType === Node.TEXT_NODE && text(node) !== '') || node.nodeName === 'IMG')
      content.push(node);
  }
  const selection = editor?.model.document.selection;
  const selectedElement = selection?.getSelectedElement();
  const selectedObject = !!selectedElement && !!editor?.model.schema.isObject(selectedElement);
  const nativeSelection = element.ownerDocument.getSelection();
  const visible = content
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map(text)
    .join('');
  // The editing DOM uses NBSP to render ordinary boundary/repeated spaces.
  const textSynchronized =
    model !== undefined &&
    visible.length === model.length &&
    visible
      .split('')
      .every(
        (character, index) =>
          character === model[index] || (character === '\u00a0' && model[index] === ' '),
      );
  return {
    state: editor?.state,
    focused: editor?.editing.view.document.isFocused,
    visible,
    model,
    textSynchronized,
    allSelected: !!root && !!selection?.containsEntireContent(root),
    atEnd:
      !!root &&
      !!editor &&
      !!selection?.isCollapsed &&
      !!selection.getLastPosition()?.isTouching(editor.model.createPositionAt(root, 'end')),
    caretReady: !!selection?.isCollapsed || selectedObject,
    selectedObject,
    selectionSynchronized:
      !!nativeSelection &&
      !!editor &&
      editor.editing.view.domConverter
        .domSelectionToView(nativeSelection)
        .isEqual(editor.editing.view.document.selection),
    images: content.filter((node) => node.nodeName === 'IMG').length,
    modelImages: modelImages.length,
    committedImages: modelImages.filter((node) => {
      const src = node.getAttribute('src');
      return (
        typeof src === 'string' &&
        src.length > 0 &&
        !node.getAttribute('uploadId') &&
        !node.getAttribute('uploadStatus')
      );
    }).length,
    files: editor?.fileAttachments?.length ?? 0,
  };
}

type Files = Parameters<FileChooser['setFiles']>[0];

export function richTextEditor(scope: Locator): RichTextEditor {
  return new RichTextEditor(scope);
}

export function entryCard(page: Page, id: string): Locator {
  return page.locator(`app-snippet > [data-entry-id="${id}"]`);
}

/**
 * Runs one of an entry's actions the way a reader would: Edit, Add comment and Reply from the
 * buttons that appear over the entry, every other action (or all of them where those buttons are
 * not shown) from its menu.
 */
export async function entryAction(card: Locator, name: string): Promise<void> {
  const head = card.locator('.entry__head').first();
  await head.hover();
  const quick = head.locator(`.entry__tools > .entry__quick[aria-label="${name}"]`);
  if (await quick.isVisible()) {
    await quick.click();
    return;
  }
  await openEntryMenu(card);
  await card.page().getByRole('menuitem', { name, exact: true }).click();
}

/** Opens an entry's menu. With a mouse its button takes clicks only while the pointer is over the entry. */
export async function openEntryMenu(card: Locator): Promise<void> {
  const head = card.locator('.entry__head').first();
  await head.hover();
  await head.getByRole('button', { name: 'Entry actions' }).click();
}

class RichTextEditor {
  readonly editable: Locator;
  readonly toolbar: Locator;
  private readonly page: Page;

  constructor(private readonly scope: Locator) {
    this.editable = scope.locator('.ck-editor__editable[contenteditable=true]');
    this.toolbar = scope.locator('.ck-toolbar');
    this.page = scope.page();
  }

  private async snapshot() {
    return this.editable.evaluate(readEditorState);
  }

  private async waitForFocus(): Promise<void> {
    await expect
      .poll(() => this.snapshot(), { message: 'CKEditor is ready and its focus is synchronized' })
      .toMatchObject({ state: 'ready', focused: true, selectionSynchronized: true });
  }

  private async focus(): Promise<void> {
    await this.editable.click();
    await this.waitForFocus();
  }

  private async expectText(text: string): Promise<void> {
    const expected = text.replace(/\r?\n/g, '');
    await expect
      .poll(() => this.snapshot(), { message: 'Editor model and visible text agree' })
      .toMatchObject({ model: expected, textSynchronized: true });
  }

  private async insertText(text: string): Promise<void> {
    const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (index) await this.editable.press('Enter');
      if (line) await this.page.keyboard.insertText(line);
    }
  }

  private async selectAll(): Promise<void> {
    // CKEditor maps shortcuts from the user agent, including emulated Safari.
    const shortcut = await this.editable.evaluate(() =>
      /macintosh/i.test(navigator.userAgent) ? 'Meta+A' : 'Control+A',
    );
    await expect
      .poll(
        async () => {
          const state = await this.snapshot();
          if (!state.allSelected && state.selectionSynchronized) {
            await this.editable.press(shortcut);
            return this.snapshot();
          }
          return state;
        },
        { message: 'The complete editor content is selected before input' },
      )
      .toMatchObject({ allSelected: true, selectionSynchronized: true });
  }

  async replaceText(text: string): Promise<void> {
    await this.focus();
    await this.selectAll();
    if (text) await this.insertText(text);
    else await this.editable.press('Backspace');
    await this.expectText(text);
  }

  async moveToEnd(options: { newParagraph?: boolean } = {}): Promise<void> {
    await this.focus();
    const before = await this.snapshot();
    await this.selectAll();
    await this.editable.press('ArrowRight');
    await expect
      .poll(() => this.snapshot(), { message: 'Caret movement has reached CKEditor' })
      .toMatchObject({ selectionSynchronized: true, caretReady: true });
    if (options.newParagraph || (await this.snapshot()).selectedObject)
      await this.editable.press('Enter');
    await expect
      .poll(() => this.snapshot(), { message: 'The native caret is at the end of the editor' })
      .toMatchObject({
        atEnd: true,
        selectionSynchronized: true,
        model: before.model,
        textSynchronized: true,
        images: before.images,
      });
  }

  /** Append native input; specify expectedText when testing an editor transformation. */
  async appendText(
    text: string,
    options: { bold?: boolean; expectedText?: string } = {},
  ): Promise<void> {
    await this.moveToEnd();
    const before = await this.snapshot();
    if (options.bold !== undefined) {
      const button = this.toolbar.getByRole('button', { name: 'Bold', exact: true });
      if (((await button.getAttribute('aria-pressed')) === 'true') !== options.bold)
        await button.click();
      await this.editable.focus();
      await this.waitForFocus();
    }
    await this.insertText(text);
    await this.expectText(options.expectedText ?? (before.model ?? '') + text);
  }

  private async chooseFiles(name: string, files: Files): Promise<void> {
    const button = this.scope.getByRole('button', { name, exact: true });
    // CKEditor groups trailing tools when the editor or edit dialog is narrow.
    const more = this.scope.getByRole('button', { name: 'Show more items', exact: true });
    await expect(button.or(more).first()).toBeVisible();
    if (!(await button.isVisible())) await more.click();
    const [chooser] = await Promise.all([this.page.waitForEvent('filechooser'), button.click()]);
    await chooser.setFiles(files);
  }

  async appendFiles(files: Files): Promise<void> {
    const selected = Array.isArray(files) ? files : [files];
    if (!selected.length) return;
    const names = selected.map((file) => (typeof file === 'string' ? basename(file) : file.name));
    await this.moveToEnd({ newParagraph: true });
    const before = await this.snapshot();
    await this.chooseFiles('Insert file', files);
    await expect
      .poll(() => this.snapshot(), {
        message: 'File insertion preserves existing content and appends the selected filenames',
      })
      .toMatchObject({
        files: before.files + selected.length,
        model: (before.model ?? '') + names.join(''),
        textSynchronized: true,
        images: before.images,
      });
  }

  async appendImage(path: string): Promise<void> {
    await this.moveToEnd({ newParagraph: true });
    const before = await this.snapshot();
    await this.chooseFiles('Upload image from computer', path);
    await expect
      .poll(() => this.snapshot(), {
        message: 'Image upload is committed to the editor model',
      })
      .toMatchObject({
        images: before.images + 1,
        modelImages: before.modelImages + 1,
        committedImages: before.modelImages + 1,
        model: before.model,
        textSynchronized: true,
      });
    await expect
      .poll(
        () =>
          this.editable
            .locator('img')
            .last()
            .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        { message: 'Uploaded image has loaded' },
      )
      .toBe(true);
  }

  async resizeImage(fraction: number): Promise<string> {
    const image = this.editable.locator('img');
    await image.click();
    const handle = this.editable.locator('.ck-widget__resizer__handle-bottom-right');
    await handle.scrollIntoViewIfNeeded();
    await handle.hover();
    const start = (await handle.boundingBox())!;
    const bounds = (await image.boundingBox())!;
    await this.page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await this.page.mouse.down();
    await this.page.mouse.move(
      bounds.x + bounds.width * fraction,
      bounds.y + bounds.height * fraction,
      { steps: 20 },
    );
    await this.page.mouse.up();
    await expect(this.editable.locator('figure.image')).toHaveAttribute('style', /width:/);
    return this.editable
      .locator('figure.image')
      .evaluate((element: HTMLElement) => element.style.width);
  }
}
