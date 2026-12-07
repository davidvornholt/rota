import type * as playwright from '@playwright/test';
import { expect, test } from '@playwright/test';
import { keyboardFocus, mainTab, scan } from './pages.ts';
import { signInTo } from './sign-in.ts';

// A garment's fields, on its own page and on the card of a garment waiting
// for review, and the dialogs the garment page opens.

const stripedLinenShirt = /^Striped linen shirt/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const whiteCottonShirt = /^White cotton shirt/u;
const warmthLabels = ['Light', 'Medium', 'Heavy'];
const formalityLabels = ['Casual', 'Smart', 'Formal'];
const lightHelp = /Little insulation/u;
const mediumHelp = /Some insulation/u;
const formalHelp = /Dressy occasion clothing/u;

/** Opens a garment's own page. */
const openGarment = async (page: playwright.Page, name: string) => {
  await signInTo(page, 'planned');
  await page.goto('/wardrobe');
  await page.getByRole('link', { name: new RegExp(`^${name}`, 'u') }).click();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(name);
  return page.getByRole('main');
};

/** Opens the wardrobe with two garments waiting for review and returns one card. */
const openReview = async (page: playwright.Page, name: string) => {
  await signInTo(page, 'review');
  await mainTab(page, 'Wardrobe').click();
  return page
    .getByRole('region', { name: 'Waiting to join' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: `Show ${name} large` }) });
};

/** Rates a garment with the pointer and the keyboard, and checks the help each rating gives. */
const rate = async (page: playwright.Page, form: playwright.Locator) => {
  const budget = form.getByRole('spinbutton', {
    name: 'Wears between washes',
  });
  await budget.fill('4');
  await expect(budget).toHaveValue('4');
  const colours = form.getByRole('group', { name: 'Colours', exact: true });
  await expect(
    colours.getByRole('button', { name: 'Remove colour 1' }),
  ).toBeDisabled();
  const picker = colours.getByLabel('Colour 1', { exact: true });
  const label = colours.getByRole('status', { name: 'Colour 1 name' });
  await picker.fill('#ff0000');
  await expect(label).toHaveText('Red');
  await expect(
    colours.getByRole('textbox', { name: 'Colour 1 name' }),
  ).toHaveCount(0);
  await colours.getByRole('button', { name: 'Add a colour' }).click();
  await expect(
    colours.getByRole('status', { name: 'Colour 2 name' }),
  ).toHaveText('Grey');
  await colours.getByRole('button', { name: 'Remove colour 1' }).click();
  await expect(
    colours.getByRole('button', { name: 'Remove colour 1' }),
  ).toBeDisabled();
  await expect(label).toHaveText('Grey');
  const warmth = form.getByRole('group', { name: 'Warmth', exact: true });
  const formality = form.getByRole('group', {
    name: 'Formality',
    exact: true,
  });
  await expect(warmth.locator('label span:visible')).toHaveText(warmthLabels);
  await expect(formality.locator('label span:visible')).toHaveText(
    formalityLabels,
  );
  await expect(warmth.getByRole('radio', { name: 'Medium' })).toBeChecked();
  await warmth.getByText('Light', { exact: true }).click();
  const light = warmth.getByRole('radio', { name: 'Light' });
  await expect(light).toBeChecked();
  await expect(light).toHaveAccessibleDescription(lightHelp);
  await expect(warmth.getByText(lightHelp)).toBeVisible();
  await light.focus();
  await page.keyboard.press('ArrowRight');
  const medium = warmth.getByRole('radio', { name: 'Medium' });
  await expect(medium).toBeFocused();
  await expect(medium).toBeChecked();
  await expect(medium).toHaveAccessibleDescription(mediumHelp);
  await expect(
    warmth
      .locator('label')
      .filter({ has: page.getByRole('radio', { name: 'Medium' }) }),
  ).toHaveCSS('outline-style', 'solid');
  await formality.getByText('Formal', { exact: true }).click();
  await expect(formality.getByRole('radio', { name: 'Formal' })).toBeChecked();
  await expect(formality.getByText(formalHelp)).toBeVisible();
  await expect(budget).toHaveValue('4');
  await scan(page);
};

