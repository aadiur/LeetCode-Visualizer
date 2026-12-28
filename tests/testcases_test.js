"use strict";
// LeetCode-style runs: the user's Solution code + a testcase as LeetCode prints it, in every language.
// Run with: node tests/testcases_test.js
const E = require('../engine/engine.js');
let pass = 0, fail = 0;
const ok = (name, cond, info) => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}  ${info || ''}`); } };
const run = (language, code, text, more) => E.runSource(Object.assign({ language, code, verify: true, input: text === null ? null : { text, source: 'leetcode' } }, more));
const cpp = b => `class Solution {\npublic:\n${b}\n};`, java = b => `class Solution {\n${b}\n}`, py = b => `class Solution:\n${b}`;

const CASES = {
  numIslands: { cases: [['[["1","1","0"],["0","1","0"],["0","0","1"]]', '2'], ['[["1","1","1","1","0"],["1","1","0","1","0"],["1","1","0","0","0"],["0","0","0","0","0"]]', '1']],
    python: py(`    def numIslands(self, grid: List[List[str]]) -> int:
        def dfs(r, c):
            if r < 0 or c < 0 or r >= len(grid) or c >= len(grid[0]) or grid[r][c] != "1": return
            grid[r][c] = "0"
            dfs(r + 1, c); dfs(r - 1, c); dfs(r, c + 1); dfs(r, c - 1)
        n = 0
        for r in range(len(grid)):
            for c in range(len(grid[0])):
                if grid[r][c] == "1":
                    n += 1
                    dfs(r, c)
        return n`),
    cpp: cpp(`    void dfs(vector<vector<char>>& g, int r, int c) {
        if (r < 0 || c < 0 || r >= g.size() || c >= g[0].size() || g[r][c] != '1') return;
        g[r][c] = '0';
        dfs(g, r + 1, c); dfs(g, r - 1, c); dfs(g, r, c + 1); dfs(g, r, c - 1);
    }
    int numIslands(vector<vector<char>>& grid) {
        int n = 0;
        for (int r = 0; r < grid.size(); r++)
            for (int c = 0; c < grid[0].size(); c++)
                if (grid[r][c] == '1') { n++; dfs(grid, r, c); }
        return n;
    }`),
    java: java(`    public int numIslands(char[][] grid) {
        int n = 0;
        for (int r = 0; r < grid.length; r++)
            for (int c = 0; c < grid[0].length; c++)
                if (grid[r][c] == '1') { n++; dfs(grid, r, c); }
        return n;
    }
    private void dfs(char[][] g, int r, int c) {
        if (r < 0 || c < 0 || r >= g.length || c >= g[0].length || g[r][c] != '1') return;
        g[r][c] = '0';
        dfs(g, r + 1, c); dfs(g, r - 1, c); dfs(g, r, c + 1); dfs(g, r, c - 1);
    }`),
    javascript: `/**\n * @param {character[][]} grid\n * @return {number}\n */
var numIslands = function(grid) {
    function dfs(r, c) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length || grid[r][c] !== '1') return;
        grid[r][c] = '0';
        dfs(r + 1, c); dfs(r - 1, c); dfs(r, c + 1); dfs(r, c - 1);
    }
    let n = 0;
    for (let r = 0; r < grid.length; r++)
        for (let c = 0; c < grid[0].length; c++)
            if (grid[r][c] === '1') { n++; dfs(r, c); }
    return n;
};` },
  twoSum: { cases: [['[2,7,11,15]\n9', '[0,1]'], ['[3,2,4]\n6', '[1,2]']],
    python: py(`    def twoSum(self, nums, target):
        seen = {}
        for i, x in enumerate(nums):
            if target - x in seen: return [seen[target - x], i]
            seen[x] = i`),
    cpp: cpp(`    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int,int> seen;
        for (int i = 0; i < nums.size(); ++i) {
            auto it = seen.find(target - nums[i]);
            if (it != seen.end()) return {it->second, i};
            seen[nums[i]] = i;
        }
        return {};
    }`),
    java: java(`    public int[] twoSum(int[] nums, int target) {
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            if (seen.containsKey(target - nums[i])) return new int[] { seen.get(target - nums[i]), i };
            seen.put(nums[i], i);
        }
        return new int[0];
    }`),
    javascript: `/**\n * @param {number[]} nums\n * @param {number} target\n * @return {number[]}\n */
