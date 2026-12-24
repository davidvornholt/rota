import { expect, test } from '@playwright/test';
import {
  dayLink,
  emptySlot,
  expectSaved,
  gate,
  mainTab,
  routeServerCall,
  scan,
  swapPiece,
} from './pages.ts';
import { signInTo } from './sign-in.ts';

// Saving the day's plan: another tab's changes, notes and kept pieces, and
// autosave while the server is slow or fails.

const whiteCottonShirt = /^White cotton shirt/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const whiteTrainers = /^White trainers/u;
const greenLinenDress = /^Green linen dress/u;

test('a plan changed or worn in another tab replaces the untouched draft', async ({
  page,
  context,
}) => {
  await signInTo(page, 'planned');
  await swapPiece(page, 'Blue Oxford shirt', 'White cotton shirt');
  await expectSaved(page);
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { name: 'Blue and navy' }),
  ).toBeVisible();

  // Another tab plans the dress for today.
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: 'Wear a dress' }).click();
  await other
    .getByRole('dialog')
    .getByRole('button', { name: greenLinenDress })
    .click();
  await expectSaved(other);
  await mainTab(page, 'Today').click();
  await expect(
    page.getByRole('button', { name: 'Change Green linen dress' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toHaveCount(0);

  // Another tab wears the dress. A save here can no longer change the day,
  // and the page shows what was worn.
  await other.reload();
  await other.getByRole('button', { name: 'Wear this', exact: true }).click();
  await expect(other.getByText('Worn today', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add shoes' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteTrainers })
    .click();
  await expect(page.getByLabel('Plan saving status')).toContainText(
    'Could not save',
  );
  await page.reload();
  await expect(page.getByText('Worn today', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change Green linen dress' }),
  ).toBeVisible();
});

test('a saved outfit chosen after wearing today opens tomorrow without changing today', async ({
  page,
}) => {
  await signInTo(page, 'dressed');
  await expect(
    page.getByRole('heading', { name: 'Today, dressed.' }),
  ).toBeVisible();
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('link', { name: 'Choose for today' }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Choose for tomorrow' }).click();
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
  await expect(page.getByText('Based on Blue and navy')).toBeVisible();
  await expectSaved(page);
  await dayLink(page, 'Today').click();
  await expect(
    page.getByRole('heading', { name: 'Today, dressed.' }),
  ).toBeVisible();
  // Reloaded on today, so the address no longer carries the chosen outfit.
  await page.reload();
  await dayLink(page, 'Tomorrow').click();
  await expect(
    page.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
});

test('a saved piece that left the wardrobe can be removed from the plan', async ({
  page,
}) => {
  await signInTo(page, 'unavailable');
  const under = page.getByRole('region', { name: 'Under layer', exact: true });
  await expect(under.getByText('Piece unavailable')).toBeVisible();
  await expect(
    page.getByText('A saved piece is no longer available.'),
  ).toBeVisible();
  await scan(page);
  await under
    .getByRole('button', { name: 'Remove under layer', exact: true })
    .click();
  await expect(under).toHaveCount(0);
  await expect(
    page.getByText('A saved piece is no longer available.'),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Wear this' })).toBeEnabled();
});

test('the day’s note shows without a disclosure, and keeping a piece leaves its control in place', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await dayLink(page, 'Tomorrow').click();
  // Today's page has a note field too; wait until tomorrow's has replaced it.
  await expect(page.getByRole('button', { name: 'Wear this' })).toHaveCount(0);
  const note = page.getByRole('textbox', {
    name: 'Plans for the day (optional)',
  });
  await expect(note).toBeVisible();
  await expect(note).toHaveAttribute('rows', '3');
  await note.fill('Office, then dinner');
  await page.getByRole('button', { name: 'Save note', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Save note', exact: true }),
  ).toHaveCount(0);
  await emptySlot(page, 'top').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: blueOxfordShirt })
    .click();
  const keep = page
    .getByRole('checkbox', { name: 'Keep when suggesting' })
    .first();
  await keep.uncheck();
  await keep.scrollIntoViewIfNeeded();
  const before = await keep.boundingBox();
  await keep.check();
  await expect(
    page.getByRole('button', {
      name: 'Suggest around kept pieces',
      exact: true,
    }),
  ).toBeVisible();
  const after = await keep.boundingBox();
  expect(Math.round(after?.y ?? 0)).toBe(Math.round(before?.y ?? 0));
  await page.reload();
  await expect(note).toHaveValue('Office, then dinner');
});

test('autosave keeps edits responsive while slow, explains a failure, and saves the latest edit on retry', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  // A slow save: the second edit waits for the first and wins.
  const slow = gate();
  let plans = 0;
  await routeServerCall(page, 'planningChange', async (route) => {
    plans += 1;
    if (plans === 1) {
      await slow.opened;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Remove top', exact: true }).click();
  await expect(page.getByLabel('Plan saving status')).toContainText('Saving');
  await page
    .getByRole('button', { name: 'Remove bottom', exact: true })
    .click();
  await expect(emptySlot(page, 'bottom')).toBeVisible();
  await expect(dayLink(page, 'Today')).toHaveAttribute('aria-current', 'page');
  slow.release();
  await expectSaved(page);
  expect(plans).toBe(2);
  await page.reload();
  await expect(emptySlot(page, 'top')).toBeVisible();
  await expect(emptySlot(page, 'bottom')).toBeVisible();

  // A failed save keeps the edit, holds the page, and saves on retry.
  await page.unrouteAll({ behavior: 'wait' });
  let fail = true;
  await routeServerCall(page, 'planningChange', (route) =>
    fail ? route.fulfill({ status: 502, body: '' }) : route.continue(),
  );
  await dayLink(page, 'Tomorrow').click();
  // Today's page has an empty top slot too, until tomorrow's replaces it.
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
  await emptySlot(page, 'top').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteCottonShirt })
    .click();
  await expect(page.getByLabel('Plan saving status')).toContainText(
    'Could not save',
  );
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
  await dayLink(page, 'Today').click();
  const unsaved = page.getByRole('dialog', { name: 'Leave without saving?' });
  await expect(unsaved).toBeVisible();
  await scan(page);
  await unsaved.getByRole('button', { name: 'Stay here', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Tomorrow starts here.' }),
  ).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expectSaved(page);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
});

test('the clean-top choice shows at once, saves the latest choice after a slow save, and reverts on failure', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await dayLink(page, 'Tomorrow').click();
  const toggle = page.getByRole('checkbox', {
    name: 'Freshly washed top tomorrow',
  });
  const suggest = page.getByRole('button', {
    name: 'Suggest an outfit',
    exact: true,
  });
  await expect(
    page.getByText('Applies to your next suggestion for this day.', {
      exact: true,
    }),
  ).toBeVisible();
  await toggle.check();
  await expect(suggest).toBeEnabled();
  await page.reload();
  await expect(toggle).toBeChecked();

  // Turned off while that save is held, then on again: the second choice
  // wins over the first.
  const slow = gate();
  await routeServerCall(page, 'planningChange', async (route) => {
    await slow.opened;
    await route.continue();
  });
  await toggle.uncheck();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
  await toggle.check();
  await expect(toggle).toBeChecked();
  slow.release();
  await expect(suggest).toBeEnabled();
  await page.unrouteAll({ behavior: 'wait' });
  await page.reload();
  await expect(toggle).toBeChecked();

  await routeServerCall(page, 'planningChange', (route) =>
    route.fulfill({ status: 502, body: '' }),
  );
  await toggle.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(toggle).toBeChecked();
  await scan(page);
});
