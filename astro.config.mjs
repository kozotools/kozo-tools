import { defineConfig } from 'astro/config';
import offline from './integrations/offline.mjs';

export default defineConfig({
  output: 'static',
  trailingSlash: 'never',
  compressHTML: false,
  build: { format: 'file', inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
  integrations: [offline()],
});