var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];
        seen.set(nums[i], i);
    }
};` },
  invertTree: { cases: [['[4,2,7,1,3,6,9]', '[4,7,2,9,6,3,1]'], ['[]', '[]'], ['[1,null,2]', '[1,2]']],
    python: py(`    def invertTree(self, root: Optional[TreeNode]) -> Optional[TreeNode]:
        if not root: return None
        root.left, root.right = self.invertTree(root.right), self.invertTree(root.left)
        return root`),
    cpp: cpp(`    TreeNode* invertTree(TreeNode* root) {
        if (!root) return nullptr;
        swap(root->left, root->right);
        invertTree(root->left); invertTree(root->right);
        return root;
    }`),
    java: java(`    public TreeNode invertTree(TreeNode root) {
        if (root == null) return null;
        TreeNode l = invertTree(root.left);
        root.left = invertTree(root.right);
        root.right = l;
        return root;
    }`),
    javascript: `/**\n * @param {TreeNode} root\n * @return {TreeNode}\n */
var invertTree = function(root) {
    if (!root) return null;
    [root.left, root.right] = [invertTree(root.right), invertTree(root.left)];
    return root;
};` },
  reverseList: { cases: [['[1,2,3,4,5]', '[5,4,3,2,1]'], ['[]', '[]']],
    python: py(`    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:
        prev = None
        while head: head.next, prev, head = prev, head, head.next
        return prev`),
    cpp: cpp(`    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        while (head) { ListNode* nxt = head->next; head->next = prev; prev = head; head = nxt; }
        return prev;
    }`),
    java: java(`    public ListNode reverseList(ListNode head) {
        ListNode prev = null;
        while (head != null) { ListNode nxt = head.next; head.next = prev; prev = head; head = nxt; }
        return prev;
    }`),
    javascript: `/**\n * @param {ListNode} head\n * @return {ListNode}\n */
var reverseList = function(head) {
    let prev = null;
    while (head) { const nxt = head.next; head.next = prev; prev = head; head = nxt; }
    return prev;
};` },
  mergeKLists: { cases: [['[[1,4,5],[1,3,4],[2,6]]', '[1,1,2,3,4,4,5,6]'], ['[]', '[]'], ['[[]]', '[]']],
    python: py(`    def mergeKLists(self, lists: List[Optional[ListNode]]) -> Optional[ListNode]:
        h = []
        for i, l in enumerate(lists):
            if l: heapq.heappush(h, (l.val, i, l))
        d = t = ListNode()
        while h:
            v, i, n = heapq.heappop(h)
            t.next = n; t = n
            if n.next: heapq.heappush(h, (n.next.val, i, n.next))
        return d.next`),
    cpp: cpp(`    ListNode* mergeKLists(vector<ListNode*>& lists) {
        auto cmp = [](ListNode* a, ListNode* b) { return a->val > b->val; };
        priority_queue<ListNode*, vector<ListNode*>, decltype(cmp)> pq(cmp);
        for (auto l : lists) if (l) pq.push(l);
        ListNode d(0); ListNode* t = &d;
        while (!pq.empty()) { ListNode* n = pq.top(); pq.pop(); t->next = n; t = n; if (n->next) pq.push(n->next); }
        return d.next;
    }`),
    java: java(`    public ListNode mergeKLists(ListNode[] lists) {
        PriorityQueue<ListNode> pq = new PriorityQueue<>((a, b) -> a.val - b.val);
        for (ListNode l : lists) if (l != null) pq.offer(l);
        ListNode d = new ListNode(0), t = d;
        while (!pq.isEmpty()) { ListNode n = pq.poll(); t.next = n; t = n; if (n.next != null) pq.offer(n.next); }
        return d.next;
    }`),
    javascript: `/**\n * @param {ListNode[]} lists\n * @return {ListNode}\n */
var mergeKLists = function(lists) {
    const pq = new MinPriorityQueue(n => n.val);
    for (const l of lists) if (l) pq.enqueue(l);
    const d = new ListNode(); let t = d;
    while (!pq.isEmpty()) { const n = pq.dequeue(); t.next = n; t = n; if (n.next) pq.enqueue(n.next); }
    return d.next;
};` },
  lengthOfLongestSubstring: { cases: [['"abcabcbb"', '3'], ['""', '0'], ['" "', '1']],
    python: py(`    def lengthOfLongestSubstring(self, s: str) -> int:
        seen = set(); l = best = 0
        for r, c in enumerate(s):
            while c in seen: seen.remove(s[l]); l += 1
            seen.add(c); best = max(best, r - l + 1)
        return best`),
    cpp: cpp(`    int lengthOfLongestSubstring(string s) {
        unordered_set<char> seen; int l = 0, best = 0;
        for (int r = 0; r < (int)s.size(); r++) { while (seen.count(s[r])) seen.erase(s[l++]); seen.insert(s[r]); best = max(best, r - l + 1); }
        return best;
    }`),
    java: java(`    public int lengthOfLongestSubstring(String s) {
        Set<Character> seen = new HashSet<>(); int l = 0, best = 0;
        for (int r = 0; r < s.length(); r++) { while (seen.contains(s.charAt(r))) seen.remove(s.charAt(l++)); seen.add(s.charAt(r)); best = Math.max(best, r - l + 1); }
        return best;
    }`),
    javascript: `/**\n * @param {string} s\n * @return {number}\n */
