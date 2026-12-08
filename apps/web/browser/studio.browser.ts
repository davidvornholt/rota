import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';
import { test } from './journey.ts';
import { mainTab, scan } from './pages.ts';
import {
  type ImageAnswers,
  imagePromptsOf,
  imagesWill,
  signInTo,
} from './sign-in.ts';

// Studio pictures, which come from the suite's stand-in for OpenAI. The app
// renders two studio pictures at a time and pauses them all after a busy
// answer, so these journeys run one at a time.

const stripedLinenShirtInBlue = /^Striped linen shirt in blue/u;
const showBlueOxfordShirt = /^Show Blue Oxford shirt/u;
const blueOxfordShirt = /^Blue Oxford shirt/u;
const showLarge = /^Show .* large$/u;
const tooLarge = 413;
const picturePath = new URL('./garment.png', import.meta.url).pathname;
const rendering = 'Rendering … this may take a few minutes.';
const busy = 'Image service is busy. Retrying shortly.';

test.describe.configure({ mode: 'serial' });

/** Opens a garment's own page in a wardrobe of the journey's own. */
const openGarment = async (
  page: playwright.Page,
  journey: string,
  name: string,
  answers: ImageAnswers = [],
) => {
  await imagesWill(page, journey, answers);
  await signInTo(page, 'planned', { journey });
  await page.goto('/wardrobe');
  await page.getByRole('link', { name: new RegExp(`^${name}`, 'u') }).click();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(name);
  return page.getByRole('main');
};

/** Opens the wardrobe with two garments waiting for review and returns one card. */
const openReview = async (
  page: playwright.Page,
  journey: string,
  name: string,
  answers: ImageAnswers = [],
) => {
  await imagesWill(page, journey, answers);
  await signInTo(page, 'review', { journey });
  await mainTab(page, 'Wardrobe').click();
  return page
    .getByRole('region', { name: 'Waiting to join' })
    .getByRole('listitem')
    .filter({
      // Saved edits rename the picture's button, so only the start is matched.
      has: page.getByRole('button', { name: new RegExp(`^Show ${name}`, 'u') }),
    });
};

const studioStatus = (scope: playwright.Locator, text: string) =>
  scope.getByRole('status').filter({ hasText: text });

for (const imageChoice of ['automatic', 'original'] as const) {
  test(`a finished render keeps the review's edits and ${imageChoice} picture choice`, async ({
    page,
    journey,
  }) => {
    const card = await openReview(page, journey, 'Striped linen shirt', [
      'hold',
    ]);
    const name = card.getByRole('textbox', { name: 'Name', exact: true });
    await name.fill('Striped linen shirt in blue');
    const warmth = card.getByRole('group', { name: 'Warmth', exact: true });
    await warmth.getByText('Heavy', { exact: true }).click();
    if (imageChoice === 'original') {
      // The photo is chosen already; a click on it is still a choice.
      await card.getByRole('radio', { name: 'Photo', exact: true }).click();
    }
    await card.getByRole('button', { name: 'Generate studio image' }).click();
    await expect(studioStatus(card, rendering)).toBeVisible();
    await expect(
      card.getByRole('radio', { name: 'Studio · rendering …' }),
    ).toBeDisabled();
    // The fields wait for the picture.
    await expect(name).toBeDisabled();

    await imagesWill(page, journey, []);
    const studio = card.getByRole('radio', { name: 'Studio', exact: true });
    await expect(studio).toBeEnabled();
    await expect(name).toHaveValue('Striped linen shirt in blue');
    await expect(
      warmth.getByRole('radio', { name: 'Heavy', exact: true }),
    ).toBeChecked();
    const selected = imageChoice === 'original' ? 'Photo' : 'Studio';
    await expect(
      card.getByRole('radio', { name: selected, exact: true }),
    ).toBeChecked();

    await card.getByRole('button', { name: 'Add to wardrobe' }).click();
    await expect(card).toHaveCount(0);
    await page.getByRole('link', { name: stripedLinenShirtInBlue }).click();
    await expect(page.getByRole('radio', { name: 'Heavy' })).toBeChecked();
    // The page shows the chosen picture and offers the other.
    await expect(
      page.getByRole('button', {
        name:
          imageChoice === 'original'
            ? 'Show the studio picture'
            : 'Show the photo instead',
      }),
    ).toBeVisible();
  });
}

