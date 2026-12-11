import { test, expect } from './fixtures';
import { richTextEditor } from './rich-text-editor';

test.describe('at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the menu stays open while only the height changes and closes after going to another page', async ({
    page,
    book,
  }) => {
    await page.goto(`/logbooks/${book.id}/dashboard`);
    const menu = page.getByRole('button', { name: 'Menu' });
    const rail = page.getByRole('navigation', { name: 'Logbook sections' });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(rail.getByRole('button', { name: 'Logbook', exact: true })).toBeInViewport();

    await page.setViewportSize({ width: 390, height: 600 });
    await page.waitForTimeout(300);
    await expect(menu).toHaveAttribute('aria-expanded', 'true');

    await rail.getByRole('button', { name: 'Logbook', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard-item\?id=0/);
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(rail.getByRole('button', { name: 'Logbook', exact: true })).not.toBeInViewport();
  });

  test('the menu closes when the open page is chosen again or the reader stays for a draft', async ({
    page,
    book,
  }) => {
    const asked: string[] = [];
    page.on('dialog', (dialog) => {
      asked.push(dialog.message());
      void dialog.dismiss();
    });
    await page.goto(`/logbooks/${book.id}/dashboard-item?id=0`);
    const menu = page.getByRole('button', { name: 'Menu' });
    const rail = page.getByRole('navigation', { name: 'Logbook sections' });
    const choose = async (name: string) => {
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      await rail.getByRole('button', { name, exact: true }).click();
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(page).toHaveURL(/\/dashboard-item\?id=0$/);
    };
    await choose('Logbook');
    expect(asked).toEqual([]);

    const draft = richTextEditor(page.locator('app-logbook-item'));
    await page.setViewportSize({ width: 1280, height: 844 });
    await draft.replaceText('<p>Not sent yet</p>');
    await page.setViewportSize({ width: 390, height: 844 });
    await choose('Tasks');
    expect(asked).toHaveLength(1);
    await expect(draft.editable).toContainText('Not sent yet');
  });
});
