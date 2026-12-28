#include <bits/stdc++.h>
using namespace std;
struct Point { int x, y; Point(int a = 0, int b = 0) : x(a), y(b) {} Point operator+(const Point& o) const { return Point(x + o.x, y + o.y); } bool operator==(const Point& o) const { return x == o.x && y == o.y; } bool operator<(const Point& o) const { return x != o.x ? x < o.x : y < o.y; } };
ostream& operator<<(ostream& os, const Point& p) { os << "(" << p.x << "," << p.y << ")"; return os; }
struct Edge { int to; int w; };
class Shape { public: virtual double area() const = 0; virtual string name() { return "shape"; } virtual ~Shape() {} };
class Sq : public Shape { double s; public: Sq(double s) : s(s) {} double area() const override { return s * s; } string name() override { return "sq"; } };
class Circ : public Shape { double r; public: Circ(double r) { this->r = r; } double area() const override { return 3 * r * r; } };
class LRUCache {
    int cap; list<pair<int, int>> l; unordered_map<int, list<pair<int, int>>::iterator> m;
public:
    LRUCache(int capacity) : cap(capacity) {}
    int get(int k) { auto it = m.find(k); if (it == m.end()) return -1; l.splice(l.begin(), l, it->second); return it->second->second; }
    void put(int k, int v) { if (m.count(k)) { m[k]->second = v; l.splice(l.begin(), l, m[k]); return; } if ((int)l.size() == cap) { m.erase(l.back().first); l.pop_back(); } l.push_front({k, v}); m[k] = l.begin(); }
};
struct TrieNode { TrieNode* ch[26]; bool end; TrieNode() { end = false; for (int i = 0; i < 26; i++) ch[i] = nullptr; } };
class Trie { TrieNode* root; public: Trie() { root = new TrieNode(); } void insert(string w) { TrieNode* p = root; for (char c : w) { if (!p->ch[c - 'a']) p->ch[c - 'a'] = new TrieNode(); p = p->ch[c - 'a']; } p->end = true; } bool search(string w) { TrieNode* p = root; for (char c : w) { p = p->ch[c - 'a']; if (!p) return false; } return p->end; } };
struct UF { vector<int> p, sz; int comps; UF(int n) : p(n), sz(n, 1), comps(n) { iota(p.begin(), p.end(), 0); } int find(int x) { return p[x] == x ? x : p[x] = find(p[x]); } bool unite(int a, int b) { a = find(a); b = find(b); if (a == b) return false; if (sz[a] < sz[b]) swap(a, b); p[b] = a; sz[a] += sz[b]; comps--; return true; } };
template <typename T> class Stack2 { vector<T> d; public: void push(T x) { d.push_back(x); } T pop() { T x = d.back(); d.pop_back(); return x; } bool empty() const { return d.empty(); } };
struct Cmp { bool operator()(const Edge& a, const Edge& b) const { return a.w > b.w; } };
class Counter { public: static int count; int id; Counter() { id = ++count; } static int total() { return count; } }; int Counter::count = 0;
enum Color { RED, GREEN = 5, BLUE }; enum class Dir { N, S };
class Solution { public: int fibo(int n); private: int memo[50] = {0}; }; int Solution::fibo(int n) { if (n < 2) return n; if (memo[n]) return memo[n]; return memo[n] = fibo(n - 1) + fibo(n - 2); }
void addOne(vector<int>& v) { v.push_back(1); } void noop(vector<int> v) { v.push_back(1); } void bump(int* p) { (*p)++; }
int main() {
    Point p(1, 2), q = p + Point(3, 4); q.x++; cout << p << q << (p == Point(1, 2)) << (p < q) << "\n"; set<Point> sp = {q, p}; cout << *sp.begin() << "\n"; Point copy = p; copy.x = 99; cout << p.x << "\n"; Point* pp = &p; pp->x = 50; cout << p.x << (*pp).y << "\n";
    vector<Edge> es = {{1, 5}, {2, 3}}; es.push_back({3, 1}); sort(es.begin(), es.end(), [](const Edge& a, const Edge& b) { return a.w < b.w; }); cout << es[0].to << es[2].to << "\n"; priority_queue<Edge, vector<Edge>, Cmp> pq; for (auto& e : es) pq.push(e); cout << pq.top().to << "\n";
    vector<Shape*> sh = {new Sq(2), new Circ(1.5)}; for (Shape* s : sh) cout << s->name() << s->area() << " "; cout << "\n"; vector<unique_ptr<Shape>> us; us.push_back(make_unique<Sq>(3)); cout << us[0]->area() << "\n"; shared_ptr<Point> spt = make_shared<Point>(7, 8); cout << spt->y << "\n";
    LRUCache c(2); c.put(1, 1); c.put(2, 2); cout << c.get(1); c.put(3, 3); cout << c.get(2); c.put(4, 4); cout << c.get(1) << c.get(3) << c.get(4) << "\n";
    Trie t; t.insert("apple"); cout << t.search("apple") << t.search("app") << "\n"; UF uf(5); uf.unite(0, 1); uf.unite(3, 4); uf.unite(1, 4); cout << uf.comps << (uf.find(0) == uf.find(3)) << uf.unite(0, 3) << "\n"; Stack2<string> st; st.push("a"); st.push("b"); cout << st.pop() << st.empty() << "\n";
    Counter a, b; cout << Counter::total() << b.id << Counter::count << "\n"; Color col = BLUE; cout << col << GREEN << (col == BLUE) << "\n"; Dir d = Dir::S; cout << (d == Dir::S) << "\n"; Solution so; cout << so.fibo(40) << "\n";
    vector<int> v; addOne(v); noop(v); cout << v.size() << "\n"; int z = 1; bump(&z); int& rz = z; rz += 5; cout << z << "\n"; int* arr = new int[3]{4, 5, 6}; cout << arr[1] << *(arr + 2) << "\n"; delete[] arr;
    function<int(int)> fact = [&](int n) { return n <= 1 ? 1 : n * fact(n - 1); }; cout << fact(10) << "\n"; int k = 3; auto addk = [k](int x) { return x + k; }; k = 100; cout << addk(1) << "\n"; auto byref = [&k]() { k++; }; byref(); cout << k << "\n"; auto dfs = [&](auto&& self, int n) -> int { return n == 0 ? 0 : n + self(self, n - 1); }; cout << dfs(dfs, 4) << "\n";
    try { vector<int> e(2); e.at(5); } catch (const out_of_range& ex) { cout << "oor\n"; } try { throw runtime_error("boom"); } catch (exception& ex) { cout << ex.what() << "\n"; } try { throw 42; } catch (int e) { cout << e << "\n"; } struct Local { int a; string b; }; Local lo{1, "z"}; auto [la, lb] = lo; cout << la << lb << "\n"; vector<Point> vp(2); vp[0].x = 3; auto vq = vp; vq[0].x = 4; cout << vp[0].x << vp[1].x << "\n"; static int calls = 0; for (int i = 0; i < 3; i++) { static int once = 10; once++; calls = once; } cout << calls << "\n"; outerloop: for (int i = 0; i < 3; ++i) { for (int j = 0; j < 3; ++j) { if (j == 1) continue; if (i == 2) break; cout << i << j << " "; } } cout << "\n";
}
