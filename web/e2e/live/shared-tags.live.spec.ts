import { test, expect } from './fixtures';
import { quickEntry, taskCreator } from './task-helpers';

test('entries and tasks suggest each other’s tags and read # the same way', async ({
  page,
  book,
}) => {
  const create = taskCreator(book);
  const section = await create('Preparation', book.id, { kind: 'section' });
  const parent = await create('Align detector', section);
  await create('Calibrate distance', parent, { tags: ['calibration'] });
  const entry = await book.api.post('basesnippets', {
    data: {
      parentId: book.id,
      ownerGroup: 'admin',
      snippetType: 'paragraph',
      linkType: 'paragraph',
      textcontent: '<p>Beam is back</p>',
      tags: ['beamline'],
    },
  });
  expect(entry.ok(), await entry.text()).toBeTruthy();
  await page.goto(`/logbooks/${book.id}/dashboard`);
  await expect(page.locator('app-tasks')).toContainText('Align detector');

  // The tag of an entry, in a task title and in the tags dialog of a task.
  const title = await quickEntry(page);
  await title.fill('Check optics #beam');
  const suggestions = page.getByRole('listbox', { name: 'Tags' });
  await expect(suggestions.getByRole('option').first()).toHaveText(/beamline\s*$/);
  await title.press('Enter');
  await expect(title).toHaveValue('Check optics #beamline ');
  const composer = page.locator('app-task-composer');
  await composer.getByRole('button', { name: 'Tags', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tags' });
  await dialog.getByLabel('Find or create a tag').fill('#calib');
  await dialog.getByRole('checkbox', { name: 'calibration' }).check();
  await dialog.getByLabel('Find or create a tag').fill('#optics');
  await dialog.getByLabel('Find or create a tag').press('Enter');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await title.press('Enter');
  await expect(title).toHaveValue('');
  const tasks = await book.api.get('tasks', {
    params: { filter: JSON.stringify({ where: { parentId: book.id, content: 'Check optics' } }) },
  });
  expect((await tasks.json())[0].tags).toEqual(['beamline', 'calibration', 'optics']);

  // The tag of a subtask, in the tag line of an entry.
  const tagLine = page.locator('app-logbook-item app-tag-editor').getByLabel('Add tags');
  await tagLine.fill('#calib');
  await page.getByRole('option', { name: 'calibration', exact: true }).click();
  for (const typed of ['#optics', 'optics', '#beamline']) {
    await tagLine.fill(typed);
    await tagLine.press('Enter');
  }
  // "beamline" is already there, carried over from the last entry.
  await expect(
    page.locator('app-logbook-item app-tag-editor .mdc-evolution-chip__text-label'),
  ).toHaveText([/^\s*beamline\s*$/, /^\s*calibration\s*$/, /^\s*optics\s*$/]);
});
