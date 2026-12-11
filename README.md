# LeetCode Visualizer — In-Browser Python Interpreter & Data-Structure Visualization Engine

> *"A real tree-walking Python interpreter running entirely inside the browser, turning arbitrary array, stack, queue, grid, linked-list, binary-tree, and graph solutions into live, FLIP-animated visualizations — with zero backend and zero per-problem hardcoding."*

[![CI](https://img.shields.io/badge/CI-Node%2018%20%7C%2020%20%7C%2022-brightgreen?style=flat-square&logo=githubactions&logoColor=white)](.github/workflows/ci.yml)
[![Python Interpreter](https://img.shields.io/badge/runtime-In--Browser%20Python-3776AB?style=flat-square&logo=python&logoColor=white)](engine/interpreter.js)
[![Chrome Extension](https://img.shields.io/badge/extension-Chrome%20MV3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](manifest.json)
[![Backend](https://img.shields.io/badge/backend-None%20Required-3fe0c5?style=flat-square)](build.js)
[![Node.js](https://img.shields.io/badge/node-%3E%3D16-339933?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-35%20passed-success?style=flat-square)](tests/test_suite.js)

---

## 1. Overview

**LeetCode Visualizer** is a client-side execution and visualization engine for algorithmic Python code. Rather than mapping problem titles to canned animations or guessing control flow via fragile regex patterns, it compiles user code through a hand-written **lexer**, a **recursive-descent / Pratt parser**, and a **generator-based tree-walking interpreter** directly in JavaScript.

After every executed statement, the runtime snapshots the active call stack and reachable heap graph using stable object and element IDs. A behavior-driven **Data-Structure Detector** infers how each variable is being used (distinguishing, for example, a `stack` from an `array`, a `queue`, a 2D `grid`, or an `adjacency_list`), and a pure **DOM/SVG Renderer** animates transitions smoothly across steps using FLIP motion.

The shared core (`engine/`) powers two distribution targets from a single codebase:
1. **A self-contained standalone web application** (`leetcode-visualizer.html`) with live-typing debounced execution and automatic playback.
2. **A Manifest V3 Chrome Extension** (`content/` + `manifest.json`) that injects a step-through visualization drawer directly onto LeetCode problem pages next to the Submit button.

```python
# Default bundled example (engine/viz-main.js) — executed step-by-step with zero driver code
class Solution:
    def isValid(self, s: str) -> bool:
        stack = []
        pairs = {')': '(', ']': '[', '}': '{'}
        for c in s:
            if c in '([{':
                stack.append(c)
            elif not stack or stack.pop() != pairs[c]:
                return False
        return not stack
```

Paste or type Python solutions like `isValid` or level-order tree inputs such as `root = [1, 2, 3, None, None, 4, 5]`, and the engine synthesizes missing driver arguments, converts LeetCode tree arrays via BFS into linked `TreeNode` objects, tracks call frames, and animates every container mutation in real time.

---

## 2. Features

- **Real Python Lexing, Parsing, and Execution** — Hand-written indentation-aware tokenizer (`engine/lexer.js`), recursive-descent + Pratt AST parser (`engine/parser.js`), and ES6 generator-based tree-walking evaluator (`engine/interpreter.js`) supporting lexical closures, `global`/`nonlocal`, comprehensions, f-strings, slicing, exception handling (`try`/`except`/`finally`), classes, and recursion.
- **Execution-Driven World Snapshots** — Every emitted trace event (`ASSIGN`, `IF_CHECK`, `LOOP_START`, `LOOP_CHECK`, `LOOP_ITER`, `PUSH`, `POP`, `SORT`, `CALL`, `RETURN`, `BREAK`, `CONTINUE`, `EXPR`) freezes the active frame stack and reachable heap graph (`engine/engine.js`) with cycle protection.
- **Generic Shape & Usage Data-Structure Detection** — Containers are never matched by problem title (`engine/detector.js`, `engine/engine.js`):
  - Lists used with end-only `.append()`/`.pop()` (and no random index mutation) classify as **stacks** (`TOP` arrow); `.append()` + `.popleft()` or `.insert(0, ...)` classify as **queues** (`FRONT`/`BACK`); nested lists classify as **2D grids** or **adjacency-list graphs** (`list[list[int]]` structural verification).
  - Heap objects are classified strictly by attribute topology: `.left` + `.right` → **binary tree**; `.next` → **linked list**; `.neighbors` / `.edges` / `.children` → **graph**.
- **LeetCode Level-Order Binary Tree Parsing** — Pre-registers built-in `TreeNode`, `ListNode`, and `build_tree`, automatically converting LeetCode array representations (e.g., `[1, 2, 3, None, None, 4, 5]` or raw JSON `null` literals) via queue-based BFS (`buildTree`) for both `Solution` and `Codec` classes without converting standard lists like `nums`.
- **Interactive SVG & DOM Visualizations with FLIP Motion** — Draws arrays with multi-color index pointer badges (`i`, `j`, `l`, `r`, `mid`), 2D grids with active/visited `(r, c)` tuple overlays, stacks, queues, maps (`defaultdict` / `Counter` aware), sets, SVG linked lists (with cycle back-edge curves and node pointer flags), SVG binary trees, and circular SVG node/adjacency graphs (`engine/renderer.js`). Every block header is collapsible across playback steps.
- **Recursion Call-Stack Panel** — Because user calls execute through JS `yield*` generator delegation, active recursion frames (`line` number + local scalar variables) render automatically in a bounded-height stack view while outer-scope containers stay visible.
- **Automatic Entry-Point & Argument Synthesis** — When a bare LeetCode `class Solution` or `class Codec` snippet omits driver code (`looksLikeInvocationHappened`), `findEntry` and `synthArgs` inspect parameter names and type annotations to construct valid inputs (linked lists, trees, graph triangles, grids, solvable `nums` + `target` pairs) and expose an inline override input box.
- **Live Debounced Playback (Standalone App)** — The source editor (`engine/viz-main.js`) remains continuously editable with a 750 ms typing debounce, variable playback speed (`0.5×`, `1×`, `2×`), and mid-keystroke error tolerance that preserves the last valid visualization rather than clearing the screen on unfinished syntax.
- **Manifest V3 Chrome Extension** — Integrates directly on LeetCode problem pages (`content/`), reading Monaco editor contents via `content/code-extractor.js`, adding a **Visualize Execution** button next to Submit, and opening a 400 px side drawer with play/pause, step forward/back, slider scrubbing, narration, and stdout console.
- **Zero-Backend Client-Side Architecture** — Both the single-file `leetcode-visualizer.html` bundle and the Chrome extension execute locally in browser JavaScript with bounded step, wall-clock time, and call-depth budgets to prevent infinite-loop tab freezes.

---

## 3. Problem Statement & Motivation

### Limitations of Traditional Algorithm Visualizers
- **Per-Problem Hardcoded Animations**: Most educational visualizers maintain bespoke animation scripts tied to specific problem IDs or function names. They work cleanly on curated demos but fail immediately when the user writes a slightly different variable structure, uses a helper function, or solves an unlisted problem.
- **Regex-Based Pseudo-Execution**: Lightweight syntax visualizers often scan code lines with regular expressions (`if line matches "for ... in range"` → emit loop highlight). Regex interpreters break on nested `elif` chains, tuple unpacking, lexical closures (`dfs(r, c)` inside an outer method), tuple-keyed `set`/`dict` structures (`(r, c) in seen`), or custom classes.
- **Unfaithful Execution State**: Approximating control flow without real environment scoping leads to diverging variable values or missing recursive frames, teaching inaccurate mental models.
- **Server Dependency & Latency**: Running user code in remote Python sandboxes introduces network latency, rate limits, hosting costs, and cold-start delays that make live-as-you-type visualization impractical.

### Why an Interpreter-Driven Approach Was Chosen
**LeetCode Visualizer** follows a strict architectural principle documented in [`CONTRIBUTING.md`](CONTRIBUTING.md): **no problem-specific logic and no backend**. By implementing a genuine lexical/syntactic front-end and tree-walking evaluator inside the browser:
1. Execution correctness comes from evaluating the real Python AST against lexical `Env` chains and mutable heap objects.
2. Visualization structure emerges from runtime object shapes and mutation statistics rather than hardcoded problem templates.
3. All computation executes instantaneously inside the client's browser tab (both standalone and inside LeetCode via the extension content script).

---

## 4. System Architecture

The shared `engine/` pipeline processes Python source text through six decoupled stages before handing render commands to either the **Standalone UI** (`engine/viz-main.js`) or the **Chrome Extension Drawer** (`content/content.js`).

```mermaid
flowchart TB
    subgraph Targets["Client Integration Targets"]
        Standalone["Standalone Web App (page_template.html + viz-main.js)"]
        Ext["Chrome Extension (content.js + detector.js + code-extractor.js)"]
    end

    subgraph Core["Shared In-Browser Core Engine (engine/)"]
        direction TB
        Src["Python Source Code"] --> Lexer["lexer.js — Indent-Aware Tokenizer"]
        Lexer -->|Tokens| Parser["parser.js — Recursive-Descent & Pratt Parser"]
        Parser -->|AST| Interp["interpreter.js — Generator Tree-Walking Evaluator"]
        Runtime["runtime.js — Heap Model & BFS buildTree"] <--> Interp
        Interp -->|"Trace Events + Env"| Engine["engine.js — Snapshots, Entry & Arg Synthesis"]
        Engine -->|"Heap Graph + Usage Events"| Detector["detector.js — Shape & Usage Classifier"]
        Detector -->|"Classified Roles & Overlays"| Renderer["renderer.js — DOM/SVG Components + FLIP"]
    end

    Standalone -->|runPython| Src
    Ext -->|runPython| Src
    Renderer -->|Updates DOM| Standalone
    Renderer -->|Updates Drawer| Ext
```

### Component Responsibilities

| Module | Primary Responsibility |
| :--- | :--- |
| [`engine/lexer.js`](engine/lexer.js) | Converts raw Python source text into `Tok` streams (`INDENT`, `DEDENT`, `NEWLINE`, strings/f-strings, numbers, keywords, multi-char operators) while honoring bracket depth. |
| [`engine/parser.js`](engine/parser.js) | Transforms tokens into an AST via recursive-descent statement parsing and precedence-climbing/Pratt postfix parsing; preserves parameter type annotations for downstream hints. |
| [`engine/runtime.js`](engine/runtime.js) | Defines heap-allocated Python runtime values (`PyList`, `PyDict`, `PySet`, `PyTuple`, `PyObject`, `PyClass`, `PyFunction`), structural hashing keys, monotonic `id` assignment, `TreeNode`/`ListNode`, and BFS `buildTree()`. |
| [`engine/interpreter.js`](engine/interpreter.js) | Evaluates AST nodes via ES6 generators (`yield*`), enforces step/time/depth budgets, resolves closures/`global`/`nonlocal`, injects LeetCode builtins (`TreeNode`, `ListNode`, `deque`, `Counter`, `defaultdict`), and auto-converts tree list inputs. |
| [`engine/engine.js`](engine/engine.js) | Coordinates `runPython()`, freezes reachable objects into per-step `snapshotWorld` frames, synthesizes driver calls/arguments when absent, classifies errors, computes container roles, and derives 2D grid overlays. |
| [`engine/detector.js`](engine/detector.js) | Implements `UsageTracker` and `objShape` to classify containers dynamically by mutation patterns and object attributes (`next`, `left`+`right`, `neighbors`/`edges`/`children`). |
| [`engine/renderer.js`](engine/renderer.js) | Renders arrays, grids, stacks, queues, maps, sets, scalars, call stacks, and SVG linked-lists/trees/graphs with `data-flip-key` FLIP transitions and persistent collapsible headers. |
| [`engine/viz-main.js`](engine/viz-main.js) | Drives the standalone IDE: live typing debounce (750 ms), active line/error highlight bars, trace card jumping, automatic animation playback, and `0.5×`/`1×`/`2×` speed controls. |
| [`content/content.js`](content/content.js) | Integrates the shared engine onto LeetCode pages alongside [`detector.js`](content/detector.js) and [`code-extractor.js`](content/code-extractor.js) by detecting problem context, extracting Monaco code, injecting `#lcv-visualize-btn`, and driving the scoped drawer. |

---

## 5. Technology Stack & Design Decisions

| Component | Technology | Purpose | Design Rationale |
| :--- | :--- | :--- | :--- |
| **Language Front-End** | **Vanilla ES6+ JavaScript** (`lexer.js`, `parser.js`) | Python lexical & syntactic analysis | Zero npm/runtime dependencies; parses in microseconds client-side with full control over 0-indexed line mapping and annotation capture. |
| **Evaluator Runtime** | **ES6 Generators (`function*` / `yield*`)** (`interpreter.js`) | Tree-walking AST execution | `yield*` delegation models Python call stacks cleanly without CPS boilerplate, enabling deterministic step/time budgets and exact call-frame inspection. |
| **Object & Heap Model** | **JS Classes + Stable Numeric IDs** (`runtime.js`) | Python container & object semantics | Attaching unique monotonic `id`s to every list item, dict entry, and object node allows DOM/SVG FLIP animations to track moved elements across mutations. |
| **Rendering Layer** | **Native DOM API + Inline SVG + CSS FLIP** (`renderer.js`, `style.css`) | Data-structure graphics & motion | Avoids heavy canvas/charting libraries; CSS `transform` FLIP transitions animate array swaps, stack pushes, and pointer flags natively with zero layout jitter. |
| **Standalone Bundler** | **Node.js File Concatenation (`build.js`)** | Single-file HTML distribution | Wraps each `engine/*.js` module in an isolated IIFE and embeds `engine/style.css` into `page_template.html` → `leetcode-visualizer.html`, runnable directly via `file://`. |
| **Browser Integration** | **Chrome Extensions Manifest V3** (`manifest.json`, `content/*`, `background.js`) | In-page LeetCode execution drawer | Minimal permissions (`permissions: []`, host-matched only to LeetCode) with namespaced `#lcv-panel-container` CSS so styles never leak into LeetCode's UI. |
| **Verification** | **Node.js Assert Harness + Custom DOM Shim** (`tests/`) | Regression & UI wiring tests | Runs completely offline without `jsdom`, Puppeteer, or external test frameworks (`node tests/test_suite.js` & `node tests/dom_smoke_test.js`). |

### Why No Backend & No Heavy Python VM (Pyodide/WASM)?
- **Instant Load & Packaging**: Bundling a full WebAssembly CPython runtime (such as Pyodide) adds tens of megabytes of assets and multi-second initialization overhead, complicating Manifest V3 extension packaging and CSP restrictions. Here, the entire standalone application — HTML, CSS, lexer, parser, runtime, interpreter, detector, and SVG renderer — compiles into a single **`leetcode-visualizer.html`** bundle under 200 KB.
- **Statement-Level Traceability**: A purpose-built AST interpreter gives direct hooks around every assignment, branch, loop check, container push/pop/sort, and function call/return without complex `sys.settrace` serialization across a WASM boundary.

---

## 6. Screenshots & Demo Gallery

An audit of the repository confirms that only the Chrome extension icon set ([`icons/`](icons/icon128.png)) is currently tracked — no application screenshots or demo GIFs exist in the repository yet.

Rather than fabricating placeholders, below is the recommended capture checklist to populate an `assets/screenshots/` gallery matching this project's implemented views:

| Target Asset Path (Planned) | View / Scenario to Capture | Key Visual Elements to Highlight |
| :--- | :--- | :--- |
| `assets/screenshots/standalone-stack.png` | Standalone `leetcode-visualizer.html` running `Solution.isValid` | 3-column IDE, active line highlight bar, Execution Trace cards, vertical Stack visualization with `TOP` marker |
| `assets/screenshots/binary-tree-array-input.png` | Standalone app executing `preorderTraversal` or `Codec.serialize` on `[1, 2, 3, None, None, 4, 5]` | Auto-parsed BFS `TreeNode` SVG hierarchy + live recursive `CALL STACK` frames |
| `assets/screenshots/grid-dfs-overlay.png` | `num_islands` 2D grid solution (`[["1","1","0"], ...]`) | 2D grid table highlighting active `(r, c)` cell and visited `(r, c)` tuple-set cells alongside `seen` chips |
| `assets/screenshots/graph-adjacency-list.png` | Circular SVG graph (`Clone Graph` or adjacency list `dfs`) | Circular SVG graph with active edge/node highlighting, pointer badges, and `visited` array |
| `assets/screenshots/chrome-extension-drawer.png` | Chrome Extension open on a LeetCode Python3 problem page | `🎨 Visualize Execution` button next to Submit and the 400 px `#lcv-panel-container` drawer with step slider & narration |

---

## 7. How It Works

The execution and visualization pipeline transforms plain Python source text into animated frames through six deterministic phases:

```mermaid
sequenceDiagram
    participant UI as Standalone UI / Extension
    participant Engine as engine.js (runPython)
    participant Parser as lexer.js + parser.js
    participant Interp as interpreter.js
    participant Detector as detector.js
    participant Renderer as renderer.js

    UI->>Engine: runPython(source, {maxSteps, maxMs, maxDepth})
    Engine->>Parser: parse(source)
    Parser-->>Engine: Module AST
    loop Each Executed Statement
        Engine->>Interp: gen.next() (yield* AST walk)
        Interp->>Engine: onStep(rec) + UsageTracker.onStep
        Engine->>Engine: snapshotWorld() (heap + frames)
    end
    opt No Explicit Top-Level Call Found
        Engine->>Engine: findEntry() + synthArgs() -> auto-invoke
    end
    Engine-->>UI: {ok, steps, output, error, entryNote}
    UI->>Detector: computeRoles(steps) + pickVizVars(step, roles)
    Detector-->>UI: Role-tagged containers & scalars
    UI->>Renderer: flipCapture -> render blocks -> flipApply
```

### 7.1 Lexical Analysis (`engine/lexer.js`)
`tokenize(source)` normalizes line endings, maintains an `indentStack` (`[0]`) to emit Python-significant `INDENT` and `DEDENT` tokens, tracks `parenDepth` across `()`, `[]`, and `{}` so multi-line expressions suppress spurious `NEWLINE` tokens, and lexes numbers (decimal, float, scientific, `_` separators, hex `0x`, octal `0o`, binary `0b`), strings (single, double, triple-quoted multi-line, raw `r""`, `f""`), and Python operators (including walrus `:=`, `**`, `//`, `->`, and augmented assignments).

### 7.2 Parsing & AST Generation (`engine/parser.js`)
`Parser` builds AST nodes with zero-indexed `line` numbers using recursive descent for compound statements (`if`/`elif`/`else`, `while`, `for`, `def`, `class`, `try`/`except`/`else`/`finally`, `with`) and precedence-climbing + postfix chaining (`parsePostfix`) for expressions, subscripts/slices, comprehensions, lambdas, ternaries, and f-string interpolations (`parseFString`). Function parameter type annotations (e.g., `root: Optional[TreeNode]`) are preserved as raw strings via `captureAnnotationText()` for downstream driver synthesis and tree detection.

### 7.3 Tree-Walking Interpretation & Trace Emission (`engine/interpreter.js`)
Statements and expressions execute inside JavaScript generator methods (`*execStmt`, `*evalExpr`, `*callFunction`):
- **Scope Chain (`Env`)**: Supports module, function, and block scopes, lexical closures (`closureEnv`), `global`, and `nonlocal`.
- **Execution Safety**: `checkBudget()` aborts infinite loops via `TimeoutErr` once step counts (`4000` default; `6000` in `runPython`; `8000` in standalone UI; `20000` in tests) or elapsed milliseconds (`4000`–`8000` ms) are exceeded, and caps call-stack depth (`200` in `runPython`, `220` in `Interpreter` default).
- **LeetCode Binary Tree Auto-Conversion**: `buildTree(values, treeClass)` in `engine/runtime.js` implements a standard level-order BFS queue deserializer. During variable assignment (`root`, `root1`, `root2`, `subroot`, `tree`) and parameter binding (`isTreeNodeParam` checking annotations or parameter names), Python lists and raw JSON-style `null` literals are converted into linked `TreeNode` instances while leaving non-tree arrays untouched.

### 7.4 Runtime State Snapshots & Auto-Driver (`engine/engine.js`)
Whenever `Interpreter.emit()` fires, `snapshotWorld()` traverses the global scope and every active frame in `interp.callStack`, freezing reachable containers into a flat `heap` map keyed by runtime `id` with `{ __ref: id }` edges and cycle guards. If the top-level module defines `Solution`, `Codec`, or a standalone function without calling it, `findEntry()` and `synthArgs()` inspect parameter names/annotations and invoke the entry method automatically.

### 7.5 Data-Structure Classification (`engine/detector.js`, `engine/engine.js`)
`computeRoles(steps)` combines accumulated `UsageTracker` mutation statistics with per-step heap snapshots (`decideListRole` and `objShape`):
- **Heap Objects**: Classified purely from live attributes (`next` → `linked_list`; `left` and `right` → `tree`; `neighbors`/`edges`/`children` → `graph`; payload label resolved dynamically via `val`/`value`/`data`/`key`/`item` priority).
- **Lists**: Nested lists are tested with `looksLikeAdjacencyList()` (requiring integer indices `0 <= v < n` and non-uniform row lengths unless hinted by variable name) to separate `adjacency_list` graphs from `grid` matrices. Flat lists distinguish `queue` (`popleft`/`pushFront`), `stack` (`append`/`pop` without index mutation), and `array`.
- **Grid Overlays**: `computeGridOverlay()` pairs integer scope variables (`r`/`c`, `i`/`j`, `row`/`col`, `x`/`y`) with any 2-tuple `(r, c)` set/dict in scope to highlight active and visited matrix cells.

### 7.6 Rendering & FLIP Animation (`engine/renderer.js`)
Before clearing and redrawing `#vizScroll` on a step transition, `viz-main.js` captures bounding rectangles (`flipCapture`) for every element tagged with `data-flip-key` (`cell:<id>`, `gcell:<id>`, `kv:<id>`, `sv:<id>`, `ptr:<name>`, `scalar:<name>`). After the new step renders, `flipApply` computes position deltas and animates transforms (`320ms cubic-bezier(.2,.8,.2,1)`) so swapped values, pushed items, and moving pointer badges glide smoothly between indices.

---

## 8. Supported Features & Limitations

### Language Support Matrix

| Language | UI Presence | Execution Engine | Status & Details |
| :--- | :--- | :--- | :--- |
| **Python 3 (Subset)** | Default active language (Standalone & Chrome Extension) | Custom Lexer → Parser → AST Tree-Walking Interpreter (`engine/*`) | **Fully Supported** for LeetCode-style data-structure algorithms. |
| **JavaScript** | `JavaScript β` chip in [`page_template.html`](page_template.html) | None in current build (`viz-main.js` routes all runs to `runPython`) | **Placeholder / Unsupported** — shows inline Beta warning banner; Chrome extension rejects with `"Unsupported language"`. |
| **C++** | `C++ β` chip in [`page_template.html`](page_template.html) | None in current build | **Placeholder / Unsupported** — not executed as C++. |
| **Java** | `Java β` chip in [`page_template.html`](page_template.html) | None in current build | **Placeholder / Unsupported** — not executed as Java. |

> [!NOTE]
> The `C++ β`, `Java β`, and `JavaScript β` chips remain in [`page_template.html`](page_template.html) with an explicit UI notice (`#langNotice` in [`engine/viz-main.js`](engine/viz-main.js)) explaining that they are legacy placeholders and recommending **Python** for guaranteed-correct execution.

### Implemented Python Capabilities
- **Control Flow & Functions**: `if`/`elif`/`else`, `while`, `for ... in` (with `break`/`continue`), nested functions, closures, `lambda`, `global`, `nonlocal`, default arguments, `*args`, `**kwargs`, ternary expressions, walrus operator `:=`, `assert`, `raise`, `try`/`except`/`else`/`finally`, `del`.
- **Data Types & Literals**: `int`, `float`, `bool`, `str` (plus f-strings `{expr}` and `%` formatting), `None` (plus raw `null`/`true`/`false` literal fallback), `list` (with slicing `[start:stop:step]` and slice assignment), `tuple` (including unpacking and `*rest`), `dict` (including spread `{**d}`), `set`, list/set/dict comprehensions, materialized generator expressions, classes with single/base inheritance and `self`.
- **Builtins & LeetCode Primitives**: `len`, `range`, `enumerate`, `zip`, `sorted`, `reversed`, `min`, `max`, `abs`, `sum`, `any`, `all`, `round`, `list`, `dict`, `set`, `tuple`, `str`, `int`, `float`, `bool`, `ord`, `chr`, `print`, `input`, `isinstance`, `divmod`, `pow`, `hash`, `map`, `filter`, `deque`, `defaultdict`, `Counter`, `math` module (`inf`, `pi`, `e`, `floor`, `ceil`, `sqrt`, `pow`, `log`, `log2`, `gcd`, `fabs`), `TreeNode`, `ListNode`, `build_tree`.
- **Imports**: `import ...` and `from ... import ...` lines are parsed as no-ops (`Pass`) so standard LeetCode typing/collections headers do not raise syntax errors.

### Current Technical Limitations & Scoped-Out Features
- **Scoped-Out Python Constructs**:
  - Generator functions (`yield` is parsed in statements as `Yield` AST, but `evalExpr` raises `SyntaxError: Unsupported expression: Yield` if executed; coroutine `async`/`await` is also unsupported).
  - Decorators (`@staticmethod`, `@lru_cache`, etc.) and metaclasses.
  - Real `for ... else` / `while ... else` `orelse` loop completion clauses (parsed in AST, not executed in `interpreter.js`).
  - Context manager `__enter__`/`__exit__` hooks (`with` binds the expression directly and executes the body).
  - Python `float` division string formatting distinction (`4 / 2` evaluates in JS numbers and displays as `2` rather than `2.0`).
  - F-string format specifiers (e.g., `{x:.2f}` parses `fmt`, but renders via `pyStr(x)` without formatting flags) and matrix multiply `@` (`TypeError`).
  - Arbitrary third-party/stdlib module imports beyond the pre-wired `math` and collections helpers (`deque`, `defaultdict`, `Counter`).
  - Default parameter evaluation beyond constant literals (`evalConstDefault` supports numbers, strings, booleans/`None`, lists, and unary `-`), and executable control-flow statements directly inside a `class` body.
- **Execution Budgets & Visualization Caps**:
  - Step budgets (`6000`–`8000` steps in UI, `20000` in tests), `5000`–`8000` ms runtime limit, and recursion depth limit (`200`–`220`) cap large inputs to keep the browser responsive.
  - Renderer caps: linked list drawing caps at `60` nodes (`renderLinkedList`); node-based graph BFS caps at `40` nodes (`renderGraph`).
- **Chrome Extension Site Matching**:
  - `manifest.json` grants host permissions for `https://leetcode.com/*` and `https://leetcode.cn/*`, while [`content/detector.js`](content/detector.js) (`isOnProblemPage`) currently matches `leetcode.com/problems/...` and `leetcode.com/submissions/...` URLs.

---

## 9. Repository Structure

Every file currently tracked in the repository (32 files total):

```text
LeetCode-Visualizer/
├── .github/
│   └── workflows/
│       └── ci.yml                    # GitHub Actions CI (Node 18/20/22: build, tests, DOM smoke, manifest)
├── content/                          # Chrome Extension (MV3) LeetCode integration
│   ├── code-extractor.js             # Extracts source from LeetCode Monaco editor (page injection + fallbacks)
│   ├── content.js                    # Injects "Visualize Execution" button and 400px step-scrubber drawer
│   ├── detector.js                   # Detects LeetCode problem URL, title, difficulty, language, test cases
│   ├── panel-viz.css                 # #lcv-panel-container scoped visualization component styles
│   └── panel.css                     # Extension drawer layout, controls, slider, and console styles
├── engine/                           # Shared framework-agnostic execution & visualization core
│   ├── detector.js                   # UsageTracker, objShape, value classification, tree/graph/list walkers
│   ├── engine.js                     # runPython orchestrator, world snapshots, entry/arg synthesis, overlays
│   ├── interpreter.js                # Generator tree-walking Python evaluator, Env scopes, BUILTINS, budgets
│   ├── lexer.js                      # Indent-aware Python tokenizer (INDENT/DEDENT, f-strings, numbers, ops)
│   ├── parser.js                     # Recursive-descent + Pratt expression parser -> AST
│   ├── renderer.js                   # DOM + SVG renderers per data structure with FLIP transform animations
│   ├── runtime.js                    # PyList, PyDict, PySet, PyTuple, PyClass, PyObject, TreeNode, buildTree
│   ├── style.css                     # Standalone 3-column IDE & data-structure visual theme
│   └── viz-main.js                   # Standalone UI controller (live debounce, trace sync, autoplay, speed)
├── icons/                            # Chrome Extension PNG icons
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
├── tests/                            # Dependency-free Node.js verification suites
│   ├── dom_smoke_test.js             # Hand-rolled DOM shim verifying Run click, debounce, mid-edit resilience
│   └── test_suite.js                 # 35 regression tests (algorithms, role classification, BFS buildTree)
├── .gitignore                        # Ignores OS/editor files, node_modules, packed zip/crx/pem artifacts
├── background.js                     # MV3 service worker (install/update logging only; no backend proxy)
├── build.js                          # Concatenates engine/*.js + style.css + page_template.html -> single HTML
├── CONTRIBUTING.md                   # Architecture layout, contribution rules, design invariants
├── leetcode-visualizer.html          # Generated standalone single-file bundle (built by build.js)
├── LICENSE                           # MIT License
├── manifest.json                     # Chrome Extension Manifest V3 configuration (v2.0.0)
├── package.json                      # Package metadata & npm scripts (build, test, test:dom, pretest)
├── page_template.html                # HTML shell for build.js standalone bundle generation
├── popup.html                        # Extension action popup with quick link to standalone visualizer
└── README.md                         # Project documentation
```

---

## 10. Installation & Quick Start

### 10.1 Prerequisites
- **To use the standalone visualizer**: Any modern web browser (no Node.js, Python, or build step required).
- **To run the Chrome extension**: Google Chrome or any Chromium-based browser supporting Manifest V3.
- **To rebuild the bundle or run tests**: [Node.js](https://nodejs.org/) **`>= 16`** (`package.json` specifies `"node": ">=16"`; CI runs against `18.x`, `20.x`, `22.x`). There are zero third-party `npm` dependencies (`npm install` is not required).

### 10.2 Clone the Repository
```bash
git clone https://github.com/aadiur/LeetCode-Visualizer.git
cd LeetCode-Visualizer
```

### 10.3 Launch the Standalone Visualizer
Open the pre-built single-file bundle directly in your browser:

```bash
# macOS
open leetcode-visualizer.html

# Linux
xdg-open leetcode-visualizer.html
```

```powershell
# Windows (PowerShell)
Start-Process .\leetcode-visualizer.html
```

### 10.4 Load the Chrome Extension (Unpacked)
1. Open **`chrome://extensions`** in Chrome.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked** and select the cloned `LeetCode-Visualizer` root directory (containing [`manifest.json`](manifest.json)).
4. Open any LeetCode problem (e.g., `https://leetcode.com/problems/two-sum/`), select **Python** or **Python3** in LeetCode's language dropdown, and click **🎨 Visualize Execution** next to the Submit button.

### 10.5 Rebuild & Run Tests (Development)
> [!IMPORTANT]
> [`leetcode-visualizer.html`](leetcode-visualizer.html) is a **generated artifact** created by [`build.js`](build.js). Always edit source files inside `engine/` (such as [`engine/engine.js`](engine/engine.js)) or [`page_template.html`](page_template.html), then rebuild.

```bash
# Regenerate leetcode-visualizer.html and validate syntax
npm run build

# Run pretest (build.js) + all 35 interpreter, role & tree regression tests
npm test

# Run the browser-style DOM smoke test (simulates Run click, debounce & syntax errors)
npm run test:dom
```

---

## 11. Testing & Validation

Verification is handled entirely with native Node.js scripts (no external test runner or DOM library required), executed locally and on every push/PR to `main` via [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

### 11.1 Test Suites

| Suite | Command | Scope & Coverage | Observed Result |
| :--- | :--- | :--- | :--- |
| **Bundle Build & Syntax Check** | `npm run build` (`node build.js`) | Wraps the 8 `engine/*.js` files in IIFEs, injects CSS/JS into `page_template.html`, checks single `<script>` tag and parses via `new Function`. | Exits `0` (writes `leetcode-visualizer.html`) |
| **Regression Suite** | `npm test` (`pretest` + `node tests/test_suite.js`) | 17 classic LeetCode problems + 2 grid-vs-adjacency-list role checks + 16 level-order Binary Tree parser, `Codec`, auto-conversion, and non-tree safety checks. | **35 passed, 0 failed** |
| **DOM Smoke Test** | `npm run test:dom` (`node tests/dom_smoke_test.js`) | Loads all 8 browser-style `engine/*.js` files into a custom DOM shim; validates `Run` click trace/viz output, 750 ms debounced re-run, and error-banner suppression when typing invalid mid-edit Python. | Exits `0` (`ALL DONE`) |
| **Extension Manifest Check** | `node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest.json OK')"` | Confirms `manifest.json` parses cleanly as valid JSON. | Exits `0` (`manifest.json OK`) |

### 11.2 Verified Problem & Parser Coverage in `tests/test_suite.js`
- **Core Algorithms (17)**: Two Sum, Binary Search, Best Time to Buy and Sell Stock, Spiral Matrix, Set Matrix Zeroes, Number of Islands (nested closure DFS + 2D grid + tuple-keyed `set`), Valid Parentheses, Daily Temperatures (monotonic stack), Reverse Linked List, Merge Two Sorted Lists, Maximum Depth of Binary Tree, Invert Binary Tree, Clone Graph (object identity map + recursion), Merge Sort, 3Sum, Merge Intervals (`lambda` sort key), Koko Eating Bananas (generator expression inside `sum(...)`).
- **Role Classification (2)**: Confirms ragged integer adjacency lists classify as `adjacency_list` while binary `[[1,1,0], ...]` island matrices classify as `grid`.
- **Binary Tree Level-Order Parser & Conversion (16)**:
  - `buildTree` structural tests for `[1, 2, 3, None, None, 4, 5]`, `[1, None, 2, None, 3]`, `[]`, `[1]`, and `[1, 2, 3, 4, 5, 6, 7]`.
  - End-to-end execution of `preorderTraversal`, `inorderTraversal`, `maxDepth`, `levelOrder`, direct un-assigned calls (`Solution().preorder([1, ...])`), raw JSON `null` literals (`[1, 2, 3, null, null, 4, 5]`), `Codec.serialize`, and `Codec` auto-invocation.
  - Verifies `root = [1, ...]` classifies as `kind="tree"` while `nums = [2, 7, 11, 15]` stays `kind="array"`.

---

## 12. Future Roadmap

- [x] **Real Python AST Interpreter** — Complete lexer, recursive-descent/Pratt parser, generator evaluator, closures, and budgets.
- [x] **Generic Usage & Shape Detection** — Automatic classification across arrays, stacks, queues, 2D grids, maps, sets, linked lists, trees, and node/adjacency graphs.
- [x] **LeetCode Array Binary Tree Deserialization** — BFS `buildTree` parser supporting `None`/`null` level-order arrays for `Solution` and `Codec` entries without affecting normal list inputs.
- [x] **Manifest V3 Client-Side Extension** — Shared-engine Chrome drawer integrated onto LeetCode problem pages with zero backend.
- [ ] **Genuine JavaScript Interpreter Path** — Implement a dedicated lexer, AST parser, and evaluator for JavaScript to replace the `JavaScript β` UI placeholder.
- [ ] **Python Feature Expansion** — Support `for...else` / `while...else` clauses, decorator syntax (`@functools.lru_cache`), generator `yield` state stepping, `heapq` min/max-heap visualizations, and f-string format specifiers.
- [ ] **Repository Screenshot Gallery & Visual Regression Suite** — Capture reference UI screenshots in `assets/screenshots/` and add automated headless browser checks beyond the DOM shim.
- [ ] **LeetCode CN Page Detector Alignment** — Update `content/detector.js` URL regex so `leetcode.cn` matches the host permissions already declared in `manifest.json`.
- [ ] **Interactive Test-Case Extraction Bridge** — Pipe `LeetCodeDetector.extractTestCases()` sample inputs directly into `synthArgs` in the Chrome extension drawer so visualizations default to the active problem's exact page test case.

---

## 13. Contributing

Contributions, bug reports, and pull requests are welcome! Please review [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a PR. Key project invariants:
1. Keep the engine **problem-agnostic** — no hardcoded problem titles or function names.
2. Never edit [`leetcode-visualizer.html`](leetcode-visualizer.html) directly; modify source files inside `engine/` (e.g., [`engine/engine.js`](engine/engine.js)), `content/` (e.g., [`content/content.js`](content/content.js)), or [`page_template.html`](page_template.html) and run `npm run build`.
3. Include regression cases in [`tests/test_suite.js`](tests/test_suite.js) for any new Python syntax, builtin, or data-structure behavior, and ensure both `npm test` and `npm run test:dom` pass.

---

## 14. License

This project is licensed under the **MIT License**. See [`LICENSE`](LICENSE) for complete details.
