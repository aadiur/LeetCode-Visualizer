import math
print(7//2, -7//2, 7%-3, -7%3, 2**10, 2**-1, 10**20, -2**2)
print(1/3, 0.1+0.2, 1e16, 1e-5, 123456789.0, 2.0*3, 3.0//2, 5.5%2, -5.5//2)
print(round(2.5), round(3.5), round(2.675, 2), round(-1.5), round(1234.567, -2), round(5))
print((10**9+7)*(10**9+9) % 998244353, pow(3, 200, 1000000007), pow(3, -1, 7))
print(5 & 3, 5 | 3, 5 ^ 3, ~5, 1 << 70, (1 << 70) >> 68, -17 >> 2, 0xff, 0b101, 1_000)
print(True + 1, True == 1, 2.0 == 2, int("ff", 16), int("-42"), int(3.9), int(-3.9), float("1.5"), float(3))
print(divmod(-7, 2), abs(-3.0), abs(-3), min(3, 1.0, 2), max([1, 5, 3]), sum([0.5, 0.5]), sum(range(5)))
print(math.inf, -math.inf, float('inf') > 10**100, math.floor(-1.5), math.ceil(1.2), math.sqrt(16), math.gcd(12, 18), math.isqrt(99), math.comb(10, 3), math.factorial(20))
print((255).bit_length(), bin(10), hex(255), oct(8), bin(-5), (7).bit_count())
print(f"{3.14159:.2f}|{42:05d}|{'a':>4}|{'b':<4}|{'c':^5}|{1234567:,}|{0.256:.1%}|{255:x}|{5:+d}|{2.0}|{1e10}")
print("%d %s %.3f %5d|%-5d|" % (3, "x", 2.0, 42, 42))
x = 7
x //= 2; x **= 3; x -= 1; x <<= 2; x ^= 5
print(x, 10 if x > 5 else 20, not x, -0.0, 1 < 2 < 3, 1 < 3 < 2)
print(0.1+0.7, 100*1.1, 1e22, 1.5e300*1e10, 4.35*100, 1/7)
