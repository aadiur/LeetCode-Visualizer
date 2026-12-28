"use strict";
(function(){
/* ===================== C++ / JAVA / JAVASCRIPT PARSER =====================
   One tokenizer and one recursive-descent parser. `lang` ('cpp' | 'java' | 'javascript')
   switches the rules that differ: declarations, types, lambdas, classes, semicolons. */
class CSyntaxError extends Error {
  constructor(msg, tok){ super(msg); this.name = 'CSyntaxError'; if (tok){ this.line = tok.line; this.col = tok.col; } }
}

const OPS = {
  common: ['<<=','>>=','==','!=','<=','>=','&&','||','++','--','+=','-=','*=','/=','%=','&=','|=','^=','<<','>>','...'],
  cpp: ['->*','<=>','->','::','##'],
  java: ['>>>=','>>>','->','::'],
  javascript: ['>>>=','>>>','===','!==','**=','&&=','||=','??=','=>','**','??','?.'],
};
const ESC = { n:'\n', t:'\t', r:'\r', b:'\b', f:'\f', v:'\v', a:'\x07', '0':'\0' };

function tokenize(src, lang, line0 = 0, off = 0){
  const ops = OPS[lang].concat(OPS.common).sort((a, b) => b.length - a.length);
  const toks = [], n = src.length, macros = new Map();
  let i = 0, line = line0, ls = 0, nl = false;
  const at = () => ({ line, col: i - ls });
  const fail = (m) => { throw new CSyntaxError(`${m} on line ${line + 1}`, at()); };
  const push = (t, v, s, extra) => { toks.push(Object.assign({ t, v, line: startLine, col: startCol, s: s + off, e: i + off, nl }, extra)); nl = false; };
  let startLine = line, startCol = 0;
  function esc(){ // after a backslash; returns the character
    const c = src[i++];
    if (c === 'u'){
      if (src[i] === '{'){ const e = src.indexOf('}', i); const h = src.slice(i + 1, e); i = e + 1; return String.fromCodePoint(parseInt(h, 16)); }
      const h = src.slice(i, i + 4); i += 4; return String.fromCharCode(parseInt(h, 16));
    }
    if (c === 'x'){ const m = /^[0-9a-fA-F]{1,2}/.exec(src.slice(i, i + 2)); if (!m) fail('Bad \\x escape'); i += m[0].length; return String.fromCharCode(parseInt(m[0], 16)); }
    if (c === '\n'){ line++; ls = i; return ''; }
    return ESC[c] !== undefined ? ESC[c] : c;
  }
  while (i < n){
    const c = src[i];
    if (c === '\n'){ i++; line++; ls = i; nl = true; continue; }
    if (/\s/.test(c) || c === '\ufeff'){ i++; continue; }
    if (c === '/' && src[i+1] === '/'){ while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i+1] === '*'){
      const e = src.indexOf('*/', i + 2); if (e < 0) fail('Unterminated comment');
      for (; i < e + 2; i++) if (src[i] === '\n'){ line++; ls = i + 1; nl = true; }
      continue;
    }
    startLine = line; startCol = i - ls;
    const s = i;
    if (lang === 'cpp' && c === '#'){
      let text = '';
      while (i < n && src[i] !== '\n'){ if (src[i] === '\\' && src[i+1] === '\n'){ i += 2; line++; ls = i; text += ' '; continue; } text += src[i++]; }
      const d = /^#\s*define\s+(\w+)(\()?(.*)$/.exec(text);
      if (d){
        if (d[2]){
          const m = /^([^)]*)\)\s*(.*)$/.exec(d[3]); if (!m) fail('Malformed #define');
          macros.set(d[1], { params: m[1].split(',').map(x => x.trim()).filter(Boolean), body: tokenize(m[2].replace(/\/\/.*/, ''), lang, line).filter(t => t.t !== 'eof') });
        } else macros.set(d[1], { params: null, body: tokenize(d[3].replace(/\/\/.*/, ''), lang, line).filter(t => t.t !== 'eof') });
      }
      continue; // #include, #pragma and friends have no effect here
    }
    if (/[\p{L}_$]/u.test(c) || (lang === 'javascript' && c === '#')){
      i++; while (i < n && /[\p{L}\p{N}_$]/u.test(src[i])) i++;
      const w = src.slice(s, i);
      if (lang === 'cpp' && w === 'R' && src[i] === '"'){ const m = /^"([^(]*)\(/.exec(src.slice(i)); const end = ')' + m[1] + '"', e = src.indexOf(end, i); const v = src.slice(i + m[0].length, e); i = e + end.length; push('str', v, s); continue; }
      push('id', w, s);
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i+1] || ''))){
      const m = /^(0[xX][0-9a-fA-F_']+|0[bB][01_']+|0[oO][0-7_]+|(\d[\d_']*)?(\.\d[\d_']*|\.(?![\w.]))?([eE][+-]?\d+)?)([a-zA-Z]*)/.exec(src.slice(i, i + 200));
      i += m[0].length;
      const body = m[1].replace(/[_']/g, ''), suf = m[5].toLowerCase();
      const isF = !/^0[xb]/i.test(body) && /[.eE]/.test(body);
      const octal = lang !== 'javascript' && /^0[0-7]+$/.test(body);
      const big = () => BigInt(octal ? '0o' + body.slice(1) : body);
      let v;
      if (lang === 'javascript'){ if (suf && suf !== 'n') fail(`Bad number '${m[0]}'`); v = suf === 'n' ? { k: 'long', v: big() } : { k: 'int', v: Number(octal ? parseInt(body, 8) : body) }; }
      else if (suf === 'f') v = { k: 'float', v: Math.fround(parseFloat(body)) };
      else if (isF || suf === 'd') v = { k: 'double', v: parseFloat(body) };
      else {
        const b = big();
        if (!/^(|u|l|ll|ul|lu|ull|llu|i|z|uz)$/.test(suf)) fail(`Bad number '${m[0]}'`);
        if (suf.includes('u')) v = suf.includes('l') || b > 0xffffffffn ? { k: 'ulong', v: b } : { k: 'uint', v: Number(b) };
        else if (suf.includes('l')) v = { k: 'long', v: BigInt.asIntN(64, b) };
        else if (lang === 'java'){ if (b > 2147483648n && !/^0/.test(body)) fail(`integer number too large: ${m[0]}`); v = { k: 'int', v: Number(BigInt.asIntN(32, b)), edge: b === 2147483648n }; }
        else v = b > 2147483647n ? { k: 'long', v: b } : { k: 'int', v: Number(b) };
      }
      push('num', v, s);
      continue;
    }
    if (c === '"' || c === "'"){
      if (lang === 'java' && src.startsWith('"""', i)){
        i += 3; while (src[i] !== '\n') i++; i++; line++; ls = i;
        const e = src.indexOf('"""', i); let raw = src.slice(i, e); i = e + 3;
        const lines = raw.split('\n'); line += lines.length - 1; ls = i;
        const ind = Math.min(...lines.filter((l, k) => l.trim() || k === lines.length - 1).map(l => /^\s*/.exec(l)[0].length));
        push('str', lines.map(l => l.slice(ind)).join('\n'), s); continue;
      }
      i++; let v = '';
      while (i < n && src[i] !== c){ if (src[i] === '\n') fail('Unterminated string'); if (src[i] === '\\'){ i++; v += esc(); } else v += src[i++]; }
      if (i >= n) fail('Unterminated string');
      i++;
      if (c === "'" && lang !== 'javascript'){ if (v.length !== 1) fail('A character literal must hold exactly one character'); push('chr', v.charCodeAt(0), s); }
      else push('str', v, s);
      continue;
    }
    if (lang === 'javascript' && c === '`'){
      i++; const parts = []; let v = '';
      while (i < n && src[i] !== '`'){
        if (src[i] === '\\'){ i++; v += esc(); }
        else if (src[i] === '$' && src[i+1] === '{'){
          parts.push(v); v = ''; i += 2;
          const from = i, l0 = line; let d = 1;
          while (i < n && d){ const ch = src[i]; if (ch === '\n'){ line++; ls = i + 1; } if (ch === '`'){ i++; while (i < n && src[i] !== '`') i++; } else if (ch === '"' || ch === "'"){ i++; while (i < n && src[i] !== ch){ if (src[i] === '\\') i++; i++; } } else if (ch === '{') d++; else if (ch === '}') d--; i++; }
          parts.push(tokenize(src.slice(from, i - 1), lang, l0, off + from));
        } else { if (src[i] === '\n'){ line++; ls = i + 1; } v += src[i++]; }
      }
      if (i >= n) fail('Unterminated template string');
      i++; parts.push(v); push('tmpl', parts, s); continue;
    }
    if (lang === 'javascript' && c === '/'){
      const p = toks[toks.length - 1];
      const value = p && (p.t === 'num' || p.t === 'str' || p.t === 'tmpl' || p.t === 're' || (p.t === 'id' && !/^(return|typeof|case|in|of|delete|void|throw|new|else)$/.test(p.v)) || (p.t === 'op' && (p.v === ')' || p.v === ']' || p.v === '}')));
      if (!value){
        let j = i + 1, cls = false;
        while (j < n && (src[j] !== '/' || cls)){ if (src[j] === '\n') fail('Unterminated regular expression'); if (src[j] === '\\') j++; else if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; j++; }
        const body = src.slice(i + 1, j); i = j + 1; const f = /^[a-z]*/.exec(src.slice(i))[0]; i += f.length;
        push('re', { body, flags: f }, s); continue;
      }
    }
    const op = ops.find(o => src.startsWith(o, i));
    if (op && !(op === '?.' && /[0-9]/.test(src[i+2] || ''))){ i += op.length; push('op', op, s); continue; }
    if ('+-*/%=<>!&|^~?:;,.(){}[]@'.includes(c)){ i++; push('op', c, s); continue; }
    fail(`Unexpected character '${c}'`);
  }
  startLine = line; startCol = i - ls;
  push('eof', null, i);
  return macros.size ? expand(toks, macros) : toks;
}
function expand(toks, macros, depth = 0){
  if (depth > 20) return toks;
  const out = []; let hit = false;
  for (let i = 0; i < toks.length; i++){
    const t = toks[i], m = t.t === 'id' && macros.get(t.v);
    if (!m || (m.params && !(toks[i+1] && toks[i+1].v === '('))){ out.push(t); continue; }
    hit = true;
    const place = (list) => list.map(b => Object.assign({}, b, { line: t.line, col: t.col, s: t.s, e: t.e }));
    if (!m.params){ out.push(...place(m.body)); continue; }
    const args = [[]]; let d = 1; i += 2;
    for (; i < toks.length; i++){ const v = toks[i].t === 'op' ? toks[i].v : null; if (v === '(' || v === '{' || v === '[') d++; if (v === ')' || v === '}' || v === ']'){ d--; if (!d) break; } if (v === ',' && d === 1){ args.push([]); continue; } args[args.length - 1].push(toks[i]); }
    for (const b of m.body){ const k = b.t === 'id' ? m.params.indexOf(b.v) : -1; if (k >= 0) out.push(...(args[k] || [])); else out.push(...place([b])); }
  }
  return hit ? expand(out, macros, depth + 1) : out;
}