/** Checks that the garment's page shows the ratings `rate` left. */
const expectRated = async (page: playwright.Page) => {
  const saved = page.getByRole('main');
  await expect(
    saved.getByRole('spinbutton', { name: 'Wears between washes' }),
  ).toHaveValue('4');
  await expect(saved.getByRole('status', { name: 'Colour 1 name' })).toHaveText(
    'Grey',
  );
  await expect(saved.getByRole('radio', { name: 'Medium' })).toBeChecked();
  await expect(saved.getByRole('radio', { name: 'Formal' })).toBeChecked();
};

test('compact garment ratings on a review card support pointer, keyboard, and accessible help', async ({
  page,
}) => {
  const card = await openReview(page, 'Striped linen shirt');
  await rate(page, card);
  await card.getByRole('button', { name: 'Add to wardrobe' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('link', { name: stripedLinenShirt }).click();
  await expectRated(page);
});

test('full garment ratings on the garment page support pointer, keyboard, and accessible help', async ({
  page,
}) => {
  await rate(page, await openGarment(page, 'Blue Oxford shirt'));
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Saved' }),
  ).toBeVisible();
  await page.reload();
  await expectRated(page);
});

test('colour groups wrap and keep the remaining values when one is removed', async ({
  page,
}) => {
  await openGarment(page, 'Blue Oxford shirt');
  const colours = page.getByRole('group', { name: 'Colours', exact: true });
  for (const hex of ['#ff0000', '#112233', '#f5f0e6', '#808000']) {
    await colours.getByRole('button', { name: 'Add a colour' }).click();
    await colours.getByRole('textbox').last().fill(hex);
  }
  await expect(
    colours.getByRole('button', { name: 'Add a colour' }),
  ).toHaveCount(0);
  await expect(colours.getByRole('status')).toHaveText([
    'Blue',
    'Red',
    'Navy',
    'Off-white',
    'Olive',
  ]);
  await colours.getByRole('button', { name: 'Remove colour 2' }).click();
  await expect(colours.getByRole('status')).toHaveText([
    'Blue',
    'Navy',
    'Off-white',
    'Olive',
  ]);
  await expect(
    colours.getByRole('button', { name: 'Add a colour' }),
  ).toBeVisible();
  const rain = page.getByRole('checkbox', { name: 'Fine in rain' });
  await rain.uncheck();
  await expect(rain).not.toBeChecked();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await scan(page);
});

test('colour icon tooltips support hover, focus, Escape, and disabled explanations', async ({
  page,
}) => {
  await openGarment(page, 'Blue Oxford shirt');
  const remove = page.getByRole('button', {
    name: 'Remove colour 1',
    exact: true,
  });
  await keyboardFocus(remove);
  await expect(remove).toHaveAccessibleDescription('Keep at least one colour');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Colour 1', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add a colour' }).click();
  await remove.hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toHaveText('Remove blue colour');
  await tooltip.hover();
  await expect(tooltip).toBeVisible();
  await keyboardFocus(remove);
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await expect(remove).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Colour 1 name' })).toHaveText(
    'Grey',
  );
  await scan(page);
});

test('the enlarged picture closes from its close icon and gives focus back', async ({
  page,
}) => {
  await openGarment(page, 'Blue Oxford shirt');
  const show = page
    .getByRole('button', { name: 'Show Blue Oxford shirt large' })
    .first();
  await show.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // Opened by a click, so nothing in the dialog should start out explained.
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText('Close');
  await scan(page);
  await page.keyboard.press('Enter');
  await expect(dialog).not.toBeVisible();
  await expect(show).toBeFocused();
});

test('deleting a garment asks first and can be called off', async ({
  page,
}) => {
  await openGarment(page, 'White cotton shirt');
  const remove = page.getByRole('button', { name: 'Delete', exact: true });
  await remove.click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(remove).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'White cotton shirt',
  );
  await remove.click();
  await scan(page);
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Wardrobe' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: whiteCottonShirt })).toHaveCount(
    0,
  );
  await page.reload();
  await expect(page.getByRole('link', { name: blueOxfordShirt })).toBeVisible();
  await expect(page.getByRole('link', { name: whiteCottonShirt })).toHaveCount(
    0,
  );
});
