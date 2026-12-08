import { createBrowserTestConfig } from '@davidvornholt/browser-testing/playwright-config';
import { appOrigin } from './browser/addresses.ts';

export default createBrowserTestConfig({
  baseUrl: appOrigin,
  webServerCommand: 'bun --env-file=.env.local browser/serve.ts',
});
