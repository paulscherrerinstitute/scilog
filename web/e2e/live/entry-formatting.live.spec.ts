import { expect, openTimeline, test } from './fixtures';
import { richTextEditor } from './rich-text-editor';

interface DataEditor {
  setData(html: string): void;
  getData(): string;
  config: { get(name: 'codeBlock.languages'): { language: string }[] };
}

test('the API preserves CKEditor classes and inline formatting across saves', async ({
  page,
  book,
}) => {
  await openTimeline(page, book);
  const editor = richTextEditor(page.locator('app-logbook-item'));
  await editor.replaceText('Ready');

  // Use the real editor data pipeline, including the languages configured in SciLog.
  const html = await editor.editable.evaluate((element) => {
    const instance = (element as HTMLElement & { ckeditorInstance: DataEditor }).ckeditorInstance;
    const languages = instance.config.get('codeBlock.languages') ?? [];
    instance.setData(
      [
        '<p><span style="color:red;background-color:yellow;font-family:Ubuntu, Arial, sans-serif;">text</span></p>',
        '<p><span class="text-big"><mark class="marker-yellow">note</mark></span></p>',
        '<figure class="image image_resized" style="width:35%"><img src="/favicon.png" width="1000" height="600"></figure>',
        '<ul style="list-style-type:square"><li>entry</li></ul>',
        '<table style="width:70%;height:100px;border:2px solid red;background-color:blue"><tr><td>cell</td></tr></table>',
        ...languages.map(
          ({ language }) => `<pre><code class="language-${language}">example</code></pre>`,
        ),
      ].join(''),
    );
    return instance.getData();
  });
  for (const token of [
    'font-family:',
    'marker-yellow',
    'width:35%',
    'list-style-type:square',
    'border:',
    'language-python',
  ]) {
    expect(html).toContain(token);
  }

  const created = await book.api.post('basesnippets', {
    data: {
      snippetType: 'paragraph',
      parentId: book.id,
      ownerGroup: 'admin',
      linkType: 'paragraph',
      textcontent: html,
    },
  });
  await expect(created).toBeOK();
  const { id, textcontent } = await created.json();
  const path = 'basesnippets/' + id;
  const saved = await book.api.patch(path, { data: { textcontent } });
  await expect(saved).toBeOK();
  const read = await book.api.get(path);
  await expect(read).toBeOK();

  // Compare attributes on the same elements, ignoring HTML serialization differences.
  const formatting = (source: string) =>
    page.evaluate((value) => {
      const template = document.createElement('template');
      template.innerHTML = value;
      return Array.from(template.content.querySelectorAll('[class], [style]'), (node) => [
        node.localName,
        node.className,
        node.getAttribute('style'),
      ]);
    }, source);
  const expected = await formatting(html);
  expect(await formatting(textcontent)).toEqual(expected);
  expect(await formatting((await read.json()).textcontent)).toEqual(expected);
});
