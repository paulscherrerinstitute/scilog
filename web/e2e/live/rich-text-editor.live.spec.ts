import { join } from 'node:path';
import type { Locator } from '@playwright/test';
import { test, expect, openTimeline } from './fixtures';
import { richTextEditor } from './rich-text-editor';

type DataEditorElement = HTMLElement & {
  ckeditorInstance: { getData(): string; setData(data: string): void };
};
type CaretEditorElement = HTMLElement & {
  ckeditorInstance: {
    model: {
      document: { getRoot(): { getChild(index: number): unknown } };
      change(
        callback: (writer: { setSelection(node: unknown, offset: number): void }) => void,
      ): void;
    };
  };
};

declare global {
  interface Window {
    editorUploadGate?: { blocked: boolean; release(): void; restore(): void };
  }
}

async function serializedText(editable: Locator): Promise<string> {
  return editable.evaluate((element) => {
    const template = element.ownerDocument.createElement('template');
    template.innerHTML = (element as DataEditorElement).ckeditorInstance.getData();
    return (template.content.textContent ?? '').replace(/\u00a0/g, ' ');
  });
}

test('literal editor input preserves boundary and repeated spaces', async ({ page, book }) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  for (const text of [' leading', 'trailing ', 'two  spaces', '  both  ends  ']) {
    await editor.replaceText(text);
    expect(await serializedText(editor.editable)).toBe(text);
  }
});

test('editor input distinguishes literal text from intentional autoformatting', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  for (const text of ['## heading', '- list item', '**bold**']) {
    await editor.replaceText(text);
    await expect(editor.editable.locator('p')).toHaveText(text);
    await expect(editor.editable.locator('h1, h2, h3, li, strong')).toHaveCount(0);
    expect(await serializedText(editor.editable)).toBe(text);
  }
  await editor.replaceText('##');
  await editor.appendText(' ', { expectedText: '' });
  await expect(editor.editable.getByRole('heading', { level: 3 })).toHaveCount(1);
});

test('editor replacement preserves paragraphs, clears drafts and appends text', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.replaceText('First draft');
  await editor.appendText(' extended');
  await expect(editor.editable).toHaveText('First draft extended');
  await editor.replaceText('Replacement\nSecond line');
  await expect(editor.editable.locator('p')).toHaveText(['Replacement', 'Second line']);
  await editor.replaceText('');
  await expect(editor.editable).toBeEmpty();
  await editor.appendText('New draft', { bold: true });
  await expect(editor.editable.locator('strong')).toHaveText('New draft');
});

test('appending from a table cell expands selection to the entire editor', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const scope = page.locator('app-logbook-item');
  const editor = richTextEditor(scope);
  const root = scope.getByRole('textbox', {
    name: 'Rich Text Editor. Editing area: main',
    exact: true,
  });
  await editor.replaceText('Initial draft');
  const cells = Array.from({ length: 12 }, (_, index) => [`Left ${index}`, `Right ${index}`]);
  const table = `<table><tbody>${cells
    .map((row) => `<tr>${row.map((text) => `<td>${text}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
  await root.evaluate(
    (element, html) => (element as DataEditorElement).ckeditorInstance.setData(html),
    table,
  );
  // Isolate selection expansion from the inherited nested-editable locator ambiguity.
  Object.defineProperty(editor, 'editable', { value: root });
  await editor.appendText('Appended after table');
  await expect(root.locator('td')).toHaveText(cells.flat());
  await expect(root.locator(':scope > p')).toHaveText('Appended after table');
});

test('file appending rejects a chooser that resets the insertion point', async ({ page, book }) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.replaceText('Existing content');
  page.once('filechooser', (chooser) => {
    const setFiles = chooser.setFiles.bind(chooser);
    chooser.setFiles = async (...args) => {
      await editor.editable.evaluate((element) => {
        const instance = (element as CaretEditorElement).ckeditorInstance;
        instance.model.change((writer) =>
          writer.setSelection(instance.model.document.getRoot().getChild(0), 0),
        );
      });
      await setFiles(...args);
    };
  });
  await expect(
    editor.appendFiles({
      name: 'analysis.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('payload'),
    }),
  ).rejects.toThrow('File insertion preserves existing content and appends the selected filenames');
  await expect(editor.editable.locator('p').first()).toHaveText('analysis.txtExisting content');
});

test('image appending rejects a loaded preview while its upload is pending', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.replaceText('Image upload');
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/basesnippets'))
      writes.push(request.url());
  });
  await page.evaluate(() => {
    const original = FileReader.prototype.readAsDataURL;
    const gate = {
      blocked: false,
      release: () => {},
      restore: () => {
        FileReader.prototype.readAsDataURL = original;
      },
    };
    window.editorUploadGate = gate;
    let reads = 0;
    FileReader.prototype.readAsDataURL = function (this: FileReader, blob: Blob): void {
      if (++reads === 2) {
        gate.blocked = true;
        gate.release = () => {
          gate.blocked = false;
          original.call(this, blob);
        };
        return;
      }
      original.call(this, blob);
    };
  });
  try {
    await expect(
      editor.appendImage(join(__dirname, '../assets/attachment-edit.png')),
    ).rejects.toThrow('Image upload is committed to the editor model');
    expect(await page.evaluate(() => window.editorUploadGate?.blocked)).toBe(true);
    await expect(editor.editable.locator('img')).toBeVisible();
    await expect(page.locator('.composer__send')).toBeDisabled();
    await editor.editable.press('Control+Enter');
    await expect(editor.editable).toContainText('Image upload');
    expect(
      await editor.editable.evaluate((element) =>
        (element as DataEditorElement).ckeditorInstance
          .getData()
          .includes('src="data:image/png;base64,'),
      ),
    ).toBe(false);
  } finally {
    await page.evaluate(() => {
      window.editorUploadGate?.release();
      window.editorUploadGate?.restore();
    });
  }
  await expect
    .poll(() =>
      editor.editable.evaluate((element) =>
        (element as DataEditorElement).ckeditorInstance
          .getData()
          .includes('src="data:image/png;base64,'),
      ),
    )
    .toBe(true);
  await expect(page.locator('.composer__send')).toBeEnabled();
  expect(writes).toEqual([]);
  const sent = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/basesnippets'),
  );
  await editor.editable.press('Control+Enter');
  const response = await sent;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON().files).toHaveLength(1);
  await expect(editor.editable).toHaveText('');
  expect(writes).toHaveLength(1);
});
