import { expect, test } from '@playwright/test';
import { gate, routeServerCall, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

// Caring for one garment on its own page: sending it to the wash and
// marking it clean.

const blueShirt = /^Blue Oxford shirt/u;
const backFromWash = /^In laundry · back /u;

test('garment care stays on the garment page, keeps edits, and offers one way back clean', async ({
  page,
}) => {
  await signInTo(page, 'worn');
  await page.goto('/wardrobe');
  await page.getByRole('link', { name: blueShirt }).click();
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('My edited shirt');
  await page
    .getByRole('button', { name: 'Send to laundry', exact: true })
    .click();
  await expect(page.getByText(backFromWash)).toBeVisible();
  await expect(name).toHaveValue('My edited shirt');
  await expect(
    page.getByRole('button', { name: 'Send to laundry', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Back clean', exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Mark clean', exact: true }),
  ).toHaveCount(0);
  await scan(page);
  await page.getByRole('button', { name: 'Back clean', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Send to laundry', exact: true }),
  ).toBeVisible();
  await expect(name).toHaveValue('My edited shirt');
});

test('marking a worn garment clean resets its count, keeps its history and edits, and blocks repeats while saving', async ({
  page,
}) => {
  await signInTo(page, 'worn');
  await page.goto('/wardrobe');
  await page.getByRole('link', { name: blueShirt }).click();
  const markClean = page.getByRole('button', {
    name: 'Mark clean',
    exact: true,
  });
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('My edited shirt');
  await expect(page.getByText('1 / 2', { exact: true })).toBeVisible();

  // A failed save keeps the count and can be retried.
  const held = gate();
  await routeServerCall(page, 'garmentCare', async (route) => {
    await held.opened;
    await route.abort('failed');
  });
  await markClean.click();
  await expect(markClean).toBeDisabled();
  await expect(markClean).toHaveAttribute('aria-busy', 'true');
  await expect(
    page.getByRole('button', { name: 'Send to laundry', exact: true }),
  ).toBeDisabled();
  held.release();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(markClean).toBeEnabled();
  await expect(page.getByText('1 / 2', { exact: true })).toBeVisible();
  await scan(page);
  await page.unrouteAll({ behavior: 'wait' });

  await markClean.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('0 / 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(markClean).toHaveCount(0);
  await expect(
    page.getByText('Worn', { exact: true }).locator('..'),
  ).toContainText('1×');
  await expect(name).toHaveValue('My edited shirt');
  await expect(
    page.getByRole('button', { name: 'Send to laundry', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Back clean', exact: true }),
  ).toHaveCount(0);
  await scan(page);
});
