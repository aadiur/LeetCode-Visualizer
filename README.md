# LeetCode Visualizer

Watch your LeetCode solution run. It executes Python, C++, Java and JavaScript step by step in the
browser and draws the arrays, grids, lists, trees, graphs, heaps, maps and calls as they change.
There is no backend: your code is not sent anywhere.

![The landing page, with Number of Islands running in the player](docs/images/visualizer.png)

- **Standalone page**: open `leetcode-visualizer.html`. It is one file and works offline.
- **Chrome extension**: adds a `🎨 Visualize Execution` button to LeetCode and opens the player in the same tab.
- **Landing page**: `index.html`, ready for GitHub Pages.

What is tested and what is not is listed in [docs/STATUS.md](docs/STATUS.md). In short: the extension is
tested in Chromium with the real Monaco editor on a stand-in page, not yet on leetcode.com itself.

## Install the extension

1. Download or clone this repository. No build step is needed.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Press **Load unpacked** and choose the folder that contains `manifest.json`.
4. Open a LeetCode problem, or reload one that is already open.

After changing or updating the files, press the reload arrow on the extension's card, then reload the LeetCode tab.

It needs Chrome 111 or later and asks for no permissions beyond running on leetcode.com and leetcode.cn.

## Use it on LeetCode

1. Write your code and select a testcase.
2. Press **🎨 Visualize Execution**, next to Submit.
3. Step with the buttons, the slider or the arrow keys. Space plays and pauses.

The panel always says where its input came from:

| Label | Meaning |
|---|---|
| LeetCode testcase | The case selected on the page. Selecting another one updates the panel |
| Failed LeetCode testcase | The input LeetCode shows for a failed run or submission |
| Custom input | What you typed in the panel |
| Generated example | Made from the function's parameters, only when you ask for it |

After a failed run or submission, **Visualize Failed Testcase** replays your current code on that input, shows
the expected output and LeetCode's output, and says whether the failure also happens here. If LeetCode hides
the input, you can paste it. The extension only reads what the page shows. It cannot see hidden testcases.

If something cannot be read, the panel says `Could not read LeetCode editor.` or
`Could not read the selected LeetCode testcase.` and nothing is run. Details are in the page's console
under `[LCVisualizer]`.

### Check it by hand

On [Number of Islands](https://leetcode.com/problems/number-of-islands/), with a working solution:

1. The button appears once, next to Submit. Press it with Case 1 selected: the result is `1` and no tab opens.
2. Select Case 2: the panel updates and the result is `3`.
3. Edit the code without saving and press the button again: the panel runs the edited code.
4. Break the solution and press Run: a red button appears and replays the failed case.
5. Go to another problem from the list: the panel closes, and the button appears once on the new problem.

## Input format

One value per line, as LeetCode shows it. `nums = [2,7], target = 9` also works. `ListNode`, `TreeNode` and
graph `Node` parameters are built from LeetCode's array notation. Design problems take the two lines of
operations and arguments. A program with its own `main`, or plain statements, runs without input.

## Languages

Each language has its own parser and runtime, written for this project, that cover what LeetCode solutions use.
They are subsets. Main gaps:

| Language | Not supported |
|---|---|
| Python | async code, third-party packages, recursion deeper than about 300 calls |
| C++ | threads, `goto`, function pointers, user namespaces |
| Java | threads, reflection, files. `==` on strings compares text |
| JavaScript | async code, generators, `Proxy`, `Date`, `require` |

Runs stop at 10,000 steps, 6 seconds, 400 nested calls, or a memory limit. The steps recorded up to that point stay available.

## How it works

```
code + input ──> worker ──> language engine ──> events + deltas + checkpoints ──> player
                            python.js  + interpreter.js                          detector.js  what is this structure?
                            lang-cpp.js  ┐                                       renderer.js  step -> blocks -> elements
                            lang-java.js ├ clike-*.js                            view.js      playback, stack, variables
                            lang-js.js   ┘
```

- Every engine records the same events and the same heap model, with an id for each object, so aliases and
  cycles are kept. Steps are stored as changes, with full checkpoints for fast seeking.
- A structure is recognised from how it is linked and used: a list you push and pop is a stack, objects joined
  by one reference form a list. Variable names and problem titles are not used.
- On LeetCode, `content/bridge.js` runs in the page's world and only answers what is in the editor.
  `content/adapter.js` holds everything that depends on LeetCode's page. The panel is an extension page, and
  the web page cannot send it messages.

| Path | Contents |
|---|---|
| `engine/` | Languages, trace, detection, drawing, player |
| `content/`, `panel.html`, `popup.html`, `manifest.json` | The extension |
| `index.html`, `site/` | Landing page |
| `page_template.html`, `build.js` | Source and build of `leetcode-visualizer.html` |
| `tests/` | See below |

## Develop

Node 18 or later. There are no dependencies.

```bash
npm test
```

| Command | What it does |
|---|---|
| `npm run build` | Rebuilds `leetcode-visualizer.html`. Never edit that file by hand |
| `npm test` | Python suite, programs compared with real compilers, LeetCode problems in four languages, drawing |
| `npm run test:page` | Standalone and landing pages in Chromium (needs `playwright`) |
| `npm run test:extension` | The extension in Chromium (needs `playwright` and `monaco-editor@0.52.2`) |
| `npm run pack` | Copies only the extension's files to `dist/` |

See [CONTRIBUTING.md](CONTRIBUTING.md). Licensed under [MIT](LICENSE). The fonts in `site/fonts` are under the
SIL Open Font License. Not affiliated with LeetCode.