const PRIM = {
  cpp: new Set(['int','long','short','char','bool','float','double','void','unsigned','signed','size_t','string','auto','int8_t','int16_t','int32_t','int64_t','uint8_t','uint16_t','uint32_t','uint64_t','ptrdiff_t','ssize_t','wchar_t']),
  java: new Set(['int','long','short','byte','char','boolean','float','double','void','var']),
};
const CPP_TEMPLATES = new Set(['vector','map','unordered_map','set','unordered_set','multiset','multimap','unordered_multiset','pair','tuple','stack','queue','deque','priority_queue','array','list','forward_list','function','greater','less','shared_ptr','unique_ptr','weak_ptr','optional','initializer_list','hash','bitset','numeric_limits']);
const CPP_PLAIN = new Set(['stringstream','istringstream','ostringstream','exception','runtime_error','logic_error','out_of_range','invalid_argument','length_error','domain_error','overflow_error','underflow_error','range_error','bad_alloc','ostream','istream','iostream','TreeNode','ListNode','Node','random_device','mt19937']);
const CPP_TFUNCS = new Set(['max','min','make_pair','make_tuple','get','static_cast','dynamic_cast','reinterpret_cast','const_cast','accumulate','make_shared','make_unique','swap','gcd','lcm','clamp','uniform_int_distribution','is_same']);
const MODIFIERS = new Set(['public','private','protected','static','final','abstract','synchronized','volatile','transient','native','default','strictfp']);
const BP = { '??':1, '||':2, '&&':3, '|':4, '^':5, '&':6, '==':7, '!=':7, '===':7, '!==':7, '<=>':8, '<':8, '>':8, '<=':8, '>=':8, instanceof:8, in:8, '<<':9, '>>':9, '>>>':9, '+':10, '-':10, '*':11, '/':11, '%':11, '**':12 };
const ASSIGN = new Set(['=','+=','-=','*=','/=','%=','&=','|=','^=','<<=','>>=','>>>=','**=','&&=','||=','??=']);

class Parser {
  constructor(src, lang, toks){
    this.src = src; this.lang = lang; this.toks = toks || tokenize(src, lang); this.p = 0;
    this.js = lang === 'javascript'; this.java = lang === 'java'; this.cpp = lang === 'cpp';
    this.types = new Set(); this.tparams = new Set(); this.alias = new Map(); this.noIn = false;
    if (this.cpp) for (let i = 0; i + 1 < this.toks.length; i++){
      const t = this.toks[i], u = this.toks[i + 1];
      if (t.t === 'id' && u.t === 'id' && /^(class|struct|typename|enum|union)$/.test(t.v)) this.types.add(u.v === 'class' && this.toks[i + 2] ? this.toks[i + 2].v : u.v);
      if (t.v === 'using' && u.t === 'id' && this.toks[i + 2].v === '=') this.types.add(u.v);
    }
  }
  get t(){ return this.toks[this.p]; }
  peek(k = 1){ return this.toks[Math.min(this.p + k, this.toks.length - 1)]; }
  is(v, tok = this.t){ return (tok.t === 'op' || tok.t === 'id') && tok.v === v; }
  isOp(v){ return this.t.t === 'op' && this.t.v === v; }
  next(){ return this.toks[this.p++]; }
  eat(v){ if (this.is(v)){ this.p++; return true; } return false; }
  bad(msg, tok = this.t){ throw new CSyntaxError(`${msg} on line ${tok.line + 1}`, tok); }
  show(tok = this.t){ return tok.t === 'eof' ? 'end of file' : tok.t === 'num' ? 'a number' : tok.t === 'str' || tok.t === 'tmpl' ? 'a string' : tok.t === 'chr' ? 'a character' : `'${tok.v}'`; }
  want(v){ if (!this.is(v)){ const prev = this.toks[this.p - 1]; this.bad(`Expected '${v}' but found ${this.show()}`, v === ';' && prev ? prev : this.t); } return this.next(); }
  ident(){ if (this.t.t !== 'id') this.bad(`Expected a name but found ${this.show()}`); return this.next().v; }
  wantGt(){ // '>' closing a template list; splits '>>'
    if (this.t.t === 'op' && this.t.v !== '>' && /^>+=?$/.test(this.t.v)){
      const t = this.t;
      this.toks.splice(this.p, 1, Object.assign({}, t, { v: '>', e: t.s + 1 }), Object.assign({}, t, { v: t.v.slice(1), s: t.s + 1, col: t.col + 1 }));
    }
    this.want('>');
  }
  N(type, from, props){ const last = this.toks[Math.max(0, this.p - 1)]; return Object.assign({ type, line: from.line, s: from.s, e: last.e }, props); }
  semi(){
    if (this.eat(';')) return;
    if (this.js && (this.t.nl || this.is('}') || this.t.t === 'eof')) return;
    this.want(';');
  }

