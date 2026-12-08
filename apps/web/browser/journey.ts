import { test as base } from '@playwright/test';
import { imagesWill, journeyToken } from './sign-in.ts';

/**
 * Playwright's test with a journey token of its own, which ties the stand-in
 * for OpenAI's answers to the test's wardrobe; see fake-openai.ts. When the
 * test ends, the stand-in answers whatever the test still holds, so no later
 * test waits behind it for one of the app's image slots.
 */
export const test = base.extend<{ readonly journey: string }>({
  journey: async ({ page }, use) => {
    const token = journeyToken();
    await use(token);
    await imagesWill(page, token, []);
  },
});
