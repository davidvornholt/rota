import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { chooseOutfitAction, emptySlot, mainTab, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

// Where focus goes after a collection action, the menu on each saved
// outfit's card, and outfits made from a day's plan.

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

test('focus stays on the page when a collection action removes or disables the focused control', async ({
  page,
}) => {
  await openOutfits(page);
  const heading = page.getByRole('heading', { level: 1, name: 'Outfits' });

  // Adding with the Add button empties the name, which disables the button.
  await chooseOutfitAction(page, 'Blue and navy', 'Edit');
  let dialog = page.getByRole('dialog', { name: 'Edit Blue and navy' });
  let newCollection = dialog.getByRole('textbox', { name: 'New collection' });
  await newCollection.fill('Work');
  await newCollection.press('Tab');
  await expect(
    dialog.getByRole('button', { name: 'Add', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(
    dialog.getByRole('button', { name: 'Work', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // Soft, so one run reports every place where focus falls back to the page.
  await expect.soft(newCollection).toBeFocused();
  await newCollection.fill('Summer');
  await newCollection.press('Enter');
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);

  // A second outfit keeps Work in the filter after Blue and navy leaves it.
  const filter = page.getByRole('group', { name: 'Filter outfits' });
  await filter.getByRole('button', { name: 'Work, 1 outfit' }).click();
  await page.getByRole('button', { name: 'Create outfit' }).click();
  dialog = page.getByRole('dialog', { name: 'Create outfit' });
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
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);

  // Saved out of Work, the card whose button opened the dialog is gone.
  await chooseOutfitAction(page, 'Blue and navy', 'Edit');
  dialog = page.getByRole('dialog', { name: 'Edit Blue and navy' });
  await dialog.getByRole('button', { name: 'Work', exact: true }).click();
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText('1 of 2 saved outfits', { exact: true }),
  ).toBeVisible();
  await expect.soft(heading).toBeFocused();

  // Show all removes itself, both beside the filter and when nothing matches.
  await page.getByRole('button', { name: 'Show all' }).press('Enter');
  await expect(
    page.getByText('2 saved outfits', { exact: true }),
  ).toBeVisible();
  await expect.soft(heading).toBeFocused();
  await filter.getByRole('button', { name: 'Work, 1 outfit' }).click();
  await filter.getByRole('button', { name: 'Summer, 1 outfit' }).click();
  const empty = page.getByText('No saved outfit is in Work and Summer.');
  await empty.getByRole('button', { name: 'Show all' }).press('Enter');
  await expect(empty).toHaveCount(0);
  await expect.soft(heading).toBeFocused();

  // The twelfth collection, the most an outfit can be in, disables the field.
  await page.getByRole('button', { name: 'Create outfit' }).click();
  dialog = page.getByRole('dialog', { name: 'Create outfit' });
  newCollection = dialog.getByRole('textbox', { name: 'New collection' });
  for (let trip = 1; trip <= 12; trip += 1) {
    await newCollection.fill(`Trip ${trip}`);
    await newCollection.press('Enter');
  }
  await expect(newCollection).toBeDisabled();
  await expect
    .soft(dialog.getByRole('button', { name: 'Trip 12', exact: true }))
    .toBeFocused();
});

test('the card menu opens, moves and closes from the keyboard', async ({
  page,
}) => {
  const { more, menu, action } = await openOutfits(page);
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.focus();
  await page.keyboard.press('ArrowDown');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(action('Edit')).toBeFocused();
  await scan(page);
  await page.keyboard.press('ArrowUp');
  await expect(action('Delete')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(action('Edit')).toBeFocused();
  await page.keyboard.press('End');
  await expect(action('Delete')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(action('Edit')).toBeFocused();
  // Shift+Tab goes back to the button, and closes the menu as Escape does.
  await page.keyboard.press('Shift+Tab');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(action('Edit')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  // Up opens on the last action; Tab moves on past the menu and closes it.
  await page.keyboard.press('ArrowUp');
  await expect(action('Delete')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Choose for today' }),
  ).toBeFocused();

  // A dialog opened from the menu hands focus back to the menu's button.
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(action('Edit')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Blue and navy' });
  await expect(dialog.getByText('Share as picture')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('a press outside the card menu or on its button closes it', async ({
  page,
}) => {
  const { more, menu } = await openOutfits(page);
  await more.click();
  await expect(menu).toBeVisible();
  await page.getByRole('heading', { level: 1, name: 'Outfits' }).click();
  await expect(menu).toHaveCount(0);
  await more.click();
  await expect(menu).toBeVisible();
  await more.click();
  await expect(menu).toHaveCount(0);
});

test('a double-click on a card menu action acts once', async ({ page }) => {
  // At this size the Edit dialog puts the bottom's Change button where Edit
  // was, so a second click that got through would open its piece chooser.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { more, action } = await openOutfits(page);
  await more.click();
  const box = await action('Edit').boundingBox();
  if (box === null) {
    throw new Error('Edit is not on screen.');
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.dblclick(x, y);
  const dialog = page.getByRole('dialog', { name: 'Edit Blue and navy' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  const change = dialog.getByRole('button', { name: 'Change Navy chinos' });
  // Fails when a layout change moves the button away from where Edit was,
  // rather than passing without testing anything.
  expect(
    await change.evaluate(
      (button, [pointX, pointY]) =>
        button.contains(document.elementFromPoint(pointX, pointY)),
      [x, y] as const,
    ),
  ).toBe(true);
});

test('delete from the card menu asks first, and Cancel returns to the menu button', async ({
  page,
}) => {
  const { more } = await openOutfits(page);
  await chooseOutfitAction(page, 'Blue and navy', 'Delete');
  const question = page.getByRole('group', {
    name: 'Delete this saved outfit?',
  });
  await expect(question).toBeFocused();
  await scan(page);
  await page.keyboard.press('Tab');
  await expect(
    question.getByRole('button', { name: 'Delete outfit' }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(question).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(
    page.getByRole('heading', { name: 'Blue and navy' }),
  ).toBeVisible();
});

test('saved outfits are created from a plan, chosen, edited apart from the plan and deleted explicitly', async ({
  page,
}) => {
  await signInTo(page, 'planned');
  await page.getByRole('button', { name: 'Save as a reusable outfit' }).click();
  let dialog = page.getByRole('dialog');
  await dialog
    .getByRole('textbox', { name: 'Outfit name' })
    .fill('Office favourite');
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await mainTab(page, 'Outfits').click();
  const outfit = page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Office favourite' }) });
  await outfit.getByRole('link', { name: 'Choose for today' }).click();
  await expect(page.getByText('Based on Office favourite')).toBeVisible();
  await page.getByRole('button', { name: 'Change Blue Oxford shirt' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: whiteShirt })
    .click();
  await expect(page.getByLabel('Plan saving status')).toContainText(
    'Saved for',
  );
  await mainTab(page, 'Outfits').click();
  await chooseOutfitAction(page, 'Office favourite', 'Edit');
  dialog = page.getByRole('dialog', { name: 'Edit Office favourite' });
  await expect(
    dialog.getByRole('button', { name: 'Change Blue Oxford shirt' }),
  ).toBeVisible();
  await dialog
    .getByRole('textbox', { name: 'Outfit name' })
    .fill('Office blue');
  await dialog
    .getByRole('button', { name: 'Save outfit', exact: true })
    .click();
  await expect(
    page.getByText('Saved Office blue.', { exact: true }),
  ).toBeVisible();
  await scan(page);
  await chooseOutfitAction(page, 'Office blue', 'Delete');
  await expect(
    page.getByRole('heading', { name: 'Office blue' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Delete outfit', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Office blue' })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeFocused();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Office blue' })).toHaveCount(
    0,
  );
  await expect(page.getByText('1 saved outfit', { exact: true })).toBeVisible();
});