  // ---------- types (C++, Java) ----------
  typeStart(tok = this.t){
    if (tok.t !== 'id') return false;
    if (PRIM[this.lang].has(tok.v)) return true;
    if (this.java) return !JAVA_KW.has(tok.v);
    return CPP_TEMPLATES.has(tok.v) || CPP_PLAIN.has(tok.v) || this.types.has(tok.v) || this.tparams.has(tok.v) || /^(const|std|typename|struct|class|constexpr|static|mutable|volatile|register|inline)$/.test(tok.v);
  }
  parseType(){
    const from = this.t, T = { n: null, a: [], p: 0, r: false, d: 0, c: false };
    if (this.java){
      while (this.eat('final') || this.is('@') && (this.next(), this.next()));
      if (this.eat('?')){ T.n = 'Object'; if (this.eat('extends') || this.eat('super')) return this.parseType(); return T; }
      if (!this.typeStart()) this.bad(`Expected a type but found ${this.show()}`);
      T.n = this.next().v;
      this.targs(T);
      while (this.is('.') && this.peek().t === 'id'){ this.next(); T.n = this.next().v; this.targs(T); }
      while (this.is('&')){ this.next(); this.parseType(); }
      while (this.is('[') && this.is(']', this.peek())){ this.p += 2; T.d++; }
      return T;
    }
    let base = [], seen = false;
    for (;;){
      const v = this.t.v;
      if (this.t.t !== 'id') break;
      if (/^(const|constexpr|static|mutable|volatile|register|inline|typename|struct|class|virtual|explicit|friend|extern)$/.test(v)){ if (v === 'const') T.c = true; if (v === 'static') T.st = true; this.next(); continue; }
      if (seen) break;
      if (/^(unsigned|signed|long|short|int|char|double)$/.test(v)){
        while (/^(unsigned|signed|long|short|int|char|double|const)$/.test(this.t.v) && this.t.t === 'id') base.push(this.next().v);
        base = base.filter(x => x !== 'const' && x !== 'signed');
        const u = base.includes('unsigned'), l = base.filter(x => x === 'long').length;
        T.n = base.includes('char') ? (u ? 'uchar' : 'char') : base.includes('double') ? 'double' : l ? (u ? 'ulong' : 'long') : base.includes('short') ? (u ? 'ushort' : 'short') : u ? 'uint' : 'int';
        seen = true; continue;
      }
      if (v === 'std' && this.is('::', this.peek())){ this.p += 2; continue; }
      if (!this.typeStart()) break;
      this.next();
      T.n = { size_t: 'ulong', uint64_t: 'ulong', uint32_t: 'uint', int64_t: 'long', int32_t: 'int', int16_t: 'short', int8_t: 'char', uint8_t: 'uchar', uint16_t: 'ushort', ptrdiff_t: 'long', ssize_t: 'long' }[v] || v;
      if (this.alias.has(v)){ const A = this.alias.get(v); const keep = { c: T.c, st: T.st }; Object.assign(T, A, { a: A.a.slice() }, keep); }
      else this.targs(T);
      while (this.is('::') && this.peek().t === 'id' && (/iterator$|^size_type$|^value_type$/.test(this.peek().v) || this.types.has(this.peek().v))){ this.next(); const m = this.next().v; if (/iterator$/.test(m)) { T.of = T.n; T.n = 'iterator'; T.a = []; } else if (/^(size_type)$/.test(m)) { T.n = 'ulong'; T.a = []; } else if (m === 'value_type') Object.assign(T, T.a[0] || { n: 'auto' }); else { T.n = m; this.targs(T); } }
      seen = true;
    }
    if (!T.n) this.bad(`Expected a type but found ${this.show()}`, from);
    this.ptrs(T);
    return T;
  }
  ptrs(T){ for (;;){ if (this.eat('*')) T.p++; else if (this.isOp('&') || this.isOp('&&')){ this.next(); T.r = true; } else if (this.is('const')){ this.next(); if (!T.p) T.c = true; } else break; } }
  targs(T){
    if (!this.isOp('<')) return;
    this.next();
    while (!(this.t.t === 'op' && this.t.v[0] === '>')){
      if (this.cpp && (this.t.t === 'num' || (this.t.t === 'id' && !this.typeStart()))){ this.noGt = (this.noGt || 0) + 1; const x = this.binary(9.5); this.noGt--; T.a.push({ expr: x }); }
      else if (this.cpp && this.is('decltype')){ this.next(); this.want('('); const x = this.expr(); this.want(')'); T.a.push({ n: 'decltype', a: [], p: 0, x }); this.ptrs(T.a[T.a.length-1]); }
      else {
        const A = this.parseType();
        if (this.java && this.eat('extends')) this.parseType(); // <T extends Comparable<T>>
        if (this.cpp && this.is('(')){ this.next(); while (!this.is(')')){ this.parseType(); if (this.t.t === 'id') this.next(); if (!this.eat(',')) break; } this.want(')'); A.fn = true; }
        T.a.push(A);
      }
      if (!this.eat(',')) break;
    }
    this.wantGt();
  }

  // ---------- program ----------
  program(){
    const body = [];
    while (this.t.t !== 'eof'){ const s = this.top(); if (s) body.push(s); }
    return { type: 'Program', body, line: 0, s: 0, e: this.src.length };
  }
  top(){
    if (this.eat(';')) return null;
    if (this.js) return this.stmt();
    if (this.java){
      if (this.is('import') || this.is('package')){ const from = this.next(); let s = ''; while (!this.is(';')){ if (this.t.t === 'eof') this.bad("Expected ';'", from); s += this.next().v; } this.next(); return null; }
      return this.javaMember(null);
    }
    return this.cppTop();
  }

  // ---------- Java declarations ----------
  mods(){ const m = new Set(); for (;;){ if (this.is('@') && !this.is('interface', this.peek())){ this.next(); this.ident(); while (this.eat('.')) this.ident(); if (this.is('(')) this.skipParens(); } else if (this.t.t === 'id' && MODIFIERS.has(this.t.v) && !(this.t.v === 'default' && (this.is(':', this.peek()) || this.is('->', this.peek())))) m.add(this.next().v); else return m; } }
  skipParens(){ let d = 0; do { if (this.is('(')) d++; if (this.is(')')) d--; if (this.t.t === 'eof') this.bad("Missing ')'"); this.next(); } while (d); }
  javaMember(cls){
    const from = this.t, m = this.mods(), st = m.has('static');
    if (this.is('class') || this.is('interface') || this.is('enum') || (this.is('record') && this.peek().t === 'id' && (this.is('(', this.peek(2)) || this.is('<', this.peek(2))))) return Object.assign(this.javaClass(), { static: st || this.is('enum') });
    if (cls && this.is('{')) return this.N('Init', from, { static: st, body: this.block() });
    if (this.isOp('<')){ const D = { a: [] }; this.targs(D); }
    let T = null, name;
    if (cls && this.t.t === 'id' && this.t.v === cls.name && (this.is('(', this.peek()) || (cls.record && this.is('{', this.peek())))){ name = this.next().v; if (!this.is('(')) return this.N('Method', from, { name: '<init>', params: cls.record, body: this.block(), static: false, compact: true }); }
    else { T = this.parseType(); name = this.ident(); }
    if (this.is('(')){
      const params = this.params();
      while (this.is('[')){ this.next(); this.want(']'); T.d++; }
      if (this.eat('throws')) do this.parseType(); while (this.eat(','));
      let body = null; if (this.is('{')) body = this.block(); else this.want(';');
      return this.N('Method', from, { name: T ? name : '<init>', ret: T, params, body, static: st, pub: m.has('public') });
    }
    const decls = [this.declTail(T, name)];
    while (this.eat(',')) decls.push(this.declTail(T, this.ident()));
    this.want(';');
    return this.N('Field', from, { decls, static: st });
  }
  declTail(T, name){
    const from = this.toks[this.p - 1];
    T = Object.assign({}, T);
    while (this.java && this.is('[')){ this.next(); this.want(']'); T.d++; }
    let init = null;
    if (this.eat('=')) init = this.is('{') ? this.initList() : this.assign();
    return { name, T, init, line: from.line, s: from.s, e: this.toks[this.p - 1].e };
  }
  javaClass(){
    const from = this.next(), kind = from.v, name = this.ident(), c = { name, kind, bases: [], members: [] };
    if (this.isOp('<')) this.targs({ a: [] });
    if (kind === 'record') c.record = this.params();
    if (this.eat('extends')){ do c.bases.push(this.parseType()); while (this.eat(',')); }
    if (this.eat('implements')) do c.bases.push(this.parseType()); while (this.eat(','));
    this.want('{');
    if (kind === 'enum'){
      c.enums = [];
      while (this.t.t === 'id' && !this.is(';')){ const f = this.t, n = this.ident(); c.enums.push({ name: n, args: this.is('(') ? this.args() : [], line: f.line }); if (this.is('{')) this.bad('Enum constants with bodies are not supported'); if (!this.eat(',')) break; }
      this.eat(';');
    }
    this.members(c);
    return this.N('Class', from, c);
  }
  members(c){ while (!this.is('}')){ if (this.t.t === 'eof') this.bad("Missing '}'"); if (this.eat(';')) continue; c.members.push(this.javaMember(c)); } this.want('}'); }

