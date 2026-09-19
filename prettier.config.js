/** @type {import("prettier").Config} */
const config = {
  useTabs: false,
  tabWidth: 2,
  singleQuote: true,
  trailingComma: 'none',
  printWidth: 100,
  // Line endings follow the checkout. Git stores LF either way; a Windows working copy with
  // `core.autocrlf` has CRLF, and the default ('lf') would flag every file there.
  endOfLine: 'auto',
  plugins: ['prettier-plugin-svelte', 'prettier-plugin-tailwindcss'],
  overrides: [{ files: '*.svelte', options: { parser: 'svelte' } }],
  tailwindStylesheet: './src/routes/layout.css'
};

export default config;