/**
 * Makes a first studio picture, then asks for a new one with a new colour and
 * instructions while the journey's image service is busy and then holding,
 * lets it fail, and asks again until the new picture replaces the first. The
 * unsaved name must survive every step.
 */
const rerender = async (
  page: playwright.Page,
  journey: string,
  scope: playwright.Locator,
  corrected: string,
) => {
  const updated = scope.getByText('Studio picture updated.', { exact: true });
  const regenerate = scope.getByRole('button', {
    name: 'Regenerate studio image',
  });
  await scope.getByRole('button', { name: 'Generate studio image' }).click();
  await expect(updated).toBeVisible();
  await expect(regenerate).toBeEnabled();
  const shown = scope
    .getByRole('button', { name: showLarge })
    .first()
    .locator('img');
  const firstPicture = await shown.getAttribute('src');
  expect(firstPicture).toBeTruthy();

  await imagesWill(page, journey, ['busy', 'hold']);
  const name = scope.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill(corrected);
  const colour = scope.getByLabel('Colour 1', { exact: true });
  const colourName = scope.getByRole('status', { name: 'Colour 1 name' });
  await colour.fill('#112233');
  await expect(colourName).toHaveText('Navy');
  await scope
    .getByRole('textbox', { name: 'Image instructions, optional' })
    .fill('Keep the white buttons.');
  await regenerate.click();
  // The first answer is a busy service, so the app waits and asks again.
  await expect(studioStatus(scope, busy)).toBeVisible();
  await expect(regenerate).toBeDisabled();
  await expect(colour).toBeDisabled();
  await expect(name).toHaveValue(corrected);
  await scan(page);
  await expect(studioStatus(scope, rendering)).toBeVisible();
  // The app shows the render before its request reaches the stand-in.
  await expect.poll(() => imagePromptsOf(page, journey)).toHaveLength(3);
  const [, , prompt] = await imagePromptsOf(page, journey);
  expect(prompt).toContain('#112233');
  expect(prompt).toContain('Keep the white buttons.');

  await imagesWill(page, journey, ['fail']);
  await expect(scope.getByText('The studio render failed')).toBeVisible();
  await expect(regenerate).toBeEnabled();
  await expect(colourName).toHaveText('Navy');
  await scan(page);

  await imagesWill(page, journey, ['hold']);
  await regenerate.click();
  await expect(regenerate).toBeDisabled();
  await imagesWill(page, journey, []);
  await expect(updated).toBeVisible();
  await expect(regenerate).toBeEnabled();
  await expect(shown).not.toHaveAttribute('src', firstPicture ?? '');
  await expect(colourName).toHaveText('Navy');
  await expect(name).toHaveValue(corrected);
  await scan(page);
  return name;
};

test('a rerender on a review card uses the current colours and instructions and recovers from failure', async ({
  page,
  journey,
}) => {
  const card = await openReview(page, journey, 'Striped linen shirt');
  await rerender(page, journey, card, 'Striped linen shirt in blue');
  // Nobody chose a picture yet, so the new studio picture is the choice.
  await expect(
    card.getByRole('radio', { name: 'Studio', exact: true }),
  ).toBeChecked();
});

test('a rerender on the garment page uses the current colours and instructions, recovers from failure, and switches pictures', async ({
  page,
  journey,
}) => {
  const main = await openGarment(page, journey, 'Blue Oxford shirt');
  const name = await rerender(
    page,
    journey,
    main,
    'Blue Oxford shirt, pressed',
  );
  // Switching the picture leaves the unsaved name alone.
  await name.fill('Blue Oxford shirt, pressed twice');
  await page.getByRole('button', { name: 'Show the photo instead' }).click();
  await expect(
    page.getByRole('button', { name: 'Show the studio picture' }),
  ).toBeVisible();
  await expect(name).toHaveValue('Blue Oxford shirt, pressed twice');
});