  // ---------- parameters ----------
  params(){
    this.want('('); const ps = [];
    while (!this.is(')')){
      const from = this.t;
      if (this.js){ const x = this.is('...') ? (this.next(), this.N('Spread', from, { x: this.primary() })) : this.assign(); ps.push({ pat: x }); }
      else {
        if (this.cpp && this.is('void') && this.is(')', this.peek())){ this.next(); break; }
        const T = this.parseType(); let rest = false;
        if (this.eat('...')) rest = true;
        let name = null;
        if (this.cpp && this.is('(')){ this.next(); this.eat('*') || this.eat('&'); name = this.ident(); this.want(')'); if (this.is('(')) this.skipParens(); else if (this.eat('[')){ if (!this.is(']')) this.expr(); this.want(']'); } }
        else if (this.t.t === 'id') name = this.ident();
        while (this.is('[')){ this.next(); if (!this.is(']')) this.expr(); this.want(']'); if (this.java) T.d++; else T.arr = (T.arr || 0) + 1; }
        let def = null; if (this.eat('=')) def = this.is('{') ? this.initList() : this.assign();
        ps.push({ name, T, rest, def });
      }
      if (!this.eat(',')) break;
    }
    this.want(')');
    return ps;
  }

  // ---------- C++ declarations ----------
  cppTop(){
    const from = this.t;
    if (this.is('using')){
      this.next();
      if (this.is('namespace')){ while (!this.eat(';')) this.next(); return null; }
      const name = this.ident();
      if (this.eat('=')){ this.types.add(name); this.alias.set(name, this.parseType()); if (this.is('(')) this.skipParens(); } else while (!this.is(';')) this.next();
      this.want(';'); return null;
    }
    if (this.is('typedef')){ this.next(); const T = this.parseType(); const name = this.ident(); if (this.is('[')) this.bad('typedef of array types is not supported'); this.types.add(name); this.alias.set(name, T); this.want(';'); return null; }
    if (this.is('template')){ this.templateHead(); return this.cppTop(); }
    if (this.is('namespace')) this.bad('Custom namespaces are not supported');
    if ((this.is('class') || this.is('struct')) && this.peek().t === 'id' && (this.is('{', this.peek(2)) || this.is(':', this.peek(2)) || this.is('final', this.peek(2)))) return this.cppClass();
    if ((this.is('class') || this.is('struct')) && this.is(';', this.peek(2))){ this.p += 3; return null; }
    if (this.is('enum')) return this.cppEnum();
    return this.cppDecl(true, null);
  }
  templateHead(){ this.next(); this.want('<'); while (!(this.t.t === 'op' && this.t.v[0] === '>')){ if (this.eat('typename') || this.eat('class')){ this.eat('...'); if (this.t.t === 'id') this.tparams.add(this.next().v); if (this.eat('=')) this.parseType(); } else { this.parseType(); if (this.t.t === 'id') this.ident(); } if (!this.eat(',')) break; } this.wantGt(); }
  cppEnum(){
    const from = this.next(); this.eat('class') || this.eat('struct'); const name = this.t.t === 'id' ? this.ident() : null; if (this.eat(':')) this.parseType();
    if (name) this.types.add(name);
    this.want('{'); const items = [];
    while (!this.is('}')){ const n = this.ident(); items.push({ name: n, init: this.eat('=') ? this.assign() : null }); if (!this.eat(',')) break; }
    this.want('}'); this.want(';');
    if (name) this.alias.set(name, { n: 'int', a: [], p: 0, r: false, d: 0 });
    return this.N('Enum', from, { name, items });
  }
  cppClass(){
    const from = this.next(), c = { name: this.ident(), kind: from.v, bases: [], members: [] };
    this.types.add(c.name); this.eat('final');
    if (this.eat(':')) do { while (/^(public|private|protected|virtual)$/.test(this.t.v)) this.next(); c.bases.push(this.parseType()); } while (this.eat(','));
    this.want('{');
    let pub = c.kind === 'struct';
    while (!this.is('}')){
      if (this.t.t === 'eof') this.bad("Missing '}'");
      if (this.eat(';')) continue;
      if (/^(public|private|protected)$/.test(this.t.v) && this.is(':', this.peek())){ pub = this.next().v === 'public'; this.next(); continue; }
      if (this.is('friend')) this.next();
      let m;
      if (this.is('~') || (this.is('virtual') && this.is('~', this.peek()))){ this.eat('virtual'); this.next(); this.ident(); this.params(); while (!this.is('{') && !this.is(';')) this.next(); if (this.is('{')) this.block(); else this.next(); continue; }
      if (this.is('template')) this.templateHead();
      if (this.is('using') || this.is('typedef') || this.is('class') || this.is('struct') || this.is('enum')) m = this.cppTop();
      else m = this.cppDecl(false, c);
      if (m){ m.pub = pub; c.members.push(m); }
    }
    this.want('}');
    const node = this.N('Class', from, c);
    if (this.t.t === 'id' || this.is('*')){ const T = { n: c.name, a: [], p: 0, r: false, d: 0 }; const decls = this.declarators(T); node.vars = this.N('Var', from, { T, decls }); }
    this.want(';');
    return node;
  }
  attrs(){ while (this.is('[') && this.is('[', this.peek())){ while (!this.is(']')) this.next(); this.next(); this.want(']'); } }
  // A function, constructor or variable declaration at file or class level.
  cppDecl(global, cls){
    this.attrs();
    const from = this.t;
    while (/^(explicit|inline|virtual|constexpr)$/.test(this.t.v)) this.next();
    if (cls && this.t.v === cls.name && this.is('(', this.peek())){ // constructor
      this.next(); const params = this.params(), inits = [];
      this.eat('noexcept');
      if (this.eat(':')) do { const n = this.ident(); const D = { a: [] }; this.targs(D); const line = this.t.line; inits.push({ name: n, args: this.is('{') ? [this.initList()] : this.args(), line }); } while (this.eat(','));
      if (this.eat('=')){ this.next(); this.want(';'); return null; }
      let body = null; if (this.is('{')) body = this.block(); else this.want(';');
      return body ? this.N('Method', from, { name: '<init>', params, inits, body }) : null;
    }
    if (!this.typeStart()) this.bad(`Unexpected ${this.show()}`);
    const T = this.parseType();
    if (this.is('operator')){ this.next(); let op = ''; if (this.is('(')){ this.next(); this.want(')'); op = '()'; } else while (!this.is('(')) op += this.next().v; return this.method(from, T, 'operator' + op); }
    if (this.is('[') && T.n === 'auto'){ const d = this.declarators(T); this.want(';'); return this.N('Var', from, { T, decls: d }); }
    if (this.t.t === 'id' && this.is('::', this.peek())){ const owner = this.ident(); this.next(); if (!this.is('(', this.peek())){ const d = this.declarators(T)[0]; this.want(';'); return this.N('StaticDef', from, { owner, d }); } const m = this.method(from, T, this.ident()); if (m) m.outer = owner; return m; }
    if (this.t.t === 'id' && this.is('(', this.peek()) && this.isFunctionAhead()) return this.method(from, T, this.ident());
    const decls = this.declarators(T, !global);
    this.want(';');
    return this.N(cls ? 'Field' : 'Var', from, { T, decls, static: !!T.st });
  }
  isFunctionAhead(){ // at `name (`: function or variable with constructor arguments?
    let i = this.p + 1, d = 0;
    do { const v = this.toks[i].t === 'op' ? this.toks[i].v : null; if (v === '(') d++; if (v === ')') d--; i++; } while (d && i < this.toks.length);
    const a = this.toks[i];
    if (a.v === '{' || a.v === 'const' || a.v === 'override' || a.v === 'noexcept' || a.v === '->' || a.v === '=') return true;
    const inner = this.peek(2);
    return a.v === ';' && (inner.v === ')' || this.typeStart(inner));
  }
  method(from, T, name){
    const params = this.params();
    while (/^(const|override|noexcept|final)$/.test(this.t.v)) this.next();
    let ret = T; if (this.eat('->')) ret = this.parseType();
    if (this.eat('=')){ this.next(); this.want(';'); return null; }
    let body = null; if (this.is('{')) body = this.block(); else this.want(';');
    return body ? this.N('Method', from, { name, ret, params, body, static: !!T.st }) : null;
  }
  declarators(T, field){
    const out = [];
    do {
      const from = this.t, D = Object.assign({}, T, { a: T.a });
      if (out.length){ D.p = 0; D.r = false; } // `int *a, b`
      if (out.length || this.is('*') || this.is('&')) this.ptrs(D);
      if (!out.length) { T._first = D; }
      let names = null, name = null;
      if (this.is('[') && T.n === 'auto'){ this.next(); names = []; do names.push(this.ident()); while (this.eat(',')); this.want(']'); }
      else if (this.is('(') && this.is('*', this.peek())){ this.bad('Function pointers are not supported; use std::function or auto'); }
      else name = this.ident();
      const dims = [];
      while (this.is('[')){ this.next(); dims.push(this.is(']') ? null : this.expr()); this.want(']'); }
      let init = null, args = null;
      if (this.eat('=')) init = this.is('{') ? this.initList() : this.assign();
      else if (this.is('(')) args = this.args();
      else if (this.is('{')) init = this.initList();
      else if (field && this.eat(':')) this.expr(); // bit field
      out.push({ name, names, T: D, dims: dims.length ? dims : null, init, args, line: from.line, s: from.s, e: this.toks[this.p - 1].e });
    } while (this.eat(','));
    return out;
  }

