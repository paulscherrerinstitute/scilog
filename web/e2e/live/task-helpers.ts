import type { Page } from '@playwright/test';
import { expect, type LiveBook } from './fixtures';

export function taskCreator(book: LiveBook) {
  return async (content: string, parentId = book.id, extra: Record<string, unknown> = {}) => {
    const response = await book.api.post('tasks', {
      data: { content, parentId, isDone: false, ...extra },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).id as string;
  };
}

export async function quickEntry(page: Page, section?: string) {
  const region = section
    ? page.getByRole('region', { name: section, exact: true })
    : page.locator('app-task-toolbar');
  await region.getByRole('button', { name: 'Add task', exact: true }).click();
  return page.getByRole('combobox', { name: 'New task', exact: true });
}

export async function taskMenu(page: Page, title: string, action: string) {
  await page.getByRole('button', { name: `More actions for ${title}`, exact: true }).click();
  await page.getByRole('menuitem', { name: action, exact: true }).click();
}
