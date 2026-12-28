#include <bits/stdc++.h>
using namespace std;
#define ll long long
const int MOD = 1e9 + 7;
#define SQ(x) ((x) * (x))
long long modpow(long long b, long long e, long long m) { long long r = 1; b %= m; while (e > 0) { if (e & 1) r = r * b % m; b = b * b % m; e >>= 1; } return r; }
int main() {
    int a = 7, b = -2;
    cout << a / b << " " << a % b << " " << -7 / 2 << " " << -7 % 2 << endl;
    cout << 7 / 2.0 << " " << 1.0 / 3 << " " << 1e10 << " " << 2.0 << " " << 100000.0 * 100 << "\n";
    long long big = 1LL << 40; cout << big << " " << (big * 3) << "\n";
    ll s = 0; for (int i = 1; i <= 1000; i++) s += (ll)i * i * i * 1000; cout << s << "\n";
    unsigned int u = 0; u--; cout << u << "\n";
    vector<int> v; cout << v.size() - 1 << " " << (v.size() - 1 > 5) << "\n";
    char c = 'a'; c += 2; cout << c << " " << (int)c << " " << c + 1 << " " << char(c + 1) << " " << (char)('A' + 3) << "\n";
    cout << modpow(2, 100, MOD) << " " << modpow(3, 200000, MOD) << "\n";
    cout << SQ(3 + 1) << " " << INT_MAX << " " << INT_MIN << " " << LLONG_MAX << "\n";
    cout << (5 & 3) << (5 | 3) << (5 ^ 3) << " " << ~5 << " " << (1 << 10) << " " << (-16 >> 2) << "\n";
    cout << __builtin_popcount(255) << " " << __builtin_ctz(8) << " " << __gcd(12, 18) << " " << lcm(4, 6) << "\n";
    double d = 3.7; int t = d; cout << t << " " << (int)-3.7 << " " << round(2.5) << " " << floor(-1.5) << " " << ceil(1.2) << "\n";
    cout << fixed << setprecision(3) << 3.14159 << " " << 2.0 << " " << sqrt(2) << "\n";
    cout << pow(2, 10) << " " << (int)pow(5, 3) << " " << abs(-5) << " " << abs(-2.5) << "\n";
    bool f = 3 > 2; cout << f << " " << !f << " " << (f + f) << " " << boolalpha << f << noboolalpha << "\n";
    int x = 5; int y = x++ + ++x; cout << x << " " << y << "\n";
    cout << to_string(42) + "!" << " " << to_string(3.5) << " " << stoi("-17") + 1 << " " << stod("2.5") * 2 << " " << stoll("9999999999") << "\n";
    int r = 0; for (int i = 10; i; i /= 2) r += i; cout << r << "\n";
    x = 10; x <<= 2; x |= 1; x ^= 8; x %= 13; cout << x << "\n";
    cout << max(3, 9) << min(2.5, 1.5) << max({4, 8, 6}) << " " << (3 > 2 ? "yes" : "no") << "\n";
    printf("%d %5d|%-5d|%05d %.2f %s %c %lld %x\n", 5, 42, 42, 42, 2.71828, "str", 'z', 1LL << 33, 255);
    size_t n = 3; int neg = -1; cout << (neg < (int)n) << "\n";
    float fl = 0.1f; cout << fl + 0.2f << "\n";
    short sh = 32767; sh++; cout << sh << "\n";
    cout << numeric_limits<int>::max() << " " << (long long)INT_MAX + 1 << "\n";
    do { x--; } while (x > 0); cout << x << "\n";
    switch (a) { case 1: cout << "one"; break; case 7: cout << "seven"; case 8: cout << "eight"; break; default: cout << "none"; } cout << "\n";
}
