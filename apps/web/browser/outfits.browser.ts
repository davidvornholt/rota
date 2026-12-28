import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { chooseOutfitAction, emptySlot, mainTab, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

const outfitsPath = /\/outfits$/u;

const whiteShirt = /^White cotton shirt/u;
const chinos = /^Navy chinos/u;

/** Signs in to a wardrobe with one saved outfit, Blue and navy, and opens Outfits. */
const openOutfits = async (page: playwright.Page) => {
  await signInTo(page, 'planned');
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeVisible();
  const more = page.getByRole('button', {
    name: 'More actions for Blue and navy',
    exact: true,
  });
  const menu = page.getByRole('menu', {
    name: 'More actions for Blue and navy',
  });
  const action = (name: string) =>
    menu.getByRole('menuitem', { name, exact: true });
  return { more, menu, action };
};

test('the outfits page creates an outfit and chooses it for today', async ({
  page,
}) => {
  await openOutfits(page);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeVisible();
  await expect(page.getByText('1 saved outfit', { exact: true })).toBeVisible();
  // The chinos have no picture, so the collage names only the shirt.
  await expect(
    page.getByRole('img', { name: 'Blue and navy: Blue Oxford shirt' }),
  ).toBeVisible();
  await scan(page);

  const create = page.getByRole('button', { name: 'Create outfit' });
  await create.click();
  const dialog = page.getByRole('dialog', { name: 'Create outfit' });
  await dialog.getByRole('textbox', { name: 'Outfit name' }).fill('Weekend');
  await emptySlot(dialog, 'top').click();
  await page
    .getByRole('dialog', { name: 'Choose top' })
    .getByRole('button', { name: whiteShirt })
    .click();
  await emptySlot(dialog, 'bottom').click();
  await page
    .getByRole('dialog', { name: 'Choose bottom' })
    .getByRole('button', { name: chinos })
    .click();
  await scan(page);
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(create).toBeFocused();
  await expect(page.getByText('Saved Weekend.', { exact: true })).toBeVisible();
  await expect(
    page.getByText('2 saved outfits', { exact: true }),
  ).toBeVisible();

  const weekend = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Weekend' }) });
  const choose = weekend.getByRole('link', { name: 'Choose for today' });
  await expect(choose).toHaveAccessibleDescription('Weekend');
  await choose.click();
  await expect(
    page.getByRole('heading', { name: 'What will you wear?' }),
  ).toBeVisible();
  await expect(page.getByText('Based on Weekend')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Change White cotton shirt' }),
  ).toBeVisible();
});

test('deleting the last outfit leaves an empty page with focus on its heading', async ({
  page,
}) => {
  await openOutfits(page);
  await chooseOutfitAction(page, 'Blue and navy', 'Delete');
  await page
    .getByRole('button', { name: 'Delete outfit', exact: true })
    .click();
  await expect(
    page.getByText('Save combinations you like, then wear them any day.'),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeFocused();
  await expect(
    page.getByText('Deleted Blue and navy.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('0 saved outfits', { exact: true }),
  ).toBeVisible();
  await scan(page);
});

test('outfits go into collections and the filter shows those in every chosen one', async ({
  page,
}) => {
  await openOutfits(page);
  await expect(page.getByRole('group', { name: 'Filter outfits' })).toHaveCount(
    0,
  );

  await chooseOutfitAction(page, 'Blue and navy', 'Edit');
  let dialog = page.getByRole('dialog', { name: 'Edit Blue and navy' });
  const newCollection = dialog.getByRole('textbox', { name: 'New collection' });
  await newCollection.fill('Work');
  await newCollection.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'Work', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // A name typed but not added still goes with the outfit.
  await newCollection.fill('Summer');
  await scan(page);
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Summer · Work', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Create outfit' }).click();
  dialog = page.getByRole('dialog', { name: 'Create outfit' });
  await dialog.getByRole('textbox', { name: 'Outfit name' }).fill('Weekend');
  await dialog.getByRole('button', { name: 'Summer', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'New collection' }).fill('weekend');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await emptySlot(dialog, 'top').click();
  await page
    .getByRole('dialog', { name: 'Choose top' })
    .getByRole('button', { name: whiteShirt })
    .click();
  await emptySlot(dialog, 'bottom').click();
  await page
    .getByRole('dialog', { name: 'Choose bottom' })
    .getByRole('button', { name: chinos })
    .click();
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);

  const filter = page.getByRole('group', { name: 'Filter outfits' });
  const work = filter.getByRole('button', { name: 'Work, 1 outfit' });
  await work.click();
  await expect(work).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('1 of 2 saved outfits', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Weekend' })).toHaveCount(0);
  await scan(page);

  await filter.getByRole('button', { name: 'weekend, 1 outfit' }).click();
  const empty = page.getByText('No saved outfit is in Work and weekend.');
  await expect(empty).toBeVisible();
  await empty.getByRole('button', { name: 'Show all' }).click();
  await expect(
    page.getByText('2 saved outfits', { exact: true }),
  ).toBeVisible();

  const summer = filter.getByRole('button', { name: 'Summer, 2 outfits' });
  await summer.click();
  await page.reload();
  await expect(summer).toHaveAttribute('aria-pressed', 'true');
});

test('favourites are marked with a heart and filtered alone or with collections', async ({
  page,
}) => {
  await openOutfits(page);
  const filter = page.getByRole('group', { name: 'Filter outfits' });
  await expect(filter).toHaveCount(0);
  const blue = page.getByRole('button', { name: 'Favourite Blue and navy' });
  await expect(blue).toHaveAttribute('aria-pressed', 'false');
  await blue.click();
  await expect(blue).toHaveAttribute('aria-pressed', 'true');
  await expect(blue).toBeFocused();
  await expect(
    page.getByText('Added Blue and navy to favourites.', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Edit collections' }),
  ).toHaveCount(0);
  await scan(page);

  // A new outfit starts as a favourite under the favourites filter.
  await filter.getByRole('button', { name: 'Favourites, 1 outfit' }).click();
  await page.getByRole('button', { name: 'Create outfit' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create outfit' });
  await dialog.getByRole('textbox', { name: 'Outfit name' }).fill('Weekend');
  await dialog.getByRole('textbox', { name: 'New collection' }).fill('Weekend');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await emptySlot(dialog, 'top').click();
  await page
    .getByRole('dialog', { name: 'Choose top' })
    .getByRole('button', { name: whiteShirt })
    .click();
  await emptySlot(dialog, 'bottom').click();
  await page
    .getByRole('dialog', { name: 'Choose bottom' })
    .getByRole('button', { name: chinos })
    .click();
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const weekend = page.getByRole('button', {
    name: 'Favourite Weekend',
    exact: true,
  });
  await expect(weekend).toHaveAttribute('aria-pressed', 'true');

  await filter.getByRole('button', { name: 'Weekend, 1 outfit' }).click();
  await page.reload();
  await expect(
    filter.getByRole('button', { name: 'Favourites, 2 outfits' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByText('1 of 2 saved outfits', { exact: true }),
  ).toBeVisible();
  await scan(page);

  // Unmarking an outfit under the filter removes the card that held focus.
  await weekend.click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeFocused();
  await expect(
    page.getByText('Removed Weekend from favourites.', { exact: true }),
  ).toBeVisible();
  const empty = page.getByText('No favourite is in Weekend.');
  await expect(empty).toBeVisible();
  await scan(page);
  await empty.getByRole('button', { name: 'Show all' }).click();
  await expect(
    page.getByText('2 saved outfits', { exact: true }),
  ).toBeVisible();

  // Without favourites left, the filter lets go of them, and marking one
  // later does not narrow the list.
  await filter.getByRole('button', { name: 'Favourites, 1 outfit' }).click();
  await blue.click();
  await expect(blue).toHaveAttribute('aria-pressed', 'false');
  await expect(blue).toBeFocused();
  await expect(
    filter.getByRole('button', { name: 'Favourites', exact: false }),
  ).toHaveCount(0);
  await blue.click();
  await expect(
    filter.getByRole('button', { name: 'Favourites, 1 outfit' }),
  ).toHaveAttribute('aria-pressed', 'false');
  await expect(
    page.getByText('2 saved outfits', { exact: true }),
  ).toBeVisible();

  // Deleting the last favourite also drops favourites from the address.
  await filter.getByRole('button', { name: 'Favourites, 1 outfit' }).click();
  await chooseOutfitAction(page, 'Blue and navy', 'Delete');
  await page.getByRole('button', { name: 'Delete outfit' }).click();
  await expect(page).toHaveURL(outfitsPath);
});

test('collections are renamed, merged and deleted while their outfits stay', async ({
  page,
}) => {
  await openOutfits(page);
  await chooseOutfitAction(page, 'Blue and navy', 'Edit');
  const outfitDialog = page.getByRole('dialog', { name: 'Edit Blue and navy' });
  const newCollection = outfitDialog.getByRole('textbox', {
    name: 'New collection',
  });
  for (const name of ['Work', 'Summer']) {
    await newCollection.fill(name);
    await newCollection.press('Enter');
  }
  await outfitDialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  const filter = page.getByRole('group', { name: 'Filter outfits' });
  await filter.getByRole('button', { name: 'Summer, 1 outfit' }).click();

  await page.getByRole('button', { name: 'Edit collections' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit collections' });
  await scan(page);
  const rename = dialog.getByRole('textbox', { name: 'Name of Summer' });
  await rename.fill('work');
  await rename.press('Enter');
  const status = dialog.getByRole('status');
  await expect(status).toHaveText('Renamed Summer to Work.');
  await expect(status).toBeFocused();
  await expect(dialog.getByRole('textbox')).toHaveCount(1);
  await expect(
    filter.getByRole('button', { name: 'Work, 1 outfit' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await dialog.getByRole('button', { name: 'Delete Work' }).click();
  await dialog.getByRole('button', { name: 'Remove from 1 outfit' }).click();
  await expect(status).toHaveText('Deleted Work. Its outfits stay.');
  await expect(dialog.getByText('No collections left.')).toBeVisible();
  await scan(page);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(filter).toHaveCount(0);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeFocused();
  await expect(page.getByText('1 saved outfit', { exact: true })).toBeVisible();
});

test('saving an outfit from an older tab is refused and offers a reload', async ({
  page,
  context,
}) => {
  await openOutfits(page);
  await chooseOutfitAction(page, 'Blue and navy', 'Edit');
  const older = page.getByRole('dialog', { name: 'Edit Blue and navy' });

  const newerTab = await context.newPage();
  await newerTab.goto('/outfits');
  await chooseOutfitAction(newerTab, 'Blue and navy', 'Edit');
  const newer = newerTab.getByRole('dialog', { name: 'Edit Blue and navy' });
  await newer.getByRole('textbox', { name: 'Outfit name' }).fill('Office');
  await newer.getByRole('button', { name: 'Save outfit', exact: true }).click();
  await expect(newer).toHaveCount(0);

  await older.getByRole('button', { name: 'Save outfit', exact: true }).click();
  await expect(older.getByRole('alert')).toContainText(
    'A newer version of this was saved in another tab',
  );
  await expect(older.getByRole('alert')).toBeInViewport();
  await scan(page);
  await older.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { name: 'Office' })).toBeVisible();
});
