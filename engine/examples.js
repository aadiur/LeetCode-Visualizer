"use strict";
(function(){
/* Examples for the standalone page. They run through the same engine as any other code;
   tests/testcases_test.js checks every one of them in every language. */
const EX = [
{ id: 'islands', title: 'Number of Islands (grid, recursion)', input: '[["1","1","0","0"],["1","0","0","1"],["0","0","1","1"]]', output: '2', code: {
python: `class Solution:
    def numIslands(self, grid: List[List[str]]) -> int:
        count = 0
        for r in range(len(grid)):
            for c in range(len(grid[0])):
                if grid[r][c] == "1":
                    count += 1
                    self.sink(grid, r, c)
        return count

    def sink(self, grid, r, c):
        if r < 0 or c < 0 or r >= len(grid) or c >= len(grid[0]):
            return
        if grid[r][c] != "1":
            return
        grid[r][c] = "0"
        self.sink(grid, r + 1, c)
        self.sink(grid, r - 1, c)
        self.sink(grid, r, c + 1)
        self.sink(grid, r, c - 1)
`,
cpp: `class Solution {
public:
    int numIslands(vector<vector<char>>& grid) {
        int count = 0;
        for (int r = 0; r < grid.size(); r++) {
            for (int c = 0; c < grid[0].size(); c++) {
                if (grid[r][c] == '1') {
                    count++;
                    sink(grid, r, c);
                }
            }
        }
        return count;
    }

private:
    void sink(vector<vector<char>>& grid, int r, int c) {
        if (r < 0 || c < 0 || r >= grid.size() || c >= grid[0].size()) return;
        if (grid[r][c] != '1') return;
        grid[r][c] = '0';
        sink(grid, r + 1, c);
        sink(grid, r - 1, c);
        sink(grid, r, c + 1);
        sink(grid, r, c - 1);
    }
};
`,
java: `class Solution {
    public int numIslands(char[][] grid) {
        int count = 0;
        for (int r = 0; r < grid.length; r++) {
            for (int c = 0; c < grid[0].length; c++) {
                if (grid[r][c] == '1') {
                    count++;
                    sink(grid, r, c);
                }
            }
        }
        return count;
    }

    private void sink(char[][] grid, int r, int c) {
        if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length) return;
        if (grid[r][c] != '1') return;
        grid[r][c] = '0';
        sink(grid, r + 1, c);
        sink(grid, r - 1, c);
        sink(grid, r, c + 1);
        sink(grid, r, c - 1);
    }
}
`,
javascript: `/**
 * @param {character[][]} grid
 * @return {number}
 */
var numIslands = function(grid) {
    let count = 0;
    for (let r = 0; r < grid.length; r++) {
        for (let c = 0; c < grid[0].length; c++) {
            if (grid[r][c] === '1') {
                count++;
                sink(grid, r, c);
            }
        }
    }
    return count;
};

function sink(grid, r, c) {
    if (r < 0 || c < 0 || r >= grid.length || c >= grid[0].length) return;
    if (grid[r][c] !== '1') return;
    grid[r][c] = '0';
    sink(grid, r + 1, c);
    sink(grid, r - 1, c);
    sink(grid, r, c + 1);
    sink(grid, r, c - 1);
}
` } },
{ id: 'twosum', title: 'Two Sum (hash map)', input: '[3,8,11,2,7,15]\n9', output: '[3,4]', code: {
python: `class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen = {}
        for i, x in enumerate(nums):
            need = target - x
            if need in seen:
                return [seen[need], i]
            seen[x] = i
        return []
`,
cpp: `class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) {
        unordered_map<int, int> seen;
        for (int i = 0; i < nums.size(); i++) {
            int need = target - nums[i];
            if (seen.count(need)) return {seen[need], i};
            seen[nums[i]] = i;
        }
        return {};
    }
};
`,
java: `class Solution {
    public int[] twoSum(int[] nums, int target) {
        Map<Integer, Integer> seen = new HashMap<>();
        for (int i = 0; i < nums.length; i++) {
            int need = target - nums[i];
            if (seen.containsKey(need)) return new int[]{seen.get(need), i};
            seen.put(nums[i], i);
        }
        return new int[0];
    }
}
`,
javascript: `/**
 * @param {number[]} nums
 * @param {number} target
 * @return {number[]}
 */
var twoSum = function(nums, target) {
    const seen = new Map();
    for (let i = 0; i < nums.length; i++) {
        const need = target - nums[i];
        if (seen.has(need)) return [seen.get(need), i];
        seen.set(nums[i], i);
    }
    return [];
};
` } },
{ id: 'parens', title: 'Valid Parentheses (stack)', input: '"{[()]}[]"', output: 'true', code: {
python: `class Solution:
    def isValid(self, s: str) -> bool:
        pairs = {")": "(", "]": "[", "}": "{"}
        stack = []
        for i in range(len(s)):
            if s[i] not in pairs:
                stack.append(s[i])
            elif not stack or stack.pop() != pairs[s[i]]:
                return False
        return not stack
`,
cpp: `class Solution {
public:
    bool isValid(string s) {
        unordered_map<char, char> pairs = {{')', '('}, {']', '['}, {'}', '{'}};
        stack<char> open;
        for (int i = 0; i < s.size(); i++) {
            if (!pairs.count(s[i])) {
                open.push(s[i]);
            } else {
                if (open.empty() || open.top() != pairs[s[i]]) return false;
                open.pop();
            }
        }
        return open.empty();
    }
};
`,
java: `class Solution {
    public boolean isValid(String s) {
        Map<Character, Character> pairs = Map.of(')', '(', ']', '[', '}', '{');
        Deque<Character> open = new ArrayDeque<>();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (!pairs.containsKey(c)) {
                open.push(c);
            } else if (open.isEmpty() || !open.pop().equals(pairs.get(c))) {
                return false;
            }
        }
        return open.isEmpty();
    }
}
`,
javascript: `/**
 * @param {string} s
 * @return {boolean}
 */
var isValid = function(s) {
    const pairs = { ')': '(', ']': '[', '}': '{' };
    const open = [];
    for (let i = 0; i < s.length; i++) {
        if (!(s[i] in pairs)) {
            open.push(s[i]);
        } else if (open.pop() !== pairs[s[i]]) {
            return false;
        }
    }
    return open.length === 0;
};
` } },
{ id: 'reverse', title: 'Reverse Linked List (pointers)', input: '[1,2,3,4,5]', output: '[5,4,3,2,1]', code: {
python: `class Solution:
    def reverseList(self, head: Optional[ListNode]) -> Optional[ListNode]:
        prev = None
        curr = head
        while curr:
            after = curr.next
            curr.next = prev
            prev = curr
            curr = after
        return prev
`,
cpp: `class Solution {
public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        ListNode* curr = head;
        while (curr) {
            ListNode* after = curr->next;
            curr->next = prev;
            prev = curr;
            curr = after;
        }
        return prev;
    }
};
`,
java: `class Solution {
    public ListNode reverseList(ListNode head) {
        ListNode prev = null;
        ListNode curr = head;
        while (curr != null) {
            ListNode after = curr.next;
            curr.next = prev;
            prev = curr;
            curr = after;
        }
        return prev;
    }
}
`,
javascript: `/**
 * @param {ListNode} head
 * @return {ListNode}
 */
var reverseList = function(head) {
    let prev = null;
    let curr = head;
    while (curr) {
        const after = curr.next;
        curr.next = prev;
        prev = curr;
        curr = after;
    }
    return prev;
};
` } },
{ id: 'levels', title: 'Level Order Traversal (tree, queue)', input: '[3,9,20,1,null,15,7]', output: '[[3],[9,20],[1,15,7]]', code: {
python: `from collections import deque

class Solution:
    def levelOrder(self, root: Optional[TreeNode]) -> List[List[int]]:
        levels = []
        queue = deque()
        if root:
            queue.append(root)
        while queue:
            level = []
            for _ in range(len(queue)):
                node = queue.popleft()
                level.append(node.val)
                if node.left:
                    queue.append(node.left)
                if node.right:
                    queue.append(node.right)
            levels.append(level)
        return levels
`,
cpp: `class Solution {
public:
    vector<vector<int>> levelOrder(TreeNode* root) {
        vector<vector<int>> levels;
        queue<TreeNode*> todo;
        if (root) todo.push(root);
        while (!todo.empty()) {
            vector<int> level;
            for (int n = todo.size(); n > 0; n--) {
                TreeNode* node = todo.front();
                todo.pop();
                level.push_back(node->val);
                if (node->left) todo.push(node->left);
                if (node->right) todo.push(node->right);
            }
            levels.push_back(level);
        }
        return levels;
    }
};
`,
java: `class Solution {
    public List<List<Integer>> levelOrder(TreeNode root) {
        List<List<Integer>> levels = new ArrayList<>();
        Queue<TreeNode> todo = new LinkedList<>();
        if (root != null) todo.offer(root);
        while (!todo.isEmpty()) {
            List<Integer> level = new ArrayList<>();
            for (int n = todo.size(); n > 0; n--) {
                TreeNode node = todo.poll();
                level.add(node.val);
                if (node.left != null) todo.offer(node.left);
                if (node.right != null) todo.offer(node.right);
            }
            levels.add(level);
        }
        return levels;
    }
}
`,
javascript: `/**
 * @param {TreeNode} root
 * @return {number[][]}
 */
var levelOrder = function(root) {
    const levels = [];
    const todo = [];
    if (root) todo.push(root);
    while (todo.length) {
        const level = [];
        for (let n = todo.length; n > 0; n--) {
            const node = todo.shift();
            level.push(node.val);
            if (node.left) todo.push(node.left);
            if (node.right) todo.push(node.right);
        }
        levels.push(level);
    }
    return levels;
};
` } },
{ id: 'path', title: 'Find Path in a Graph (BFS)', input: '6\n[[0,1],[0,2],[1,3],[2,4],[4,5]]\n0\n5', output: 'true', code: {
python: `from collections import deque

class Solution:
    def validPath(self, n: int, edges: List[List[int]], source: int, destination: int) -> bool:
        graph = [[] for _ in range(n)]
        for a, b in edges:
            graph[a].append(b)
            graph[b].append(a)
        seen = {source}
        queue = deque([source])
        while queue:
            node = queue.popleft()
            if node == destination:
                return True
            for other in graph[node]:
                if other not in seen:
                    seen.add(other)
                    queue.append(other)
        return False
`,
cpp: `class Solution {
public:
    bool validPath(int n, vector<vector<int>>& edges, int source, int destination) {
        vector<vector<int>> graph(n);
        for (auto& e : edges) {
            graph[e[0]].push_back(e[1]);
            graph[e[1]].push_back(e[0]);
        }
        unordered_set<int> seen = {source};
        queue<int> todo;
        todo.push(source);
        while (!todo.empty()) {
            int node = todo.front();
            todo.pop();
            if (node == destination) return true;
            for (int other : graph[node]) {
                if (seen.insert(other).second) todo.push(other);
            }
        }
        return false;
    }
};
`,
java: `class Solution {
    public boolean validPath(int n, int[][] edges, int source, int destination) {
        List<List<Integer>> graph = new ArrayList<>();
        for (int i = 0; i < n; i++) graph.add(new ArrayList<>());
        for (int[] e : edges) {
            graph.get(e[0]).add(e[1]);
            graph.get(e[1]).add(e[0]);
        }
        Set<Integer> seen = new HashSet<>();
        Queue<Integer> todo = new LinkedList<>();
        seen.add(source);
        todo.offer(source);
        while (!todo.isEmpty()) {
            int node = todo.poll();
            if (node == destination) return true;
            for (int other : graph.get(node)) {
                if (seen.add(other)) todo.offer(other);
            }
        }
        return false;
    }
}
`,
javascript: `/**
 * @param {number} n
 * @param {number[][]} edges
 * @param {number} source
 * @param {number} destination
 * @return {boolean}
 */
var validPath = function(n, edges, source, destination) {
    const graph = Array.from({ length: n }, () => []);
    for (const [a, b] of edges) {
        graph[a].push(b);
        graph[b].push(a);
    }
    const seen = new Set([source]);
    const todo = [source];
    while (todo.length) {
        const node = todo.shift();
        if (node === destination) return true;
        for (const other of graph[node]) {
            if (!seen.has(other)) {
                seen.add(other);
                todo.push(other);
            }
        }
    }
    return false;
};
` } },
{ id: 'kth', title: 'Kth Largest Element (heap)', input: '[3,2,1,5,6,4]\n2', output: '5', code: {
python: `import heapq

class Solution:
    def findKthLargest(self, nums: List[int], k: int) -> int:
        heap = []
        for x in nums:
            heapq.heappush(heap, x)
            if len(heap) > k:
                heapq.heappop(heap)
        return heap[0]
`,
cpp: `class Solution {
public:
    int findKthLargest(vector<int>& nums, int k) {
        priority_queue<int, vector<int>, greater<int>> heap;
        for (int x : nums) {
            heap.push(x);
            if (heap.size() > k) heap.pop();
        }
        return heap.top();
    }
};
`,
java: `class Solution {
    public int findKthLargest(int[] nums, int k) {
        PriorityQueue<Integer> heap = new PriorityQueue<>();
        for (int x : nums) {
            heap.offer(x);
            if (heap.size() > k) heap.poll();
        }
        return heap.peek();
    }
}
`,
javascript: `/**
 * @param {number[]} nums
 * @param {number} k
 * @return {number}
 */
var findKthLargest = function(nums, k) {
    const heap = new MinPriorityQueue();
    for (const x of nums) {
        heap.enqueue(x);
        if (heap.size() > k) heap.dequeue();
    }
    return heap.front();
};
` } },
{ id: 'subsets', title: 'Subsets (backtracking)', input: '[1,2,3]', output: '[[],[1],[1,2],[1,2,3],[1,3],[2],[2,3],[3]]', code: {
python: `class Solution:
    def subsets(self, nums: List[int]) -> List[List[int]]:
        result = []
        path = []

        def explore(start):
            result.append(path[:])
            for i in range(start, len(nums)):
                path.append(nums[i])
                explore(i + 1)
                path.pop()

        explore(0)
        return result
`,
cpp: `class Solution {
    vector<vector<int>> result;
    vector<int> path;

    void explore(vector<int>& nums, int start) {
        result.push_back(path);
        for (int i = start; i < nums.size(); i++) {
            path.push_back(nums[i]);
            explore(nums, i + 1);
            path.pop_back();
        }
    }

public:
    vector<vector<int>> subsets(vector<int>& nums) {
        explore(nums, 0);
        return result;
    }
};
`,
java: `class Solution {
    public List<List<Integer>> subsets(int[] nums) {
        List<List<Integer>> result = new ArrayList<>();
        explore(nums, 0, new ArrayList<>(), result);
        return result;
    }

    private void explore(int[] nums, int start, List<Integer> path, List<List<Integer>> result) {
        result.add(new ArrayList<>(path));
        for (int i = start; i < nums.length; i++) {
            path.add(nums[i]);
            explore(nums, i + 1, path, result);
            path.remove(path.size() - 1);
        }
    }
}
`,
javascript: `/**
 * @param {number[]} nums
 * @return {number[][]}
 */
var subsets = function(nums) {
    const result = [];
    const path = [];
    const explore = start => {
        result.push([...path]);
        for (let i = start; i < nums.length; i++) {
            path.push(nums[i]);
            explore(i + 1);
            path.pop();
        }
    };
    explore(0);
    return result;
};
` } },
];
if (typeof module !== 'undefined') module.exports = EX;
else self.VizExamples = EX;
})();