test('the garment page replaces the photo, keeps edits, and recovers from a refusal', async ({
  page,
  journey,
}) => {
  await openGarment(page, journey, 'Blue Oxford shirt', ['hold']);
  const retake = page.getByRole('button', { name: 'Retake the photo' });
  const choose = page.getByRole('button', { name: 'Choose a picture' });
  await page.getByRole('button', { name: 'Generate studio image' }).click();
  await expect(retake).toBeDisabled();
  await expect(choose).toBeDisabled();
  await imagesWill(page, journey, []);
  await expect(page.getByText('Studio picture updated.')).toBeVisible();
  await expect(retake).toBeEnabled();
  await expect(choose).toBeEnabled();

  const shown = page
    .getByRole('button', { name: showBlueOxfordShirt })
    .first()
    .locator('img');
  await page.getByRole('button', { name: 'Show the photo instead' }).click();
  await expect(
    page.getByRole('button', { name: 'Show the studio picture' }),
  ).toBeVisible();
  const oldPhoto = (await shown.getAttribute('src')) ?? '';
  const name = page.getByRole('textbox', { name: 'Name', exact: true });
  await name.fill('Blue Oxford shirt, pressed');
  let refuse = true;
  await page.route('**/api/garments/*/photo', async (route) => {
    if (refuse) {
      refuse = false;
      await route.fulfill({
        status: tooLarge,
        body: 'That photo is too large.',
        contentType: 'text/plain; charset=utf-8',
      });
    } else {
      await route.continue();
    }
  });
  const picker = page.locator('input[aria-label="Choose a picture"]');
  await picker.setInputFiles(picturePath);
  await expect(page.getByText('That photo is too large.')).toBeVisible();
  await expect(choose).toBeEnabled();
  await expect(name).toHaveValue('Blue Oxford shirt, pressed');
  await scan(page);
  await picker.setInputFiles(picturePath);
  await expect(
    page.getByRole('status').filter({ hasText: 'Photo replaced.' }),
  ).toContainText('regenerate it below');
  await expect(page.getByText('That photo is too large.')).toHaveCount(0);
  await expect(name).toHaveValue('Blue Oxford shirt, pressed');
  await scan(page);
  // The page shows the new photo.
  await expect(shown).not.toHaveAttribute('src', oldPhoto);
});

test('a studio picture waits for a free slot and cannot be asked for twice', async ({
  page,
  journey,
}) => {
  const first = await openReview(page, journey, 'Striped linen shirt', [
    'hold',
    'hold',
  ]);
  const second = page
    .getByRole('region', { name: 'Waiting to join' })
    .getByRole('listitem')
    .filter({
      has: page.getByRole('button', { name: 'Show Olive field jacket large' }),
    });
  for (const card of [first, second]) {
    await card.getByRole('button', { name: 'Generate studio image' }).click();
    await expect(studioStatus(card, rendering)).toBeVisible();
  }
  // The wardrobe page checks on its renders every few seconds, and a check
  // can swallow a click on a link, so the test follows the link's address.
  const shirt = page.getByRole('link', { name: blueOxfordShirt });
  await page.goto((await shirt.getAttribute('href')) ?? '');
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(
    'Blue Oxford shirt',
  );
  const generate = page.getByRole('button', { name: 'Generate studio image' });
  await generate.click();
  await expect(
    studioStatus(
      page.getByRole('main'),
      'Waiting for a free image slot. Your picture will start automatically.',
    ),
  ).toBeVisible();
  await expect(generate).toBeDisabled();
  await expect(
    page.getByRole('textbox', { name: 'Image instructions, optional' }),
  ).toBeDisabled();
  await scan(page);
  await imagesWill(page, journey, []);
  await expect(
    page.getByRole('button', { name: 'Regenerate studio image' }),
  ).toBeEnabled();
  expect(await imagePromptsOf(page, journey)).toHaveLength(3);
});
