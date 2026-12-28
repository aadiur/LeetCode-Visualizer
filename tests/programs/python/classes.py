class Animal:
    kind = 'animal'
    count = 0
    def __init__(self, name): self.name = name; Animal.count += 1
    def speak(self): return f"{self.name} makes {self.sound()}"
    def sound(self): return 'noise'
    def __repr__(self): return f"Animal({self.name!r})"
class Dog(Animal):
    def __init__(self, name, age): super().__init__(name); self._age = age
    def sound(self): return super().sound() + ' woof'
    @property
    def age(self): return self._age
    @age.setter
    def age(self, v): self._age = v * 2
    @staticmethod
    def make(): return Dog('static', 1)
    @classmethod
    def build(cls): return cls('cls', 2)
d = Dog('rex', 3); d.age = 5
print(d.speak(), d.age, Dog.make().name, Dog.build().age, Animal.count, d.kind, d, [d], isinstance(d, Animal), isinstance(3, int), isinstance(True, int), isinstance([], (list, dict)), type(d).__name__)
class V:
    def __init__(self, x): self.x = x
    def __eq__(self, o): return self.x == o.x
    def __hash__(self): return hash(self.x)
    def __lt__(self, o): return self.x < o.x
    def __add__(self, o): return V(self.x + o.x)
    def __str__(self): return f"V{self.x}"
    def __len__(self): return self.x
    def __getitem__(self, i): return self.x * i
    def __contains__(self, i): return i == self.x
    def __call__(self, y): return self.x + y
print(V(1) == V(1), len({V(1), V(1), V(2)}), [str(v) for v in sorted([V(3), V(1)])], V(1) + V(2), len(V(4)), V(3)[5], 3 in V(3), V(1)(10), max(V(1), V(5)))
class It:
    def __init__(self, n): self.n = n
    def __iter__(self): self.i = 0; return self
    def __next__(self):
        if self.i >= self.n: raise StopIteration
        self.i += 1; return self.i
print(list(It(3)), sum(It(4)))
class MyErr(ValueError):
    pass
def risky(k):
    try:
        if k == 0: raise MyErr("custom")
        if k == 1: return [1][5]
        if k == 2: return {}['a']
        if k == 3: return 1 // 0
        if k == 4: return int('x')
        return 'ok'
    except ValueError as e: return 'V:' + str(e)
    except (IndexError, KeyError) as e: return type(e).__name__ + ':' + str(e)
    finally: print('fin', k, end=' ')
print([risky(k) for k in (0, 1, 2, 4, 5)])
try: risky(3)
except ZeroDivisionError as e: print('ZD', e)
try:
    try: raise KeyError('x')
    except KeyError: raise
except Exception as e: print(repr(e))
class Node:
    __slots__ = ('val', 'next')
    def __init__(self, val, next=None): self.val, self.next = val, next
a = Node(1); b = Node(1); seen = {a: 'a', b: 'b'}; print(len(seen), seen[a], a == b, a != b, a in {b})
class Ctx:
    def __enter__(self): print('in', end=' '); return 5
    def __exit__(self, *a): print('out')
with Ctx() as c: print(c, end=' ')