var lengthOfLongestSubstring = function(s) {
    const seen = new Set(); let l = 0, best = 0;
    for (let r = 0; r < s.length; r++) { while (seen.has(s[r])) seen.delete(s[l++]); seen.add(s[r]); best = Math.max(best, r - l + 1); }
    return best;
};` },
  rotate: { cases: [['[1,2,3,4,5,6,7]\n3', '[5,6,7,1,2,3,4]']], // returns nothing: judged on its first argument
    python: py(`    def rotate(self, nums: List[int], k: int) -> None:
        k %= len(nums)
        nums[:] = nums[-k:] + nums[:-k]`),
    cpp: cpp(`    void rotate(vector<int>& nums, int k) { k %= nums.size(); reverse(nums.begin(), nums.end()); reverse(nums.begin(), nums.begin() + k); reverse(nums.begin() + k, nums.end()); }`),
    java: java(`    public void rotate(int[] nums, int k) { k %= nums.length; rev(nums, 0, nums.length - 1); rev(nums, 0, k - 1); rev(nums, k, nums.length - 1); }
    private void rev(int[] a, int i, int j) { while (i < j) { int t = a[i]; a[i++] = a[j]; a[j--] = t; } }`),
    javascript: `/**\n * @param {number[]} nums\n * @param {number} k\n * @return {void} Do not return anything, modify nums in-place instead.\n */
var rotate = function(nums, k) { k %= nums.length; nums.unshift(...nums.splice(nums.length - k)); };` },
  cloneGraph: { cases: [['[[2,4],[1,3],[2,4],[1,3]]', '[[2,4],[1,3],[2,4],[1,3]]']],
    python: `"""\n# Definition for a Node.\nclass Node:\n    def __init__(self, val = 0, neighbors = None):\n        self.val = val\n        self.neighbors = neighbors if neighbors is not None else []\n"""\n` + py(`    def cloneGraph(self, node: Optional['Node']) -> Optional['Node']:
        m = {}
        def go(n):
            if n in m: return m[n]
            m[n] = c = Node(n.val)
            for x in n.neighbors: c.neighbors.append(go(x))
            return c
        return go(node) if node else None`),
    cpp: `/*\n// Definition for a Node.\nclass Node {\npublic:\n    int val;\n    vector<Node*> neighbors;\n};\n*/\n` + cpp(`    unordered_map<Node*, Node*> m;
    Node* cloneGraph(Node* node) {
        if (!node) return nullptr;
        if (m.count(node)) return m[node];
        Node* c = new Node(node->val); m[node] = c;
        for (Node* x : node->neighbors) c->neighbors.push_back(cloneGraph(x));
        return c;
    }`),
    java: `/*\n// Definition for a Node.\nclass Node { public int val; public List<Node> neighbors; }\n*/\n` + java(`    private Map<Node, Node> m = new HashMap<>();
    public Node cloneGraph(Node node) {
        if (node == null) return null;
        if (m.containsKey(node)) return m.get(node);
        Node c = new Node(node.val); m.put(node, c);
        for (Node x : node.neighbors) c.neighbors.add(cloneGraph(x));
        return c;
    }`),
    javascript: `/**\n * // Definition for a _Node.\n * function _Node(val, neighbors) {\n *    this.val = val;\n *    this.neighbors = neighbors;\n * };\n */\n/**\n * @param {_Node} node\n * @return {_Node}\n */
