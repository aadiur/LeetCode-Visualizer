#include <iostream>
#include <string>
#include <sstream>
#include <algorithm>
#include <vector>
#include <unordered_map>
using namespace std;
bool pal(string s) { int l = 0, r = s.size() - 1; while (l < r) { if (s[l++] != s[r--]) return false; } return true; }
string dec(const string& s, int& i) { string r; while (i < s.length() && s[i] != ']') { if (!isdigit(s[i])) r += s[i++]; else { int n = 0; while (i < s.length() && isdigit(s[i])) n = n * 10 + s[i++] - '0'; i++; string t = dec(s, i); i++; while (n-- > 0) r += t; } } return r; }
int main() {
    string s = "Hello, World"; cout << s.size() << s.length() << " " << s[4] << s.substr(7) << s.substr(0, 5) << " " << s.find("World") << " " << (s.find("xyz") == string::npos) << "\n";
    string t = s; t[0] = 'J'; t += '!'; t += " ok"; cout << s << "|" << t << "\n"; reverse(t.begin(), t.end()); cout << t << "\n"; sort(t.begin(), t.end()); cout << t << "\n";
    for (char& c : s) c = toupper(c); cout << s << "\n"; for (char c : s) if (isalpha(c)) cout << (char)tolower(c); cout << "\n";
    cout << pal("racecar") << pal("ab") << "\n"; int i = 0; cout << dec("3[a2[c]]2[bc]", i) << "\n";
    string a = "abc", b = "abd"; cout << (a < b) << (a == "abc") << a.compare(b) << " " << a + b + "x" + 'y' << "\n"; a.push_back('d'); a.pop_back(); a.insert(1, "ZZ"); cout << a << " "; a.erase(1, 2); cout << a << " "; a.replace(0, 1, "QQ"); cout << a << "\n";
    stringstream ss("the quick  brown fox"); string w; vector<string> ws; while (ss >> w) ws.push_back(w); cout << ws.size() << ws[3] << "\n"; stringstream cs("1,2,3"); string tok; int sum = 0; while (getline(cs, tok, ',')) sum += stoi(tok); cout << sum << "\n"; ostringstream os; os << 5 << "-" << 2.5; cout << os.str() << "\n";
    int cnt[26] = {0}; for (char c : string("banana")) cnt[c - 'a']++; for (int k = 0; k < 26; k++) if (cnt[k]) cout << char('a' + k) << cnt[k]; cout << "\n"; unordered_map<char, int> f; for (char c : string("mississippi")) f[c]++; for (auto& [k, v] : f) cout << k << v; cout << "\n";
    string r(3, 'x'); r = r + string(2, 'y'); cout << r << r.back() << r.front() << r.empty() << "\n"; cout << string(r.rbegin(), r.rend()) << " " << string(r.begin() + 1, r.end() - 1) << "\n"; cout << "a\tb\\\"q\"" << 'c' << '\n'; cout << s.find_first_of("LO") << s.rfind('L') << s.find_last_not_of("DL") << "\n"; const char* cp = "raw"; cout << cp << string(cp).size() << "\n"; vector<vector<string>> bd(2, vector<string>(2, ".")); bd[0][1] = "Q"; cout << bd[0][0] + bd[0][1] << "\n"; vector<string> qb(3, string(3, '.')); qb[1][2] = 'Q'; for (auto& x : qb) cout << x << "/"; cout << "\n"; cout << R"(raw "str" \n)" << "\n"; char cc = '7'; int dg = cc - '0'; cout << dg * 2 << "\n"; cout << stoi("0101", nullptr, 2) << " " << stoi("ff", nullptr, 16) << "\n";
}
