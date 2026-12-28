# Feature status

What was there before is in [PHASE0_AUDIT.md](PHASE0_AUDIT.md). Labels are those of the specification.
"Working and tested" means an automated test runs it. The extension tests use Chromium with the real
Monaco editor on a stand-in LeetCode page (`tests/fixtures/leetcode_mock.html`).
**The extension has not been run on leetcode.com itself**, so everything that depends on LeetCode's
current page structure is "Implemented, needs testing" there.

| Spec | Feature | Status | Checked by |
|---|---|---|---|
| 1 | Runs real code on real input, never a silent substitute | Working and tested | testcases, extension |
| 4.1 | One `🎨 Visualize Execution` button, busy and error states | Working and tested on the stand-in page | extension |
| 4.1 | Panel in the same tab: resize, collapse, close, change side | Working and tested on the stand-in page | extension |
| 4.2 | In-page navigation: no stale state, no duplicates | Working and tested on the stand-in page | extension |
| 4.3 | Monaco page-world bridge: live code and language, several editors | Working and tested on the stand-in page | extension |
| 4.3 | CodeMirror fallback for small screens | Implemented, needs testing | |
| 4.4 | Selected testcase: Case 1/2, edited, several parameters, nested, escaped, empty | Working and tested on the stand-in page | extension |
| 4.4 | Custom input, generated example, visible labels | Working and tested | page, extension |
| 4.5 | Failed testcase replay, selector, expected and actual output, reproduced or not | Working and tested on the stand-in page | extension |
| 4.5 | Hidden failing input: said so, manual paste | Working and tested on the stand-in page | extension |
| 4.5 | Reading hidden testcases | Blocked by platform limitation (never attempted) | |
| 4.x | All extension features on the live leetcode.com | Implemented, needs testing | manual steps in the README |
| 4.x | leetcode.cn (Chinese labels) | Implemented, needs testing | |
| 4.6 | Error matrix with line and column, `[LCVisualizer]` logs | Working and tested | testcases, extension |
| 5.1 | Python, C++, Java, JavaScript execution | Working and tested, subset below | programs, testcases |
| 5.2 | Shared events, stable object ids, deltas, checkpoints | Working and tested | suite, programs (`verify`) |
| 5.2 | Next, previous, play, pause, restart, scrub, step list | Working and tested | page, extension |
| 5.3 | Arrays, grids, stacks, queues, lists, trees, graphs, maps, sets, call stack, objects | Working and tested | dom, all four languages |
| 5.3 | Number of Islands: output 1, grid and recursion in step | Working and tested | extension, testcases |
| 5.4 | Web Worker, cancelling, hard termination | Working and tested | page |
| 5.4 | Limits on steps, time, depth, cells, history, drawn elements | Working and tested | testcases, dom |
| 5.4 | Only changed blocks are redrawn | Working and tested | page |
| | Landing page | Working and tested | page |

## Language subsets

Programs in `tests/programs` print exactly what python3, g++, java and node print for the same source.
Unsupported features stop the run with an error; they are never skipped silently.

- **Python**: no async code, no third-party packages, no files or network. Recursion stops at about
  300 frames instead of 1000. Sets print in insertion order.
- **C++**: no threads, `goto`, function pointers (lambdas and `std::function` work) or user namespaces.
  `std::sort` may order equal elements differently from g++.
- **Java**: no threads, reflection, files or network. `==` on strings compares text, so a bug caused by
  comparing string references does not show.
- **JavaScript**: no async code, generators, tagged templates, `Proxy`, `Date`, `require` or lodash.
- `rand()` and unseeded random generators give different numbers on each run.