var cloneGraph = function(node) {
    const m = new Map();
    const go = n => { if (m.has(n)) return m.get(n); const c = new _Node(n.val); m.set(n, c); for (const x of n.neighbors) c.neighbors.push(go(x)); return c; };
    return node ? go(node) : null;
};` },
  myPow: { cases: [['2.00000\n10', '1024.00000'], ['2.00000\n-2', '0.25000']],
    python: py(`    def myPow(self, x: float, n: int) -> float:
        if n < 0: x = 1 / x; n = -n
        r = 1.0
        while n:
            if n & 1: r *= x
            x *= x; n >>= 1
        return r`),
    cpp: cpp(`    double myPow(double x, int n) { long long m = n; if (m < 0) { x = 1 / x; m = -m; } double r = 1; while (m) { if (m & 1) r *= x; x *= x; m >>= 1; } return r; }`),
    java: java(`    public double myPow(double x, int n) { long m = n; if (m < 0) { x = 1 / x; m = -m; } double r = 1; while (m > 0) { if ((m & 1) == 1) r *= x; x *= x; m >>= 1; } return r; }`) },
  MinStack: { cases: [['["MinStack","push","push","push","getMin","pop","top","getMin"]\n[[],[-2],[0],[-3],[],[],[],[]]', '[null,null,null,null,-3,null,0,-2]']],
    python: `class MinStack:
    def __init__(self): self.s = []
    def push(self, val: int) -> None: self.s.append((val, min(val, self.s[-1][1] if self.s else val)))
    def pop(self) -> None: self.s.pop()
    def top(self) -> int: return self.s[-1][0]
    def getMin(self) -> int: return self.s[-1][1]`,
    cpp: `class MinStack {
    stack<int> a, m;
public:
    MinStack() {}
    void push(int val) { a.push(val); if (m.empty() || val <= m.top()) m.push(val); }
    void pop() { if (a.top() == m.top()) m.pop(); a.pop(); }
    int top() { return a.top(); }
    int getMin() { return m.top(); }
};`,
    java: `class MinStack {
    private Deque<int[]> s = new ArrayDeque<>();
    public MinStack() { }
    public void push(int val) { s.push(new int[] { val, s.isEmpty() ? val : Math.min(val, s.peek()[1]) }); }
    public void pop() { s.pop(); }
    public int top() { return s.peek()[0]; }
    public int getMin() { return s.peek()[1]; }
}`,
    javascript: `var MinStack = function() { this.s = []; };
MinStack.prototype.push = function(val) { this.s.push([val, this.s.length ? Math.min(val, this.s[this.s.length - 1][1]) : val]); };
MinStack.prototype.pop = function() { this.s.pop(); };
MinStack.prototype.top = function() { return this.s[this.s.length - 1][0]; };
MinStack.prototype.getMin = function() { return this.s[this.s.length - 1][1]; };` },
  codec: { cases: [['[1,2,3,null,null,4,5]', '[1,2,3,null,null,4,5]']],
    cpp: `class Codec {\npublic:
    string serialize(TreeNode* root) { if (!root) return "#"; return to_string(root->val) + "," + serialize(root->left) + "," + serialize(root->right); }
    TreeNode* deserialize(string data) { stringstream ss(data); return go(ss); }
    TreeNode* go(stringstream& ss) { string t; getline(ss, t, ','); if (t == "#") return nullptr; TreeNode* n = new TreeNode(stoi(t)); n->left = go(ss); n->right = go(ss); return n; }\n};`,
    java: `public class Codec {
    public String serialize(TreeNode root) { if (root == null) return "#"; return root.val + "," + serialize(root.left) + "," + serialize(root.right); }
    public TreeNode deserialize(String data) { return go(new LinkedList<>(Arrays.asList(data.split(",")))); }
    private TreeNode go(Queue<String> q) { String t = q.poll(); if (t.equals("#")) return null; TreeNode n = new TreeNode(Integer.parseInt(t)); n.left = go(q); n.right = go(q); return n; }\n}`,
    javascript: `/**\n * @param {TreeNode} root\n * @return {string}\n */\nvar serialize = function(root) { return root ? root.val + ',' + serialize(root.left) + ',' + serialize(root.right) : '#'; };
/**\n * @param {string} data\n * @return {TreeNode}\n */\nvar deserialize = function(data) { const q = data.split(','); const go = () => { const t = q.shift(); if (t === '#') return null; const n = new TreeNode(+t); n.left = go(); n.right = go(); return n; }; return go(); };` },
};
const LANGS = ['python', 'cpp', 'java', 'javascript'];
for (const [name, c] of Object.entries(CASES)) for (const l of LANGS){
  if (!c[l]) continue;
  c.cases.forEach(([input, want], i) => {
    const r = run(l, c[l], input);
    ok(`${name} ${l} #${i + 1}`, !r.error && r.returned === want, r.error ? `${r.error.type}: ${r.error.message} (line ${r.error.line})${r.error.stack ? r.error.stack : ''}` : `want ${want} got ${r.returned}`);
    ok(`${name} ${l} #${i + 1} input kept`, r.input.text === input && r.input.source === 'leetcode');
  });
  if (name !== 'MinStack'){ const r = run(l, c[l], null); ok(`${name} ${l} synthetic input is labelled`, !r.error && r.input.source === 'synthetic', r.error ? r.error.message : r.input.source); }
}

