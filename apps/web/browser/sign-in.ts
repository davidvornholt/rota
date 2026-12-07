import type * as playwright from '@playwright/test';
import { expect } from '@playwright/test';
import { controlOrigin } from './addresses.ts';
import type { Scenario, SeededWardrobe } from './seed.ts';

/**
 * Seeds a wardrobe of the scenario's kind for a new family member, named Alex
 * unless named otherwise, who hasn't joined yet.
 */
export const seedWardrobe = async (
  page: playwright.Page,
  scenario: Scenario,
  options: { readonly name?: string; readonly journey?: string } = {},
): Promise<SeededWardrobe> => {
  const seeded = await page.request.post(`${controlOrigin}/wardrobes`, {
    data: { scenario, ...options },
  });
  expect(seeded.ok()).toBe(true);
  return (await seeded.json()) as SeededWardrobe;
};

/**
 * Seeds a wardrobe of the scenario's kind for a new family member and signs
 * in as them through the app's own invitation page, with a passkey saved on a
 * virtual authenticator.
 */
export const signInTo = async (
  page: playwright.Page,
  scenario: Scenario,
  options: { readonly name?: string; readonly journey?: string } = {},
): Promise<SeededWardrobe> => {
  const wardrobe = await seedWardrobe(page, scenario, options);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await page.goto('/join');
  await page.getByLabel('Invitation or recovery code').fill(wardrobe.code);
  await page
    .getByRole('button', { name: 'Save a passkey', exact: true })
    .click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return wardrobe;
};

/** Makes the stand-in for Claude answer, hold or fail the wardrobe's outfit requests. */
export const claudeWill = async (
  page: playwright.Page,
  memberId: string,
  mode: 'answer' | 'hold' | 'fail',
) => {
  const set = await page.request.post(`${controlOrigin}/claude/${memberId}`, {
    data: { mode },
  });
  expect(set.ok()).toBe(true);
};

/** How many outfits the wardrobe has asked the stand-in for Claude for. */
export const claudeCalls = async (page: playwright.Page, memberId: string) => {
  const read = await page.request.get(`${controlOrigin}/claude/${memberId}`);
  return ((await read.json()) as { readonly calls: number }).calls;
};

/**
 * Makes the signed-in member an administrator. An administrator can't redeem
 * an invitation, so this follows the sign-in.
 */
export const becomeAdmin = async (page: playwright.Page, memberId: string) => {
  const promoted = await page.request.post(
    `${controlOrigin}/admins/${memberId}`,
  );
  expect(promoted.ok()).toBe(true);
};

/** A token that ties image requests to one journey; see fake-openai.ts. */
export const journeyToken = () => `journey-${crypto.randomUUID().slice(0, 8)}`;

export type ImageAnswers = ReadonlyArray<'picture' | 'hold' | 'fail' | 'busy'>;

/**
 * Plans how the stand-in for OpenAI answers the journey's next image
 * requests; held requests go on with the new plan.
 */
export const imagesWill = async (
  page: playwright.Page,
  token: string,
  answers: ImageAnswers,
) => {
  const planned = await page.request.post(`${controlOrigin}/images/${token}`, {
    data: { answers },
  });
  expect(planned.ok()).toBe(true);
};

/** The prompts of the image requests the journey has sent. */
export const imagePromptsOf = async (page: playwright.Page, token: string) => {
  const read = await page.request.get(`${controlOrigin}/images/${token}`);
  return ((await read.json()) as { readonly prompts: ReadonlyArray<string> })
    .prompts;
};
