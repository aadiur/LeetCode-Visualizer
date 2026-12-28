# Phase 0 audit (baseline: commit 192dc90)

This records what the repository did **before** any change, checked by running it.
Current status lives in [STATUS.md](STATUS.md).

## Baseline commands

| Command | Result |
|---|---|
| `node build.js` | OK, single script block, syntax valid |
| `npm test` | 35 passed, 0 failed |
| `npm run test:dom` | Completes. It only prints observations: it has no assertions and exits 0 even after a crash |
| Extension in Chromium 1243 on a mocked `leetcode.com/problems/…` page | **Broken**: 4 of 7 engine files throw on load |
| 16 Python probes compared with CPython 3.13 | 0 of 16 matched |

## Verified architecture

```
page_template.html + engine/* --build.js--> leetcode-visualizer.html
source -> lexer -> parser -> interpreter (generators) -> engine.js (full heap snapshot on every step)
       -> computeRoles / pickVizVars -> renderer.js, driven by viz-main.js
content/: detector.js + code-extractor.js -> content.js (own panel, own copy of the step-drawing code)
```

## Confirmed bugs

1. **Extension engine never loads.** `manifest.json` loads the engine files into one shared scope and each
   declares the same top-level `const`s (`tokenize`, `PyList`, `nextId`…). Chrome throws `Identifier … has already
   been declared`, `window.PyEngine` is never set, and the panel can only say "Engine not loaded".
2. **Live editor code is never read.** The Monaco lookup uses an inline `<script>` that the content security policy
   blocks, and then reads `window.__lcvEditor` from the wrong JavaScript world. It falls back to Monaco's hidden
   textarea, which does not hold the full source.
3. **The selected testcase is never used.** `extractTestCases()` has no caller; every run used arguments invented from
   parameter names (`grid`, `nums`, …) and the in-page panel did not say so.
4. **No SPA handling.** Setup runs once at load. `leetcode.cn` is in the manifest but rejected by the URL check.
5. **Visualize button does not visualize.** It opens a panel that needs a second click.
6. **Names drive behaviour** (against spec 1.4). Any list assigned to a variable called `tree` or `root` was turned
   into a `TreeNode`, which breaks Fenwick/segment trees. Stack, queue, graph and grid cursors also used names.
7. **Python gives wrong answers silently:** integers above 2^53, all objects sharing one dict/set key, `for…else`
   ignored, `except` ignoring its type, `4/2` printing `2`, appends during iteration missed, `a += [..]` breaking
   aliases, f-string formats dropped, `defaultdict(lambda…)` returning `None`.
8. **Python rejects common solutions:** decorators (`@lru_cache`), `yield`, `heapq`, `super()`, `<<`, tuple slices.
9. **UI freeze risk.** Execution is on the UI thread and the whole heap is copied at each step.
10. The standalone popup link opens a new tab. That is allowed for the standalone tool, not for LeetCode runs.

## Feature matrix at baseline

| Spec | Feature | Status |
|---|---|---|
| 1.9 | Standalone visualizer | Working and tested |
| 4.1 | Button injected, same-tab panel | Partially implemented (panel opens, cannot execute) |
| 4.1 | Panel resize / collapse / source line / custom input | Not implemented |
| 4.2 | SPA lifecycle | Not implemented |
| 4.3 | Monaco page-world bridge | Not implemented (non-functional attempt) |
| 4.4 | Selected testcase | Not implemented |
| 4.4 | Custom input | Partially implemented (standalone: a Python call expression) |
| 4.4 | Synthetic input | Partially implemented (labelled in standalone only) |
| 4.5 | Failed testcase replay | Not implemented |
| 4.6 | Error matrix, `[LCVisualizer]` log prefix | Partially implemented |
| 5.1 | Python | Partially implemented (bugs 6-8) |
| 5.1 | C++, Java, JavaScript | Not implemented (placeholder chips) |
| 5.2 | Stable object IDs, aliasing, cycles | Working and tested |
| 5.2 | Normalized language-neutral events, deltas, checkpoints | Not implemented |
| 5.2 | Previous / Next / Pause / scrub | Partially implemented (extension only; standalone autoplays) |
| 5.3 | Arrays, grids, stacks, queues, lists, trees, graphs, maps, sets, call stack | Implemented, needs testing (name-based in places) |
| 5.3 | Generic objects | Partially implemented (standalone only) |
| 5.4 | Web Worker, cancellation | Not implemented |
| 5.4 | Step / time / recursion limits | Implemented, needs testing |
| 5.4 | History, checkpoint memory, rendered-cell limits | Partially implemented (some node caps) |

Blocked by platform limitation: LeetCode's hidden testcases are not exposed and will not be bypassed.
