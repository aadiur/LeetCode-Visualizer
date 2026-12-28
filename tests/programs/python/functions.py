from functools import lru_cache, cache, reduce, cmp_to_key
import itertools, heapq, bisect
@lru_cache(maxsize=None)
def fib(n): return n if n < 2 else fib(n-1) + fib(n-2)
print(fib(80))
def outer():
    x = 0
    def inc():
        nonlocal x
        x += 1
        return x
    inc(); inc()
    return x
print(outer())
count = 0
def g():
    global count
    count += 1
g(); g(); print(count)
def f(a, b=2, *args, c=5, **kw): return (a, b, args, c, kw)
print(f(1), f(1, 3, 4, 5, c=6, d=7), f(*[1, 2], **{'c': 9}), f(b=1, a=0))
def acc(v, l=[]):
    l.append(v); return l
print(acc(1), acc(2))
def gen(n):
    for i in range(n):
        got = yield i
        if got: print('got', got)
    return 'end'
it = gen(3); print(next(it), it.send('hi'), next(it), next(it, 'done'), list(gen(4)))
def deleg():
    r = yield from gen(2)
    yield r
print(list(deleg()), sum(x*x for x in range(5)), any(x > 3 for x in range(5)), all([]))
print(reduce(lambda a, b: a*b, [1, 2, 3, 4]), sorted([3, 30, 34, 5, 9], key=cmp_to_key(lambda a, b: int(str(b)+str(a)) - int(str(a)+str(b)))))
print(list(itertools.permutations([1, 2, 3]))[:4], list(itertools.combinations('abc', 2)), list(itertools.product([0, 1], repeat=2)), list(itertools.accumulate([1, 2, 3])))
print([(k, len(list(v))) for k, v in itertools.groupby("aaabbc")], list(itertools.chain([1], [2, 3])), list(itertools.pairwise([1, 2, 3])), list(itertools.islice(itertools.count(5), 3)), list(itertools.zip_longest([1, 2], [3])))
h = [5, 2, 8, 1, 9, 3]; heapq.heapify(h); print(h); heapq.heappush(h, 0); print(h, heapq.heappop(h), h, heapq.heappushpop(h, 4), heapq.heapreplace(h, 7), h)
print(heapq.nlargest(2, [4, 1, 7]), heapq.nsmallest(2, [4, 1, 7]), bisect.bisect_left([1, 2, 2, 3], 2), bisect.bisect_right([1, 2, 2, 3], 2)); s = [1, 3]; bisect.insort(s, 2); print(s)
k = [lambda i=i: i for i in range(3)]; print([fn() for fn in k])
def hanoi(n, a, b, c): return 0 if n == 0 else hanoi(n-1, a, c, b) + 1 + hanoi(n-1, c, b, a)
print(hanoi(6, 'A', 'B', 'C'))
if (n := 10) > 5: print(n)
for i in range(3):
    if i == 5: break
else: print('no break')
while True:
    n -= 1
    if n % 2: continue
    if n < 5: break
print(n)
def deco(fn):
    def wrap(*a): return fn(*a) + 1
    return wrap
@deco
def base(x): return x * 2
print(base(5))