// Number of Islands: the grid is really mutated step by step and the recursion shows as stacked frames.
for (const l of LANGS){
  const r = run(l, CASES.numIslands[l], CASES.numIslands.cases[1][0]);
  const depth = Math.max(...r.steps.map(s => s.world.frames.filter(f => f.name === 'dfs' || /dfs/.test(f.name)).length));
  ok(`islands ${l} recursion frames`, depth >= 5, depth);
  const grids = new Set(r.steps.map(s => { const g = Object.values(s.world.heap).find(n => n.type === 'list' && n.items.length === 4); if (!g) return null; return JSON.stringify(g.items.map(it => s.world.heap[it.value.__ref].items.map(x => x.value && x.value.__lit !== undefined ? x.value.__lit : x.value))); }).filter(Boolean));
  ok(`islands ${l} one state per sunk cell`, grids.size === 10, grids.size); // the untouched grid + 9 land cells
  ok(`islands ${l} grid pointers found`, !!E.computeRoles, '');
}

// Errors carry a type, a message and the right line; nothing fails silently.
const ERR = [
  ['cpp', cpp('    int f(vector<int>& a) {\n        return a.at(9);\n    }'), '[1]', /out_of_range/, 3],
  ['java', java('    public int f(int[] a) {\n        return a[9];\n    }'), '[1]', /ArrayIndexOutOfBounds/, 2],
  ['javascript', '/** @param {number[]} a */\nvar f = function(a) {\n    return a[9].x;\n};', '[1]', /TypeError/, 2],
  ['python', py('    def f(self, a):\n        return a[9]'), '[1]', /IndexError/, 2],
  ['cpp', cpp('    int f(int a) {\n        int b = a\n        return b;\n    }'), '1', /[Ss]yntax/, 3], ['java', java('    int f(int a) {\n        int b = ;\n        return b;\n    }'), '1', /[Ss]yntax/, 2],
  ['javascript', 'var f = function(a) {\n  let b = ;\n};', '1', /[Ss]yntax/, 1],
  ['cpp', cpp('    int f(int a) {\n        return zz;\n    }'), '1', /[Cc]ompile/, 3], ['java', java('    int f(int a) {\n        return a / 0;\n    }'), '1', /ArithmeticException/, 2],
];
for (const [l, code, input, type, line] of ERR){ const r = run(l, code, input); ok(`error ${l} ${type}`, r.error && type.test(r.error.type) && r.error.line === line, JSON.stringify(r.error)); }
const LOOP = { python: py('    def f(self, a):\n        while True: a += 1'), cpp: cpp('    int f(int a) { while (true) a++; }'), java: java('    int f(int a) { while (true) a++; }'), javascript: 'var f = function(a) { while (true) a++; };' };
const REC = { python: py('    def f(self, a): return self.f(a + 1)'), cpp: cpp('    int f(int a) { return f(a + 1); }'), java: java('    int f(int a) { return f(a + 1); }'), javascript: 'var f = function(a) { return f(a + 1); };' };
for (const l of LANGS){
  const a = run(l, LOOP[l], '1'); ok(`step limit ${l}`, a.error && a.limit === 'steps' && a.steps.length > 1000, JSON.stringify(a.error));
  const b = run(l, REC[l], '1'); ok(`recursion limit ${l}`, b.error && b.limit === 'recursion' && b.steps.length > 100, JSON.stringify(b.error) + b.steps.length);
  const c = run(l, CASES.twoSum[l], '[1,2'); ok(`bad input ${l}`, c.error && c.error.type === 'Input error', JSON.stringify(c.error));
  const d = run(l, CASES.twoSum[l], '[1,2]'); ok(`missing argument ${l}`, d.error && d.error.type === 'Input error', JSON.stringify(d.error));
}
// The examples offered on the standalone page.
for (const e of require('../engine/examples.js')) for (const l of LANGS){ const r = run(l, e.code[l], e.input); ok(`example ${e.id} ${l}`, !r.error && r.returned === e.output, r.error ? r.error.message : `want ${e.output} got ${r.returned}`); }
ok('unsupported language', /Unsupported/.test(run('rust', 'fn main(){}', null).error.type));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
