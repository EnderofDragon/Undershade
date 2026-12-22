import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Applied to the built file only: the browser itself then refuses any network request.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Both licences require their text to accompany every copy, including the built file.
const licences = () => {
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8').trim();
  return `<!--\nUndershade\n\n${read('./LICENSE')}\n\nIncludes three.js (https://threejs.org)\n\n${read('./node_modules/three/LICENSE')}\n-->\n`;
};

export default defineConfig({
  plugins: [
    viteSingleFile(),
    { name: 'version', transformIndexHtml: (html) => html.replace('__VERSION__', version) },
    {
      name: 'offline-csp',
      apply: 'build',
      transformIndexHtml: (html) => ({
        html: html.replace('<head>', () => `${licences()}<head>`),
        tags: [
          {
            tag: 'meta',
            attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
            injectTo: 'head-prepend',
          },
        ],
      }),
    },
  ],
  test: { include: ['tests/unit/**/*.test.ts'] },
});
