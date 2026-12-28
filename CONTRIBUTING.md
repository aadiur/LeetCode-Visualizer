# Contributing

Thanks for helping. The [README](README.md) explains the layout, and [docs/STATUS.md](docs/STATUS.md) lists what is covered.

## Making a change

1. Edit the sources in `engine/`, `content/`, `site/` or `page_template.html`. Never edit `leetcode-visualizer.html`: run `npm run build`.
2. Add a test that fails without your change.
   - Language behaviour: add a program to `tests/programs/<language>/` and record what the real compiler prints with `node tests/record_expected.js <language>`.
   - LeetCode-style input and output: `tests/testcases_test.js`.
   - What is drawn: `tests/dom_smoke_test.js`.
   - The extension: `tests/extension_e2e.js`, with the page it runs on in `tests/fixtures/`.
3. Run `npm test`, and the browser tests if you touched the interface or the extension.

## Rules the project holds to

- **Nothing per problem.** No problem titles, function names or variable names in the engine or the drawing code.
- **Never invent input.** If a testcase cannot be read, say so. Generated examples are labelled.
- **No silent failures.** An unsupported feature stops the run with a message. It is never skipped.
- **LeetCode's page structure stays in `content/adapter.js`.**
- **No runtime dependencies and no backend.**
- An engine file is an IIFE that exports through `module.exports` in Node and one global in the browser. A new one goes into `build.js`, `engine/worker.js`, `panel.html` and `index.html`.

## Reporting a wrong picture or result

Open an issue with the language, the exact code, the input, and what you expected. A short snippet is enough, and it usually becomes the regression test.