  // ---------- statements ----------
  block(){ const from = this.want('{'), body = []; while (!this.is('}')){ if (this.t.t === 'eof') this.bad("Missing '}' for the block", from); const s = this.stmt(); if (s) body.push(s); } this.next(); return this.N('Block', from, { body }); }
  varDecl(){ // at the start of a local declaration, or null
    const from = this.t;
    if (this.js){
      const kind = this.next().v, decls = [];
      do { const f = this.t; const pat = this.primary(); let init = null; if (this.eat('=')) init = this.assign(); decls.push({ pat, name: pat.type === 'Id' ? pat.name : null, init, line: f.line, s: f.s, e: this.toks[this.p - 1].e }); } while (this.eat(','));
      return this.N('Var', from, { kind, decls });
    }
    if (this.java){
      this.mods();
      const T = this.parseType();
      if (this.t.t !== 'id' || !['=', ';', ',', ':', '['].some(v => this.is(v, this.peek()))) return null;
      const decls = [this.declTail(T, this.ident())]; while (this.eat(',')) decls.push(this.declTail(T, this.ident()));
      return this.N('Var', from, { T, decls });
    }
    if (!this.typeStart()) return null;
    const T = this.parseType();
    if (this.is('[') && T.n === 'auto' || this.t.t === 'id' && ['=', ';', ',', ':', '[', '(', '{', ')'].some(v => this.is(v, this.peek()))) return this.N('Var', from, { T, decls: this.declaratorsLocal(T) });
    return null;
  }
  declaratorsLocal(T){ return this.declarators(T); }
  tryDecl(){
    if (this.js) return this.is('var') || this.is('const') || (this.is('let') && (this.peek().t === 'id' || this.is('[', this.peek()) || this.is('{', this.peek()))) ? this.varDecl() : null;
    if (!(this.typeStart() || this.is('final') || this.is('@') || this.is('unsigned'))) return null;
    // Look ahead without committing: `Type name` starts a declaration, anything else is an expression.
    const p = this.p, copy = this.toks;
    this.toks = copy.slice();
    let ok = false;
    try {
      if (this.java) this.mods();
      const T = this.parseType();
      ok = this.t.t === 'id' && !JAVA_KW.has(this.t.v) && (this.cpp ? ['=', ';', ',', ':', '[', '(', '{'] : ['=', ';', ',', ':', '[']).some(v => this.is(v, this.peek())) || (this.cpp && T.n === 'auto' && this.is('['));
    } catch (e){ if (!(e instanceof CSyntaxError)) throw e; }
    this.toks = copy; this.p = p;
    return ok ? this.varDecl() : null;
  }
  stmt(){
    const from = this.t;
    if (this.eat(';')) return null;
    if (this.is('{')) return this.block();
    if (from.t === 'id'){
      const label = this.is(':', this.peek()) && !/^(default|case|public|private)$/.test(from.v);
      if (label){ this.p += 2; const s = this.stmt(); return this.N('Label', from, { name: from.v, body: s }); }
      switch (from.v){
        case 'if': {
          this.next(); this.eat('constexpr'); this.want('(');
          let init = null, d = this.cpp ? this.tryDecl() : null, test;
          if (d){ if (this.eat(';')){ init = d; test = this.expr(); } else { init = d; test = { type: 'Id', name: d.decls[0].name, line: d.line, s: d.s, e: d.e }; } } else test = this.expr();
          this.want(')');
          const body = this.stmt(); let other = null; if (this.eat('else')) other = this.stmt();
          return this.N('If', from, { init, test, body, other });
        }
        case 'while': { this.next(); this.want('('); const test = this.expr(); this.want(')'); return this.N('While', from, { test, body: this.stmt() }); }
        case 'do': { this.next(); const body = this.stmt(); this.want('while'); this.want('('); const test = this.expr(); this.want(')'); this.eat(';'); return this.N('Do', from, { test, body }); }
        case 'for': return this.forStmt();
        case 'return': { this.next(); let x = null; if (!this.is(';') && !this.is('}') && !(this.js && this.t.nl) && this.t.t !== 'eof') x = this.is('{') && this.cpp ? this.initList() : this.expr(); this.semi(); return this.N('Return', from, { x }); }
        case 'break': case 'continue': { this.next(); let l = null; if (this.t.t === 'id' && !this.t.nl && !this.is('}')) l = this.next().v; this.semi(); return this.N(from.v === 'break' ? 'Break' : 'Continue', from, { label: l }); }
        case 'switch': { const s = this.switchBody(); if (this.is(';')) this.next(); return s; }
        case 'throw': { this.next(); const x = this.is(';') ? null : this.expr(); this.semi(); return this.N('Throw', from, { x }); }
        case 'try': {
          this.next(); if (this.java && this.is('(')) this.bad('try-with-resources is not supported');
          const body = this.block(), catches = []; let fin = null;
          while (this.eat('catch')){
            let name = null, types = null, pat = null;
            if (this.js){ if (this.eat('(')){ pat = this.primary(); this.want(')'); } }
            else { this.want('('); if (this.eat('...')) types = null; else { this.mods(); types = [this.parseType()]; while (this.eat('|')) types.push(this.parseType()); if (this.t.t === 'id') name = this.ident(); } this.want(')'); }
            const f = this.t; catches.push({ name, types, pat, body: this.block(), line: f.line });
          }
          if (this.eat('finally')) fin = this.block();
          return this.N('Try', from, { body, catches, fin });
        }
        case 'function': if (this.js){ this.next(); if (this.is('*')) this.bad('Generator functions are not supported in JavaScript yet'); const name = this.ident(); return this.N('Func', from, { name, params: this.params(), body: this.block() }); } break;
        case 'async': if (this.js && this.is('function', this.peek())) this.bad('async functions are not supported'); break;
        case 'class': if (this.js) return this.jsClass(true); if (this.java) return this.javaClass(); return this.cppTop();
        case 'struct': case 'enum': case 'typedef': case 'using': if (this.cpp) return this.cppTop(); if (this.java && from.v === 'enum') return this.javaClass(); break;
        case 'record': if (this.java && this.peek().t === 'id' && this.is('(', this.peek(2))) return this.javaClass(); break;
        case 'final': case 'static': if (this.java && this.is('class', this.peek())){ this.mods(); return this.javaClass(); } break;
        case 'import': case 'export': if (this.js){ if (from.v === 'import'){ while (!this.is(';') && !(this.t.nl && this.t !== from) && this.t.t !== 'eof') this.next(); this.eat(';'); return null; } this.next(); this.eat('default'); return this.stmt(); } break;
        case 'yield': if (this.java){ this.next(); const x = this.expr(); this.want(';'); return this.N('Yield', from, { x }); } break;
        case 'goto': this.bad('goto is not supported');
      }
    }
    const d = this.tryDecl();
    if (d){ this.semi(); d.e = this.toks[this.p - 1].e; return d; }
    const x = this.expr(); this.semi();
    return this.N('Expr', from, { x });
  }
  forStmt(){
    const from = this.next(); this.want('(');
    let init = null;
    if (!this.is(';')){
      this.noIn = true; init = this.tryDecl(); this.noIn = false;
      if (!init){ const f = this.t; this.noIn = true; const x = this.expr(); this.noIn = false; init = this.N('Expr', f, { x }); }
      const each = this.js ? (this.is('of') ? 'of' : this.is('in') ? 'in' : null) : this.is(':') ? 'of' : null;
      if (each){
        this.next(); const iter = this.cpp && this.is('{') ? this.initList() : this.expr(); this.want(')');
        return this.N('ForEach', from, { decl: init.type === 'Var' ? init : null, target: init.type === 'Var' ? null : init.x, iter, each, body: this.stmt() });
      }
    }
    this.want(';');
    const test = this.is(';') ? null : this.expr(); this.want(';');
    const upd = this.is(')') ? null : this.expr(); this.want(')');
    return this.N('For', from, { init, test, upd, body: this.stmt() });
  }
  switchBody(){
    const from = this.next(); this.want('('); const disc = this.expr(); this.want(')'); this.want('{');
    const cases = []; let arrow = false;
    while (!this.is('}')){
      const f = this.t, tests = []; let dflt = false;
      if (this.eat('default')) dflt = true;
      else { this.want('case'); do { if (this.is('default')){ this.next(); dflt = true; } else { this.noArrow = true; tests.push(this.ternary()); this.noArrow = false; } } while (this.eat(',')); }
      if (this.java && this.eat('->')){
        arrow = true; let body, value = null;
        if (this.is('{')) body = [this.block()]; else if (this.is('throw')) body = [this.stmt()]; else { const g = this.t; value = this.expr(); this.want(';'); body = [this.N('Expr', g, { x: value })]; }
        cases.push({ tests, dflt, body, value, line: f.line }); continue;
      }
      this.want(':'); const body = [];
      while (!this.is('case') && !this.is('default') && !this.is('}')){ if (this.t.t === 'eof') this.bad("Missing '}'"); const s = this.stmt(); if (s) body.push(s); }
      cases.push({ tests, dflt, body, line: f.line });
    }
    this.want('}');
    return this.N('Switch', from, { disc, cases, arrow });
  }
  jsClass(decl){
    const from = this.next(); let name = null; if (this.t.t === 'id' && !this.is('extends')) name = this.ident();
    const c = { name, kind: 'class', bases: [], members: [], isExpr: !decl };
    if (this.eat('extends')) c.bases.push(this.unary());
    this.want('{');
    while (!this.is('}')){
      if (this.eat(';')) continue;
      const f = this.t; let st = false, acc = null;
      const isName = () => !['(', '=', ';', '}'].some(v => this.is(v, this.peek()));
      if (this.is('static') && isName()){ this.next(); st = true; if (this.is('{')){ c.members.push(this.N('Init', f, { static: true, body: this.block() })); continue; } }
      if (this.is('async') && isName()) this.bad('async methods are not supported');
      if (this.is('*')) this.bad('Generator methods are not supported in JavaScript yet');
      if ((this.is('get') || this.is('set')) && isName()) acc = this.next().v;
      let key = null, name2;
      if (this.eat('[')){ key = this.assign(); this.want(']'); } else name2 = String(this.t.t === 'num' ? this.next().v.v : this.next().v);
      if (this.is('(')) c.members.push(this.N('Method', f, { name: name2 === 'constructor' && !st ? '<init>' : name2, key, params: this.params(), body: this.block(), static: st, acc }));
      else { let init = null; if (this.eat('=')) init = this.assign(); this.semi(); c.members.push(this.N('Field', f, { decls: [{ name: name2, init, line: f.line }], static: st })); }
    }
    this.want('}');
    return this.N('Class', from, c);
  }

