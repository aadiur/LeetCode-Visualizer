#include <bits/stdc++.h>
using namespace std;
template <typename T> void show(const T& v) { for (auto& x : v) cout << x << " "; cout << "\n"; }
int main() {
    vector<int> v = {5, 3, 8, 1}; vector<int> w = v; w.push_back(9); w[0] = 100; show(v); show(w);
    sort(v.begin(), v.end()); show(v); sort(v.rbegin(), v.rend()); show(v); sort(v.begin(), v.end(), greater<int>()); show(v);
    reverse(v.begin(), v.end()); v.insert(v.begin() + 1, 42); v.erase(v.begin()); show(v); v.erase(v.begin() + 1, v.end()); show(v);
    vector<vector<int>> g(3, vector<int>(4, 7)); g[1][2] = 0; for (auto& row : g) show(row); auto row = g[1]; row[0] = -1; cout << g[1][0] << "\n";
    for (auto& r2 : g) for (int& x : r2) x *= 2; show(g[0]);
    map<string, int> m; m["b"]++; m["a"] += 5; m["c"]; for (auto& [k, x] : m) cout << k << "=" << x << " "; cout << m.size() << "\n";
    for (auto it = m.begin(); it != m.end(); ++it) { it->second *= 2; cout << it->first << it->second << ","; } cout << "\n";
    if (m.find("zz") == m.end()) cout << "missing " << m.count("a") << "\n";
    m.erase("a"); cout << m.begin()->first << " " << m.rbegin()->first << "\n";
    unordered_map<int, int> um; for (int i = 0; i < 20; i++) um[i * 7 % 23] = i; for (auto& p : um) cout << p.first << ":" << p.second << " "; cout << "\n";
    unordered_map<string, vector<int>> us; vector<string> ws = {"eat", "tea", "tan", "ate", "nat", "bat"}; for (int i = 0; i < 6; i++) { string k = ws[i]; sort(k.begin(), k.end()); us[k].push_back(i); }
    for (auto& [k, x] : us) { cout << k << ": "; show(x); }
    unordered_set<int> st(v.begin(), v.end()); st.insert(5); st.insert(5); st.insert(-3); cout << st.size() << " " << st.count(5) << st.count(6) << "\n"; for (int x : st) cout << x << " "; cout << "\n";
    set<int> s = {5, 1, 3}; s.insert(2); s.erase(5); show(s); cout << *s.begin() << *s.rbegin() << *s.lower_bound(2) << (s.upper_bound(3) == s.end()) << "\n";
    auto res = s.insert(1); cout << res.second << *res.first << "\n";
    multiset<int> ms = {3, 1, 3, 2}; ms.erase(ms.find(3)); show(ms); ms.insert(3); ms.erase(3); show(ms); cout << *prev(ms.end()) << *next(ms.begin()) << "\n";
    priority_queue<int> pq; for (int x : {3, 9, 4, 1, 7}) pq.push(x); while (!pq.empty()) { cout << pq.top() << " "; pq.pop(); } cout << "\n";
    priority_queue<pair<int, int>, vector<pair<int, int>>, greater<pair<int, int>>> mh; mh.push({3, 1}); mh.push({1, 5}); mh.emplace(1, 2); auto [d, node] = mh.top(); cout << d << node << mh.size() << "\n";
    auto cmp = [](const pair<int, int>& a, const pair<int, int>& b) { return a.second > b.second; }; priority_queue<pair<int, int>, vector<pair<int, int>>, decltype(cmp)> pc(cmp); pc.push({1, 9}); pc.push({2, 4}); cout << pc.top().first << "\n";
    stack<int> sk; sk.push(1); sk.push(2); sk.top() += 10; cout << sk.top() << sk.size(); sk.pop(); cout << sk.top() << "\n";
    queue<pair<int, int>> q; q.push({1, 2}); q.push(make_pair(3, 4)); while (!q.empty()) { auto [x, y] = q.front(); q.pop(); cout << x + y << " "; } cout << "\n";
    deque<int> dq = {1, 2, 3}; dq.push_front(0); dq.pop_back(); cout << dq.front() << dq.back() << dq[1] << dq.size() << "\n";
    pair<string, int> p = {"hi", 3}; auto p2 = p; p2.first = "yo"; cout << p.first << p2.first << (p < p2) << "\n"; swap(p, p2); cout << p.first << "\n";
    tuple<int, string, double> t = {1, "two", 3.5}; cout << get<0>(t) << get<1>(t) << get<2>(t) << "\n"; int a1; string b1; double c1; tie(a1, b1, c1) = t; cout << a1 << b1 << c1 << "\n";
    array<int, 3> ar = {1, 2, 3}; ar[1] = 7; cout << ar[0] + ar[1] << ar.size() << "\n"; int raw[5] = {1, 2}; raw[4] = 9; int sum = 0; for (int x : raw) sum += x; cout << sum << " " << sizeof(raw) / sizeof(raw[0]) << "\n";
    int grid[2][3] = {{1, 2, 3}, {4, 5, 6}}; cout << grid[1][2] << "\n"; bool seen[10] = {}; seen[3] = true; cout << seen[3] << seen[4] << "\n"; int memo[4]; memset(memo, -1, sizeof(memo)); cout << memo[2] << "\n";
    vector<int> n = {1, 2, 3, 4, 5, 6}; cout << accumulate(n.begin(), n.end(), 0) << " " << *max_element(n.begin(), n.end()) << " " << count(n.begin(), n.end(), 3) << " " << (find(n.begin(), n.end(), 4) - n.begin()) << " " << count_if(n.begin(), n.end(), [](int x) { return x % 2 == 0; }) << "\n";
    cout << lower_bound(n.begin(), n.end(), 4) - n.begin() << upper_bound(n.begin(), n.end(), 4) - n.begin() << binary_search(n.begin(), n.end(), 9) << "\n";
    vector<int> un = {1, 1, 2, 2, 3}; un.erase(unique(un.begin(), un.end()), un.end()); show(un); n.erase(remove_if(n.begin(), n.end(), [](int x) { return x > 4; }), n.end()); show(n);
    vector<int> pm = {1, 2, 3}; do { for (int x : pm) cout << x; cout << " "; } while (next_permutation(pm.begin(), pm.end())); cout << "\n"; rotate(pm.begin(), pm.begin() + 1, pm.end()); show(pm); iota(pm.begin(), pm.end(), 5); show(pm); fill(pm.begin(), pm.end(), 0); show(pm);
    vector<string> strs{"pear", "fig", "apple"}; sort(strs.begin(), strs.end(), [](const string& a, const string& b) { return a.size() < b.size(); }); show(strs); vector<int> sl(n.begin() + 1, n.end()); show(sl); cout << (sl == vector<int>{2, 3, 4}) << "\n";
    map<pair<int, int>, int> mp; mp[{1, 2}] = 3; mp[{0, 5}] = 4; cout << mp.begin()->second << mp.count({1, 2}) << "\n"; set<vector<int>> sv; sv.insert({1, 2}); sv.insert({1, 2}); cout << sv.size() << "\n"; map<int, vector<int>, greater<int>> gm; gm[1].push_back(1); gm[5].push_back(2); cout << gm.begin()->first << "\n";
    list<int> li = {1, 2, 3, 4}; auto it = next(li.begin(), 2); li.splice(li.begin(), li, it); show(li); li.erase(it); show(li); vector<bool> vb(3, true); vb[1] = false; cout << vb[0] << vb[1] << "\n"; vector<vector<int>> jag(2); jag[1].push_back(3); cout << jag[0].size() << jag[1].size() << "\n"; v = move(w); show(v); cout << w.size() << "\n"; vector<int> r1(5); r1.resize(7, 2); show(r1); r1.assign(2, 8); show(r1); cout << r1.back() << r1.front() << "\n";
}
