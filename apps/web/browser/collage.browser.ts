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

const anySource = /./u;

// Outfit collages come from the suite's stand-in for OpenAI, which knows the
// journey by the photos of its own wardrobe. A held picture takes one of the
// app's two collage slots, so these journeys run one at a time.

const pictured = 'Blue and navy: Blue Oxford shirt';
const making = 'Making the picture. This takes about a minute.';

type SharedFile = {
  readonly name: string;
  readonly type: string;
  readonly title: string;
};

test.describe.configure({ mode: 'serial' });

/** Signs in to a wardrobe with three saved outfits and opens Outfits. */
const openOutfits = async (
  page: playwright.Page,
  journey: string,
  answers: ImageAnswers,
) => {
  await imagesWill(page, journey, answers);
  await signInTo(page, 'collages', { journey });
  await mainTab(page, 'Outfits').click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Outfits' }),
  ).toBeVisible();
  return page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Blue and navy' }),
  });
};

const shareDialog = async (page: playwright.Page) => {
  const more = page.getByRole('button', {
    name: 'More actions for Blue and navy',
    exact: true,
  });
  await more.click();
  await page.getByRole('menuitem', { name: 'Share as picture' }).click();
  return { more, dialog: page.getByRole('dialog') };
};

test('collages name the outfit and only the pieces they show', async ({
  page,
  journey,
}) => {
  const outfit = await openOutfits(page, journey, ['hold']);
  // The chinos have no photo, so the picture leaves them out.
  await expect(outfit.getByRole('img', { name: pictured })).toBeVisible();
  await expect(outfit.getByRole('status')).toHaveText(making);
  const status = (name: string) =>
    page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name }) })
      .getByRole('status');
  await expect(status('Plain')).toHaveText(
    'No picture, because none of these pieces has a photo.',
  );
  await expect(status('Given away')).toHaveText(
    'No picture, because these pieces have left the wardrobe.',
  );
  await page.getByRole('button', { name: 'More actions for Plain' }).click();
  await expect(
    page.getByRole('menuitem', { name: 'Share as picture' }),
  ).toBeDisabled();
  await page.keyboard.press('Escape');
  await scan(page);

  await imagesWill(page, journey, []);
  await expect(outfit.locator(`img[alt="${pictured}"]`)).toHaveAttribute(
    'src',
    anySource,
  );
  await expect(outfit.getByRole('status')).toHaveCount(0);
  const prompts = await imagePromptsOf(page, journey);
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('Blue Oxford shirt');
  expect(prompts[0]).not.toContain('Navy chinos');
});

test('a failed picture can be made again', async ({ page, journey }) => {
  const outfit = await openOutfits(page, journey, ['fail', 'hold']);
  await expect(outfit.getByRole('status')).toHaveText(
    'Rota could not make this picture.',
  );
  await scan(page);
  await outfit.getByRole('button', { name: 'Try again' }).click();
  await expect(outfit.getByRole('status')).toHaveText(making);
  await imagesWill(page, journey, []);
  await expect(outfit.locator(`img[alt="${pictured}"]`)).toHaveAttribute(
    'src',
    anySource,
  );
  expect(await imagePromptsOf(page, journey)).toHaveLength(2);
});

test('a picture still being made offers nothing to share yet', async ({
  page,
  journey,
}) => {
  await openOutfits(page, journey, ['hold']);
  const { dialog } = await shareDialog(page);
  await expect(
    dialog.getByRole('status').filter({ hasText: 'Making the picture.' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'Download picture' }),
  ).toHaveCount(0);
  await scan(page);
});

test('where the browser cannot share files, the outfit downloads as a 4:5 picture', async ({
  page,
  journey,
}) => {
  await page.addInitScript(() => {
    Object.assign(navigator, { canShare: undefined });
  });
  const outfit = await openOutfits(page, journey, []);
  await expect(outfit.locator(`img[alt="${pictured}"]`)).toHaveAttribute(
    'src',
    anySource,
  );
  const { more, dialog } = await shareDialog(page);
  await expect(
    dialog.getByRole('heading', { name: 'Blue and navy' }),
  ).toBeFocused();
  await expect(dialog.getByRole('img', { name: pictured })).toBeVisible();
  const downloadLink = dialog.getByRole('link', { name: 'Download picture' });
  await expect(downloadLink).toHaveAttribute('download', 'blue-and-navy.png');
  await expect(
    dialog.getByRole('button', { name: 'Share picture' }),
  ).toHaveCount(0);
  await scan(page);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    downloadLink.click(),
  ]);
  expect(download.suggestedFilename()).toBe('blue-and-navy.png');
  const href = await downloadLink.getAttribute('href');
  const size = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(
      await (await fetch(url ?? '')).blob(),
    );
    return { width: bitmap.width, height: bitmap.height };
  }, href);
  expect(size.width * 5).toBe(size.height * 4);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('where the browser can share files, the picture goes to the share sheet', async ({
  page,
  journey,
}) => {
  await page.addInitScript(() => {
    const shared: Array<SharedFile> = [];
    Object.assign(globalThis, { shared });
    Object.assign(navigator, {
      canShare: (data: ShareData) => (data.files?.length ?? 0) > 0,
      share: (data: ShareData) => {
        for (const file of data.files ?? []) {
          shared.push({
            name: file.name,
            type: file.type,
            title: data.title ?? '',
          });
        }
        return Promise.resolve();
      },
    });
  });
  const outfit = await openOutfits(page, journey, []);
  await expect(outfit.locator(`img[alt="${pictured}"]`)).toHaveAttribute(
    'src',
    anySource,
  );
  const { dialog } = await shareDialog(page);
  await dialog.getByRole('button', { name: 'Share picture' }).click();
  expect(
    await page.evaluate(
      () => (globalThis as unknown as { shared: unknown }).shared,
    ),
  ).toEqual([
    { name: 'blue-and-navy.png', type: 'image/png', title: 'Blue and navy' },
  ]);
  await expect(
    dialog.getByRole('link', { name: 'Download picture' }),
  ).toBeVisible();
  await scan(page);
});
