#include <bits/stdc++.h>
using namespace std;
struct TreeNode { int val; TreeNode* left; TreeNode* right; TreeNode(int x) : val(x), left(nullptr), right(nullptr) {} };
struct ListNode { int val; ListNode* next; ListNode() : val(0), next(nullptr) {} ListNode(int x) : val(x), next(nullptr) {} ListNode(int x, ListNode* n) : val(x), next(n) {} };
class Solution {
public:
    vector<int> twoSum(vector<int>& nums, int target) { unordered_map<int, int> seen; for (int i = 0; i < nums.size(); ++i) { auto it = seen.find(target - nums[i]); if (it != seen.end()) return {it->second, i}; seen[nums[i]] = i; } return {}; }
    int lengthOfLongestSubstring(string s) { vector<int> last(128, -1); int best = 0, st = 0; for (int i = 0; i < s.size(); i++) { if (last[s[i]] >= st) st = last[s[i]] + 1; last[s[i]] = i; best = max(best, i - st + 1); } return best; }
    ListNode* reverseList(ListNode* head) { ListNode *prev = nullptr, *cur = head; while (cur) { ListNode* nx = cur->next; cur->next = prev; prev = cur; cur = nx; } return prev; }
    ListNode* merge(ListNode* a, ListNode* b) { ListNode d; ListNode* t = &d; while (a && b) { if (a->val <= b->val) { t->next = a; a = a->next; } else { t->next = b; b = b->next; } t = t->next; } t->next = a ? a : b; return d.next; }
    ListNode* mergeK(vector<ListNode*>& ls) { auto cmp = [](ListNode* a, ListNode* b) { return a->val > b->val; }; priority_queue<ListNode*, vector<ListNode*>, decltype(cmp)> pq(cmp); for (auto l : ls) if (l) pq.push(l); ListNode* dummy = new ListNode(0); ListNode* t = dummy; while (!pq.empty()) { ListNode* n = pq.top(); pq.pop(); t->next = n; t = n; if (n->next) pq.push(n->next); } return dummy->next; }
    vector<vector<int>> levelOrder(TreeNode* root) { vector<vector<int>> res; if (!root) return res; queue<TreeNode*> q; q.push(root); while (!q.empty()) { int sz = q.size(); vector<int> lvl; for (int i = 0; i < sz; i++) { TreeNode* n = q.front(); q.pop(); lvl.push_back(n->val); if (n->left) q.push(n->left); if (n->right) q.push(n->right); } res.push_back(lvl); } return res; }
    TreeNode* insert(TreeNode* r, int v) { if (!r) return new TreeNode(v); if (v < r->val) r->left = insert(r->left, v); else r->right = insert(r->right, v); return r; }
    void inorder(TreeNode* r, vector<int>& out) { if (!r) return; inorder(r->left, out); out.push_back(r->val); inorder(r->right, out); }
    vector<vector<int>> permute(vector<int>& nums) { vector<vector<int>> res; bt(nums, 0, res); return res; }
    int ladder(string b, string e, vector<string>& wl) { unordered_set<string> d(wl.begin(), wl.end()); queue<pair<string, int>> q; q.push({b, 1}); while (!q.empty()) { auto [w, s] = q.front(); q.pop(); if (w == e) return s; for (int i = 0; i < w.size(); i++) { string t = w; for (char c = 'a'; c <= 'z'; c++) { t[i] = c; if (d.erase(t)) q.push({t, s + 1}); } } } return 0; }
    int coinChange(vector<int>& coins, int amount) { vector<int> dp(amount + 1, INT_MAX); dp[0] = 0; for (int i = 1; i <= amount; i++) for (int c : coins) if (c <= i && dp[i - c] != INT_MAX) dp[i] = min(dp[i], dp[i - c] + 1); return dp[amount] == INT_MAX ? -1 : dp[amount]; }
    int editDistance(const string& a, const string& b) { int m = a.size(), n = b.size(); vector<vector<int>> dp(m + 1, vector<int>(n + 1)); for (int i = 0; i <= m; i++) dp[i][0] = i; for (int j = 0; j <= n; j++) dp[0][j] = j; for (int i = 1; i <= m; i++) for (int j = 1; j <= n; j++) dp[i][j] = a[i - 1] == b[j - 1] ? dp[i - 1][j - 1] : 1 + min({dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]}); return dp[m][n]; }
    vector<int> dijkstra(int n, vector<vector<int>>& edges, int src) { vector<vector<pair<int, int>>> g(n); for (auto& e : edges) { g[e[0]].push_back({e[1], e[2]}); g[e[1]].emplace_back(e[0], e[2]); } vector<int> dist(n, INT_MAX); dist[src] = 0; priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> pq; pq.push({0, src}); while (!pq.empty()) { auto [d, u] = pq.top(); pq.pop(); if (d > dist[u]) continue; for (auto& [v, w] : g[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; pq.push({dist[v], v}); } } return dist; }
    bool canFinish(int n, vector<vector<int>>& pre) { vector<vector<int>> g(n); vector<int> in(n); for (auto& p : pre) { g[p[1]].push_back(p[0]); in[p[0]]++; } queue<int> q; for (int i = 0; i < n; i++) if (!in[i]) q.push(i); int c = 0; while (q.size()) { int u = q.front(); q.pop(); c++; for (int v : g[u]) if (--in[v] == 0) q.push(v); } return c == n; }
    vector<vector<string>> solveNQueens(int n) { vector<vector<string>> r; vector<string> b(n, string(n, '.')); q(b, 0, r); return r; }
    int trap(vector<int>& h) { int l = 0, r = h.size() - 1, lm = 0, rm = 0, res = 0; while (l < r) { if (h[l] < h[r]) { h[l] >= lm ? (lm = h[l]) : res += lm - h[l]; ++l; } else { h[r] >= rm ? (rm = h[r]) : res += rm - h[r]; --r; } } return res; }
    vector<int> maxWindow(vector<int>& a, int k) { deque<int> d; vector<int> r; for (int i = 0; i < a.size(); i++) { while (!d.empty() && a[d.back()] <= a[i]) d.pop_back(); d.push_back(i); if (d.front() <= i - k) d.pop_front(); if (i >= k - 1) r.push_back(a[d.front()]); } return r; }
    vector<vector<int>> mergeIv(vector<vector<int>>& iv) { sort(iv.begin(), iv.end()); vector<vector<int>> r; for (auto& x : iv) { if (r.empty() || r.back()[1] < x[0]) r.push_back(x); else r.back()[1] = max(r.back()[1], x[1]); } return r; }
private:
    void bt(vector<int>& a, int i, vector<vector<int>>& res) { if (i == a.size()) { res.push_back(a); return; } for (int j = i; j < a.size(); j++) { swap(a[i], a[j]); bt(a, i + 1, res); swap(a[i], a[j]); } }
    bool ok(vector<string>& b, int r, int c) { int n = b.size(); for (int i = 0; i < r; i++) { if (b[i][c] == 'Q') return false; int d = r - i; if (c - d >= 0 && b[i][c - d] == 'Q') return false; if (c + d < n && b[i][c + d] == 'Q') return false; } return true; }
    void q(vector<string>& b, int r, vector<vector<string>>& out) { if (r == b.size()) { out.push_back(b); return; } for (int c = 0; c < b.size(); c++) if (ok(b, r, c)) { b[r][c] = 'Q'; q(b, r + 1, out); b[r][c] = '.'; } }
};
template <class T> void pr(vector<T> v) { cout << "["; for (int i = 0; i < v.size(); i++) cout << (i ? "," : "") << v[i]; cout << "]"; }
template <class T> void pr2(vector<vector<T>> v) { for (auto& x : v) pr(x); cout << "\n"; }
void pl(ListNode* h) { for (; h; h = h->next) cout << h->val << "->"; cout << "null\n"; }
int main() {
    Solution s; vector<int> a = {2, 7, 11, 15}; pr(s.twoSum(a, 9)); cout << s.lengthOfLongestSubstring("abcabcbb") << "\n";
    ListNode* l = new ListNode(1, new ListNode(4, new ListNode(5))); ListNode* m = new ListNode(1, new ListNode(3)); pl(s.merge(l, m)); pl(s.reverseList(l)); vector<ListNode*> ks = {new ListNode(1, new ListNode(4)), new ListNode(2), nullptr, new ListNode(0, new ListNode(9))}; pl(s.mergeK(ks));
    TreeNode* r = nullptr; for (int x : {5, 2, 8, 1, 3, 9}) r = s.insert(r, x); pr2(s.levelOrder(r)); vector<int> io; s.inorder(r, io); pr(io); cout << "\n";
    vector<int> p = {1, 2, 3}; pr2(s.permute(p)); vector<string> wl = {"hot", "dot", "dog", "lot", "log", "cog"}; cout << s.ladder("hit", "cog", wl) << "\n"; vector<int> cs = {1, 2, 5}; cout << s.coinChange(cs, 11) << s.editDistance("horse", "ros") << "\n";
    vector<vector<int>> es = {{0, 1, 4}, {0, 2, 1}, {2, 1, 2}, {1, 3, 5}}; pr(s.dijkstra(4, es, 0)); vector<vector<int>> pre = {{1, 0}, {2, 1}, {0, 2}}; cout << s.canFinish(3, pre) << "\n"; pr2(s.solveNQueens(4)); vector<int> h = {0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1}; cout << s.trap(h) << "\n"; vector<int> w = {1, 3, -1, -3, 5, 3, 6, 7}; pr(s.maxWindow(w, 3)); vector<vector<int>> iv = {{8, 10}, {1, 3}, {2, 6}, {15, 18}}; pr2(s.mergeIv(iv));
}