  // ---------- expressions ----------
  expr(){ const from = this.t; let x = this.assign(); while (this.isOp(',')){ this.next(); x = this.N('Comma', from, { l: x, r: this.assign() }); } return x; }
  args(){ this.want('('); const a = []; while (!this.is(')')){ const f = this.t; if (this.js && this.eat('...')) a.push(this.N('Spread', f, { x: this.assign() })); else a.push(this.cpp && this.is('{') ? this.initList() : this.assign()); if (!this.eat(',')) break; } this.want(')'); return a; }
  initList(){ const from = this.want('{'), items = []; while (!this.is('}')){ if (this.is('.') && this.cpp){ this.next(); this.ident(); this.eat('='); } items.push(this.is('{') ? this.initList() : this.assign()); if (!this.eat(',')) break; } this.want('}'); return this.N('InitList', from, { items }); }
  parenClose(){ let d = 0, i = this.p; do { const t = this.toks[i]; if (t.t === 'op'){ if (t.v === '(') d++; if (t.v === ')') d--; } i++; } while (d && i < this.toks.length); return this.toks[i] || this.toks[this.toks.length - 1]; }
  arrowAhead(){
    if (this.cpp || this.noArrow) return false;
    const op = this.js ? '=>' : '->';
    if (this.t.t === 'id' && this.is(op, this.peek())) return true;
    return this.is('(') && this.is(op, this.parenClose());
  }
  arrow(){
    const from = this.t; let params;
    if (this.t.t === 'id'){ const f = this.next(); params = this.js ? [{ pat: this.N('Id', f, { name: f.v }) }] : [{ name: f.v, T: null }]; }
    else if (this.js) params = this.params();
    else if (this.peek().t === 'id' && (this.is(',', this.peek(2)) || this.is(')', this.peek(2)))){ this.next(); params = []; do params.push({ name: this.ident(), T: null }); while (this.eat(',')); this.want(')'); }
    else params = this.params();
    this.next();
    const saved = this.noIn; this.noIn = false;
    let body, isExpr = false;
    if (this.is('{')) body = this.block(); else { const f = this.t; const x = this.assign(); isExpr = true; body = this.N('Return', f, { x }); }
    this.noIn = saved;
    return this.N('Fn', from, { params, body, isExpr, arrow: true });
  }
  assign(){
    const from = this.t;
    if (this.arrowAhead()) return this.arrow();
    if (this.js && this.is('async') && !this.peek().nl && (this.is('(', this.peek()) || this.is('function', this.peek()))) this.bad('async functions are not supported');
    if (this.js && this.is('yield')) this.bad('Generator functions are not supported in JavaScript yet');
    const l = this.ternary();
    if (this.t.t === 'op' && ASSIGN.has(this.t.v) && !(this.noGt && this.t.v[0] === '>')){
      const op = this.next().v;
      if (!['Id', 'Member', 'Index', 'Un', 'Arr', 'Obj', 'Call', 'Cond', 'Upd', 'Asg'].includes(l.type)) this.bad('Invalid assignment target', from);
      const r = this.cpp && this.is('{') ? this.initList() : this.assign();
      return this.N('Asg', from, { op, l, r });
    }
    return l;
  }
  ternary(){
    const from = this.t, c = this.binary(0);
    if (!this.isOp('?')) return c;
    this.next(); const saved = [this.noIn, this.noArrow]; this.noIn = false; this.noArrow = false;
    const a = this.assign(); this.want(':'); [this.noIn, this.noArrow] = saved;
    return this.N('Cond', from, { c, a, b: this.assign() });
  }
  binary(min){
    const from = this.t; let l = this.unary();
    for (;;){
      const t = this.t; if (t.t !== 'op' && t.t !== 'id') break;
      const bp = Object.prototype.hasOwnProperty.call(BP, t.v) ? BP[t.v] : 0;
      if (!bp || bp <= min || (t.t === 'id' && !(t.v === 'instanceof' && !this.cpp) && !(t.v === 'in' && this.js && !this.noIn))) break;
      if (this.noGt && t.t === 'op' && t.v[0] === '>') break;
      this.next();
      if (t.v === 'instanceof' && this.java){ this.eat('final'); const T = this.parseType(); const bind = this.t.t === 'id' && !this.is('instanceof') ? this.ident() : null; l = this.N('InstOf', from, { x: l, T, bind }); continue; }
      const r = this.binary(t.v === '**' ? bp - 1 : bp);
      l = this.N(t.v === '&&' || t.v === '||' || t.v === '??' ? 'Log' : 'Bin', from, { op: t.v, l, r });
    }
    return l;
  }
  unary(){
    const from = this.t;
    if (from.t === 'op'){
      if (from.v === '++' || from.v === '--'){ this.next(); return this.N('Upd', from, { op: from.v, prefix: true, x: this.unary() }); }
      if ('+-!~'.includes(from.v) || (this.cpp && (from.v === '*' || from.v === '&'))){
        this.next();
        if (from.v === '-' && this.t.t === 'num' && !this.is('**', this.peek())){ const n = this.t.v; if (n.edge || this.cpp && n.k === 'long' && n.v === 2147483648n){ this.next(); return this.postfix(this.N('Num', from, { k: 'int', v: -2147483648 })); } }
        return this.N('Un', from, { op: from.v, x: this.unary() });
      }
      if (from.v === '(' && !this.js){ const c = this.cast(); if (c) return c; }
    } else if (from.t === 'id'){
      if (this.js && /^(typeof|void|delete)$/.test(from.v)){ this.next(); return this.N('Un', from, { op: from.v, x: this.unary() }); }
      if (this.js && from.v === 'await') this.bad('await is not supported');
      if (this.cpp && from.v === 'delete'){ this.next(); if (this.eat('[')) this.want(']'); return this.N('Un', from, { op: 'delete', x: this.unary() }); }
      if (this.cpp && from.v === 'sizeof'){ this.next(); this.want('('); const T = this.typeStart() ? { T: this.parseType() } : { x: this.expr() }; this.want(')'); return this.N('Sizeof', from, T); }
    }
    return this.postfix(this.primary());
  }
  cast(){ // `(Type) operand`
    const from = this.t, p = this.p;
    if (!this.typeStart(this.peek())) return null;
    const copy = this.toks; this.toks = copy.slice();
    let T = null, ok = false;
    try { this.next(); T = this.parseType(); if (this.eat(')')){ const n = this.t, prim = PRIM[this.lang].has(copy[p + 1].v) || T.p > 0; ok = n.t === 'num' || n.t === 'str' || n.t === 'chr' || (n.t === 'id' && n.v !== 'instanceof') || n.v === '(' || n.v === '!' || n.v === '~' || (prim && /^(-|\+|\*|&|\+\+|--|\{)$/.test(n.v)); } } catch (e){ if (!(e instanceof CSyntaxError)) throw e; }
    if (!ok){ this.toks = copy; this.p = p; return null; }
    const x = this.arrowAhead() ? this.arrow() : this.unary();
    return this.N('Cast', from, { T, x });
  }
  primary(){
    const t = this.t, from = t;
    switch (t.t){
      case 'num': this.next(); return this.N('Num', from, { k: t.v.k, v: t.v.v });
      case 'str': { let v = this.next().v; while (this.cpp && this.t.t === 'str') v += this.next().v; return this.N('Str', from, { v }); }
      case 'chr': this.next(); return this.N('Chr', from, { v: t.v });
      case 're': this.next(); return this.N('Re', from, t.v);
      case 'tmpl': { this.next(); return this.N('Tmpl', from, { parts: t.v.map(p => { if (typeof p === 'string') return p; const q = new Parser(this.src, this.lang, p); return q.expr(); }) }); }
      case 'op': break;
      case 'eof': this.bad('Unexpected end of file');
      case 'id': return this.identPrimary();
    }
    if (this.is('(')){ this.next(); const s = [this.noIn, this.noGt, this.noArrow]; this.noIn = false; this.noGt = 0; this.noArrow = false; const x = this.expr(); this.want(')'); [this.noIn, this.noGt, this.noArrow] = s; const y = Object.assign({}, x, { s: from.s, e: this.toks[this.p - 1].e, paren: true }); return y; }
    if (this.is('[')){
      if (this.cpp) return this.cppLambda();
      this.next(); const items = [];
      while (!this.is(']')){ const f = this.t; if (this.is(',')){ this.next(); items.push(null); continue; } items.push(this.eat('...') ? this.N('Spread', f, { x: this.assign() }) : this.assign()); if (!this.eat(',')) break; }
      this.want(']'); return this.N('Arr', from, { items });
    }
    if (this.is('{') && this.js) return this.object();
    if (this.is('::')){ this.next(); return this.primary(); }
    this.bad(`Unexpected ${this.show()}`);
  }
  object(){
    const from = this.want('{'), props = [];
    while (!this.is('}')){
      const f = this.t;
      if (this.eat('...')){ props.push({ spread: this.assign() }); if (!this.eat(',')) break; continue; }
      let key = null, name = null, acc = null;
      if ((this.is('get') || this.is('set')) && ![',', ':', '(', '}', '='].some(v => this.is(v, this.peek()))) acc = this.next().v;
      if (this.eat('[')){ key = this.assign(); this.want(']'); }
      else if (this.t.t === 'str') name = this.next().v; else if (this.t.t === 'num') name = String(this.next().v.v); else name = this.ident();
      if (this.is('(')) props.push({ key, name, acc, value: this.N('Fn', f, { name, params: this.params(), body: this.block() }) });
      else if (this.eat(':')) props.push({ key, name, value: this.assign() });
      else { const id = this.N('Id', f, { name }); props.push({ name, value: this.isOp('=') ? (this.next(), this.N('Asg', f, { op: '=', l: id, r: this.assign() })) : id }); }
      if (!this.eat(',')) break;
    }
    this.want('}'); return this.N('Obj', from, { props });
  }
  cppLambda(){
    const from = this.want('['), caps = [];
    let def = null;
    while (!this.is(']')){
      if (this.is('&') && (this.is(',', this.peek()) || this.is(']', this.peek()))){ this.next(); def = '&'; }
      else if (this.eat('=')) def = '=';
      else if (this.eat('*')){ this.ident(); def = def || '='; }
      else { const ref = this.eat('&'), name = this.ident(); caps.push({ name, ref, init: this.eat('=') ? this.assign() : null }); }
      if (!this.eat(',')) break;
    }
    this.want(']');
    const params = this.is('(') ? this.params() : [];
    let mut = false, ret = null;
    while (/^(mutable|noexcept|constexpr)$/.test(this.t.v)){ if (this.t.v === 'mutable') mut = true; this.next(); }
    if (this.eat('->')) ret = this.parseType();
    return this.N('Fn', from, { params, body: this.block(), caps, def, mut, ret, lambda: true });
  }
  identPrimary(){
    const from = this.t, v = from.v;
    if (this.js || this.java){
      if (v === 'true' || v === 'false'){ this.next(); return this.N('Bool', from, { v: v === 'true' }); }
      if (v === 'null'){ this.next(); return this.N('Null', from, {}); }
      if (v === 'this'){ this.next(); return this.N('This', from, {}); }
      if (v === 'super'){ this.next(); return this.N('Super', from, {}); }
      if (v === 'new') return this.newExpr();
      if (v === 'switch' && this.java){ const s = this.switchBody(); s.type = 'SwitchX'; return s; }
    }
    if (this.js){
      if (v === 'function'){ this.next(); if (this.is('*')) this.bad('Generator functions are not supported in JavaScript yet'); const name = this.t.t === 'id' ? this.ident() : null; return this.N('Fn', from, { name, params: this.params(), body: this.block() }); }
      if (v === 'class') return this.jsClass(false);
      if (/^(if|for|while|return|else|const|var|case|switch|break|continue|throw|try|catch|finally|do|default|extends|instanceof|in)$/.test(v)) this.bad(`Unexpected ${this.show()}`);
      this.next(); return this.N('Id', from, { name: v });
    }
    if (this.java){
      if (JAVA_KW.has(v) && !PRIM.java.has(v)) this.bad(`Unexpected ${this.show()}`);
      // Type::method, int[]::new, List<String>::new
      if (PRIM.java.has(v) || this.is('[', this.peek()) && this.is(']', this.peek(2)) || (this.is('<', this.peek()) && /^[A-Z]/.test(v))){
        const p = this.p, copy = this.toks; this.toks = copy.slice();
        try { const T = this.parseType(); if (this.eat('::')){ const name = this.ident(); return this.N('MRef', from, { T, name }); } if (this.is('.') && this.is('class', this.peek())){ this.p += 2; return this.N('Str', from, { v: T.n }); } } catch (e){ if (!(e instanceof CSyntaxError)) throw e; }
        this.toks = copy; this.p = p;
        if (PRIM.java.has(v) && v !== 'var') this.bad(`Unexpected ${this.show()}`);
      }
      this.next(); return this.N('Id', from, { name: v });
    }
    // C++
    if (v === 'true' || v === 'false'){ this.next(); return this.N('Bool', from, { v: v === 'true' }); }
    if (v === 'nullptr' || v === 'NULL'){ this.next(); return this.N('Null', from, {}); }
    if (v === 'this'){ this.next(); return this.N('This', from, {}); }
    if (v === 'new') return this.newExpr();
    if (v === 'std' && this.is('::', this.peek())){ this.p += 2; return this.identPrimary(); }
    if (v === 'operator') this.bad('Calling operators by name is not supported');
    if (/^(static_cast|dynamic_cast|reinterpret_cast|const_cast)$/.test(v)){ this.next(); const T = { a: [] }; this.targs(T); this.want('('); const x = this.expr(); this.want(')'); return this.N('Cast', from, { T: T.a[0], x }); }
    if (/^(if|for|while|return|else|case|switch|break|continue|do|default|public|private|goto)$/.test(v)) this.bad(`Unexpected ${this.show()}`);
    if (CPP_TFUNCS.has(v) && this.is('<', this.peek())){ // max<int>(...), get<0>(t); but `max < x` stays a comparison
      const p = this.p, copy = this.toks; this.toks = copy.slice();
      try { this.next(); const T = { a: [] }; this.targs(T); if (this.is('(') || this.is('{')) return this.N('Id', from, { name: v, targs: T.a }); } catch (e){ if (!(e instanceof CSyntaxError)) throw e; }
      this.toks = copy; this.p = p;
    }
    const isType = this.typeStart() && !(this.is('::', this.peek()) && this.types.has(v));
    if (isType && (PRIM.cpp.has(v) || CPP_TEMPLATES.has(v) || CPP_PLAIN.has(v) || this.types.has(v) || this.tparams.has(v)) && ['(', '{', '<', '::', 'int', 'long', 'char'].some(x => this.is(x, this.peek()))){
      const T = this.parseType();
      if (this.is('(')) return this.N('Make', from, { T, args: this.args() });
      if (this.is('{')) return this.N('Make', from, { T, args: this.initList().items, brace: true });
      if (this.is('::')){ this.next(); const name = this.ident(); return this.N('Scope', from, { owner: T.n, T, name }); }
      this.bad(`Unexpected ${this.show()}`);
    }
    this.next();
    if (this.is('::')){ this.next(); if (this.is('~') || this.t.t !== 'id') this.bad(`Unexpected ${this.show()}`); const name = this.ident(); return this.N('Scope', from, { owner: v, name }); }
    return this.N('Id', from, { name: v });
  }
  newExpr(){
    const from = this.next();
    if (this.js){ if (this.eat('.')){ this.bad('new.target is not supported'); } let c = this.primary(); while (this.is('.') || this.is('[')){ if (this.eat('.')) c = this.N('Member', from, { o: c, name: this.ident() }); else { this.next(); c = this.N('Index', from, { o: c, i: this.expr() }); this.want(']'); } } return this.N('New', from, { cls: c, args: this.is('(') ? this.args() : [] }); }
    if (this.java){
      const T = { n: this.next().v, a: [], p: 0, r: false, d: 0 }; this.targs(T);
      while (this.eat('.')){ T.n = this.ident(); this.targs(T); }
      if (this.is('[')){
        const dims = []; let extra = 0;
        while (this.is('[')){ this.next(); if (this.is(']')) extra++; else dims.push(this.expr()); this.want(']'); }
        T.d = dims.length + extra;
        const init = this.is('{') ? this.initList() : null;
        return this.N('NewArr', from, { T, dims, init });
      }
      const args = this.args(); let body = null;
      if (this.is('{')){ body = { name: T.n, kind: 'class', bases: [T], members: [] }; this.next(); this.members(body); body = this.N('Class', from, body); body.anon = true; }
      return this.N('New', from, { T, args, body });
    }
    const T = this.parseType();
    if (this.is('[')){ const dims = []; while (this.eat('[')){ dims.push(this.expr()); this.want(']'); } let init = null; if (this.is('(')) { this.args(); init = { zero: true }; } else if (this.is('{')) init = this.initList(); return this.N('NewArr', from, { T, dims, init }); }
    const brace = this.is('{');
    return this.N('New', from, { T, args: brace ? this.initList().items : this.is('(') ? this.args() : [], brace });
  }
  postfix(x){
    const from = { line: x.line, s: x.s };
    for (;;){
      const t = this.t; if (t.t !== 'op' && !(this.js && t.t === 'tmpl')) return x;
      if (t.t === 'tmpl') this.bad('Tagged templates are not supported');
      if (t.v === '.' || (this.cpp && t.v === '->') || (this.js && t.v === '?.')){
        this.next(); const opt = t.v === '?.';
        if (this.java && this.isOp('<')) this.targs({ a: [] });
        if (opt && this.is('(')){ x = this.N('Call', from, { f: x, args: this.args(), opt }); continue; }
        if (opt && this.is('[')){ this.next(); x = this.N('Index', from, { o: x, i: this.expr(), opt }); this.want(']'); continue; }
        if (this.java && this.is('new')) this.bad('Qualified inner class creation is not supported');
        if (this.java && this.is('this')){ this.next(); x = this.N('This', from, { of: x.name }); continue; }
        if (this.cpp) this.eat('template');
        const line = this.t.line; const name = this.ident();
        x = this.N('Member', from, { o: x, name, arrow: t.v === '->', opt }); x.mline = line;
        if (this.cpp && this.isOp('<') && name === 'get') this.targs({ a: [] });
      } else if (t.v === '(') x = this.N('Call', { line: x.mline !== undefined ? x.mline : x.line, s: x.s }, { f: x, args: this.args() });
      else if (t.v === '['){ this.next(); const s = this.noIn; this.noIn = false; const i = this.cpp && this.is('{') ? this.initList() : this.expr(); this.noIn = s; this.want(']'); x = this.N('Index', from, { o: x, i }); }
      else if ((t.v === '++' || t.v === '--') && !(this.js && t.nl)){ this.next(); x = this.N('Upd', from, { op: t.v, prefix: false, x }); }
      else if (this.java && t.v === '::'){ this.next(); x = this.N('MRef', from, { x, name: this.ident() }); }
      else return x;
    }
  }
}
const JAVA_KW = new Set(['if','else','for','while','do','switch','case','default','break','continue','return','throw','try','catch','finally','new','this','super','null','true','false','instanceof','import','package','class','interface','enum','extends','implements','assert','synchronized','delete','sizeof','operator','using','typedef','template','goto','not','and','or']);

function parse(src, lang){ return new Parser(src, lang).program(); }

const exportObj = { parse, tokenize, CSyntaxError };
if (typeof module !== 'undefined') module.exports = exportObj;
else self.CLikeParser = exportObj;
})();
