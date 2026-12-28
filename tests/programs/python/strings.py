s = "Hello, World"
print(s.lower(), s.upper(), s.find('o'), s.rfind('o'), s.index('W'), s.count('l'), s.replace('l', 'L', 2), s[::-1], s[-5:], s.split(', '))
print("  a b  c ".split(), " x ".strip(), "xxaxx".strip('x'), "a,b,,c".split(','), "a b c".split(' ', 1), "a.b.c".rsplit('.', 1), '-'.join(['a', 'b']))
print("abc".isalpha(), "ab1".isalnum(), "123".isdigit(), " ".isspace(), "Ab".isupper(), "ab".islower(), "hello world".title(), "abc".capitalize(), "aBc".swapcase())
print("7".zfill(3), "-7".zfill(4), "a".ljust(3) + '|', "a".rjust(3, '*'), "ab".center(5, '-'), "k=v=w".partition('='), "abc".startswith(('x', 'ab')), "abc".endswith('bc'))
print(ord('a'), chr(98), repr("it's"), repr('a"b'), repr('n\n'), "a\tb", r"\d", 'con' 'cat', "é".upper(), "tab\\n")
print("{} {1}".format(1) if False else "{0}-{1}-{0} {x:>4}".format(1, 'z', x=5), "abc" "def"[1], "ab" in "cab", "b" * 0 == "", str([1, 'a', None, True]))
t = str.maketrans('ab', 'xy'); print("aabbc".translate(t), ''.join(sorted("dcba")), ''.join(reversed("abc")), list("abc"), tuple("ab"), "a-b".replace('-', ''))
x = 5; y = 'q'; print(f"{x=} {y!r} {x*2:>5} {{}} {'nested'[0:3]} {x if x > 3 else 0} {[i for i in range(3)]}")
long = "line \
continued"; print(long, 1 + \
  2)
print("""multi
line""", '''x''', "a" < "b", "Z" < "a", "" or "empty", None or 0 or [])
