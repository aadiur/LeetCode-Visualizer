import heapq, math
from collections import deque, defaultdict, Counter
from typing import List, Optional
def ladder(b, e, words):
    ws = set(words); q = deque([(b, 1)])
    while q:
        w, d = q.popleft()
        if w == e: return d
        for i in range(len(w)):
            for c in 'abcdefghijklmnopqrstuvwxyz':
                n = w[:i] + c + w[i+1:]
                if n in ws: ws.remove(n); q.append((n, d+1))
    return 0
print(ladder("hit", "cog", ["hot", "dot", "dog", "lot", "log", "cog"]))
def dijkstra(n, edges, s):
    g = defaultdict(list)
    for u, v, w in edges: g[u].append((v, w))
    dist = {}; pq = [(0, s)]
    while pq:
        d, u = heapq.heappop(pq)
        if u in dist: continue
        dist[u] = d
        for v, w in g[u]:
            if v not in dist: heapq.heappush(pq, (d+w, v))
    return dist
print(dijkstra(5, [[0, 1, 4], [0, 2, 1], [2, 1, 2], [1, 3, 5]], 0))
def queens(n):
    res = []; cols, d1, d2 = set(), set(), set()
    def bt(r, board):
        if r == n: res.append(["".join(x) for x in board]); return
        for c in range(n):
            if c in cols or r-c in d1 or r+c in d2: continue
            cols.add(c); d1.add(r-c); d2.add(r+c); board[r][c] = 'Q'
            bt(r+1, board)
            cols.remove(c); d1.remove(r-c); d2.remove(r+c); board[r][c] = '.'
    bt(0, [['.']*n for _ in range(n)])
    return res
print(queens(4))
def lcs(a, b):
    dp = [[0]*(len(b)+1) for _ in range(len(a)+1)]
    for i, x in enumerate(a, 1):
        for j, y in enumerate(b, 1): dp[i][j] = dp[i-1][j-1]+1 if x == y else max(dp[i-1][j], dp[i][j-1])
    return dp[-1][-1]
print(lcs("abcde", "ace"))
class Trie:
    def __init__(self): self.root = {}
    def insert(self, w):
        n = self.root
        for c in w: n = n.setdefault(c, {})
        n['$'] = True
    def search(self, w):
        n = self.root
        for c in w:
            if c not in n: return False
            n = n[c]
        return '$' in n
t = Trie(); t.insert("app"); print(t.search("app"), t.search("ap"), t.root)
def topk(nums, k): return [x for x, _ in Counter(nums).most_common(k)]
print(topk([1, 1, 1, 2, 2, 3], 2))
class DSU:
    def __init__(self, n): self.p = list(range(n)); self.r = [1]*n
    def find(self, x):
        while self.p[x] != x: self.p[x] = self.p[self.p[x]]; x = self.p[x]
        return x
    def union(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b: return False
        if self.r[a] < self.r[b]: a, b = b, a
        self.p[b] = a; self.r[a] += self.r[b]; return True
u = DSU(5); print(u.union(0, 1), u.union(1, 2), u.union(0, 2), u.p, u.r)
def minwin(s, t):
    need = Counter(t); miss = len(t); i = 0; best = (math.inf, 0, 0)
    for j, c in enumerate(s):
        if need[c] > 0: miss -= 1
        need[c] -= 1
        while miss == 0:
            best = min(best, (j-i+1, i, j+1)); need[s[i]] += 1
            if need[s[i]] > 0: miss += 1
            i += 1
    return s[best[1]:best[2]]
print(minwin("ADOBECODEBANC", "ABC"))
tree = [0]*9
def upd(i, v):
    while i < 9: tree[i] += v; i += i & -i
for i, v in enumerate([3, 2, 5, 1], 1): upd(i, v)
print(tree)
def rotate(m): m[:] = [list(r) for r in zip(*m[::-1])]; return m
print(rotate([[1, 2], [3, 4]]))
