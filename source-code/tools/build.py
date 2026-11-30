"""
Builds the single-file deliverable release/ING_Space_Optimizer.html (Python standard library only).

The app's source is plain JavaScript modules (src/) plus the vendored Lit library (vendor/), loaded
by index.html through an import map. A page opened from disk (file://) cannot load module files, so
the build puts everything in one HTML file:

- every module reached from src/main.js is wrapped in a function, its `import` / `export`
  statements turned into lookups in a small module table, and the whole is inlined in one script;
- the optimisation worker (src/engine/solver.worker.js and its modules) is built the same way, as
  a classic script embedded as text and started from a Blob URL;
- the stylesheets are inlined, with the font files as data: URLs;
- a strict Content-Security-Policy is added: only that inline script may run (allowed by its
  SHA-256 hash), and no connection to any server is possible.

Usage: python tools/build.py [--out release/ING_Space_Optimizer.html]
"""
import argparse
import base64
import hashlib
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRY = 'src/main.js'
WORKER_ENTRY = 'src/engine/solver.worker.js'
WORKER_EXPRESSION = "new Worker(new URL('./solver.worker.js', import.meta.url), { type: 'module' })"

CSP = '; '.join([
    "default-src 'none'",
    'script-src {hashes}',
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data:',
    'worker-src blob:',
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
])


class BuildError(Exception):
    pass


def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


# --- Module resolution (relative paths, and bare names through index.html's import map)

def import_map():
    html = read('index.html')
    m = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)
    if not m:
        raise BuildError('index.html has no import map')
    return json.loads(m.group(1))['imports']


def resolve(spec, importer, imports):
    if spec.startswith('./') or spec.startswith('../'):
        path = os.path.normpath(os.path.join(os.path.dirname(importer), spec))
    elif spec in imports:
        path = os.path.normpath(imports[spec])
    else:
        prefix = max((k for k in imports if k.endswith('/') and spec.startswith(k)), key=len, default=None)
        if prefix is None:
            raise BuildError(f'{importer}: cannot resolve "{spec}" (not in the import map)')
        path = os.path.normpath(imports[prefix] + spec[len(prefix):])
    path = path.replace(os.sep, '/')
    if not os.path.isfile(os.path.join(ROOT, path)):
        raise BuildError(f'{importer}: "{spec}" -> {path} does not exist')
    return path


# --- Turning one ES module into a function of the module table

# Statements are recognised at the start of a line, after ';' / '}' (minified files) or after a
# comment ('/** @type {…} */ export const …'), so the words
# `import` / `export` inside comments, strings or JSDoc (@import) are not taken for statements.
START = r'(?:(?<=^)|(?<=[;}\n])|(?<=\*/))[ \t]*'
STR = r'(?P<q>[\'"])(?P<spec>[^\'"]+)(?P=q)'
RE_IMPORT_NAMED = re.compile(START + r'import\s*\{(?P<names>[^}]*)\}\s*from\s*' + STR + r'[ \t]*;?', re.S)
RE_IMPORT_NS = re.compile(START + r'import\s*\*\s*as\s+(?P<ns>[\w$]+)\s*from\s*' + STR + r'[ \t]*;?')
RE_IMPORT_BARE = re.compile(START + r'import\s*' + STR + r'[ \t]*;?')
RE_EXPORT_STAR = re.compile(START + r'export\s*\*\s*from\s*' + STR + r'[ \t]*;?')
RE_EXPORT_FROM = re.compile(START + r'export\s*\{(?P<names>[^}]*)\}\s*from\s*' + STR + r'[ \t]*;?', re.S)
RE_EXPORT_LIST = re.compile(START + r'export\s*\{(?P<names>[^}]*)\}[ \t]*;?', re.S)
RE_EXPORT_DECL = re.compile(START + r'export\s+(?P<kw>(?:async\s+)?function\s*\*?|class|const|let|var)\s+(?P<name>[\w$]+)')
RE_LEFTOVER = re.compile(START + r'(?:import\s*[{*\'"(]|import\s+[\w$]+\s*(?:,|from\b)|export\b\s*[\w{*])')
RE_DYNAMIC_IMPORT = re.compile(r'(?<![\w$.@])import\s*\(')


def pairs(names):
    """'a as b, c' -> [('a', 'b'), ('c', 'c')]"""
    out = []
    for part in names.split(','):
        part = part.strip()
        if not part:
            continue
        bits = re.split(r'\s+as\s+', part)
        out.append((bits[0].strip(), bits[-1].strip()))
    return out


def transform(path, source, imports, deps):
    """Returns the module's body as a function of (__e exports, __r require)."""
    tail = []

    def req(spec):
        target = resolve(spec, path, imports)
        deps.append(target)
        return f'__r({json.dumps(target)})'

    def named_import(m):
        binds = ', '.join(f'{a}: {b}' if a != b else a for a, b in pairs(m['names']))
        return f'const {{ {binds} }} = {req(m["spec"])};'

    source = RE_IMPORT_NAMED.sub(named_import, source)
    source = RE_IMPORT_NS.sub(lambda m: f'const {m["ns"]} = {req(m["spec"])};', source)
    source = RE_EXPORT_STAR.sub(lambda m: f'__star(__e, {req(m["spec"])});', source)
    source = RE_EXPORT_FROM.sub(lambda m: ''.join(f'__e[{json.dumps(b)}] = {req(m["spec"])}[{json.dumps(a)}];' for a, b in pairs(m['names'])), source)
    source = RE_IMPORT_BARE.sub(lambda m: f'{req(m["spec"])};', source)
    source = RE_EXPORT_LIST.sub(lambda m: ''.join(f'__e[{json.dumps(b)}] = {a};' for a, b in pairs(m['names'])), source)

    def decl(m):
        tail.append(m['name'])
        return re.sub(r'export\s+', '', m.group(0), count=1)

    source = RE_EXPORT_DECL.sub(decl, source)
    leftover = RE_LEFTOVER.search(source)
    if leftover:
        line = source[:leftover.start()].count('\n') + 1
        raise BuildError(f'{path}:{line}: unsupported import/export form: {source[leftover.start():leftover.start() + 60]!r}')
    for pattern, what in ((RE_DYNAMIC_IMPORT, 'dynamic import()'), (re.compile(r'import\.meta'), 'import.meta')):
        for m in pattern.finditer(source):
            line_start = source.rfind('\n', 0, m.start()) + 1
            prefix = source[line_start:m.start()].lstrip()
            if prefix.startswith('*') or prefix.startswith('//') or '{' in prefix and '@' in prefix:
                continue  # JSDoc type such as {import('./x.js').T}, or a comment
            line = source[:m.start()].count('\n') + 1
            raise BuildError(f'{path}:{line}: {what} is not supported in the build')
    exports = ''.join(f'\n__e[{json.dumps(n)}] = {n};' for n in tail)
    return source + exports


def bundle(entry, imports, replacements=None):
    """Bundles the module graph from `entry` into one classic script (an IIFE)."""
    modules, order, visiting = {}, [], set()

    def visit(path, chain):
        if path in modules:
            return
        if path in visiting:
            raise BuildError('import cycle: ' + ' -> '.join(chain + [path]))
        visiting.add(path)
        source = read(path)
        for old, new in (replacements or {}).get(path, []):
            if source.count(old) != 1:
                raise BuildError(f'{path}: expected exactly one "{old}"')
            source = source.replace(old, new)
        deps = []
        modules[path] = transform(path, source, imports, deps)
        for dep in deps:
            visit(dep, chain + [path])
        visiting.discard(path)
        order.append(path)

    visit(entry, [])
    parts = ['(() => {\n"use strict";\nconst __defs = Object.create(null);\nconst __cache = Object.create(null);\n',
             'const __star = (target, source) => { for (const k of Object.keys(source)) if (k !== "default" && !(k in target)) target[k] = source[k]; };\n',
             'const __r = id => { if (id in __cache) return __cache[id]; const e = (__cache[id] = {}); __defs[id](e); return e; };\n']
    for path in order:
        parts.append(f'\n// ---- {path}\n__defs[{json.dumps(path)}] = (__e) => {{\n{modules[path]}\n}};\n')
    parts.append(f'\n__r({json.dumps(entry)});\n}})();\n')
    return ''.join(parts), order


# --- Stylesheets

def inline_css():
    css = []
    for rel in ('src/fonts.css', 'src/index.css'):
        text = read(rel)

        def data_url(m):
            target = os.path.normpath(os.path.join(os.path.dirname(rel), m.group(2)))
            ext = os.path.splitext(target)[1].lstrip('.')
            mime = {'woff2': 'font/woff2', 'woff': 'font/woff', 'png': 'image/png', 'svg': 'image/svg+xml'}.get(ext)
            if not mime:
                raise BuildError(f'{rel}: cannot inline {target}')
            data = base64.b64encode(open(os.path.join(ROOT, target), 'rb').read()).decode()
            return f'url(data:{mime};base64,{data})'

        css.append(re.sub(r"url\((['\"]?)(?!data:)([^'\")]+)\1\)", data_url, text))
    return '\n'.join(css)


def build(out):
    imports = import_map()
    worker_js, worker_modules = bundle(WORKER_ENTRY, imports)
    blob = f'new Worker(URL.createObjectURL(new Blob([__WORKER_SOURCE], {{ type: "text/javascript" }})))'
    app_js, app_modules = bundle(ENTRY, imports, {'src/engine/runOptimization.js': [(WORKER_EXPRESSION, blob)]})
    app_js = f'const __WORKER_SOURCE = {json.dumps(worker_js)};\n' + app_js
    app_js = app_js.replace('</script', '<\\/script')

    html = read('index.html')
    html = re.sub(r'\s*<link rel="stylesheet"[^>]*>', '', html)
    html = re.sub(r'\s*<script type="importmap">.*?</script>', '', html, flags=re.S)
    html = re.sub(r'\s*<script type="module" src="[^"]*"></script>', '', html)
    if '<script' in html or '<link rel="stylesheet"' in html:
        raise BuildError('index.html: unexpected script or stylesheet left')
    digest = base64.b64encode(hashlib.sha256(app_js.encode('utf-8')).digest()).decode()
    csp = CSP.format(hashes=f"'sha256-{digest}'")
    html = html.replace('<head>', f'<head>\n    <meta http-equiv="Content-Security-Policy" content="{csp}" />', 1)
    html = html.replace('</head>', f'<style>{inline_css()}</style>\n  </head>', 1)
    html = html.replace('</body>', f'<script type="module">{app_js}</script>\n  </body>', 1)

    path = os.path.join(ROOT, out)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(html)
    size = os.path.getsize(path)
    print(f'{out}: {size / 1024:.0f} kB ({len(app_modules)} modules, worker {len(worker_modules)} modules)')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', default='release/ING_Space_Optimizer.html')
    args = parser.parse_args()
    try:
        build(args.out)
    except BuildError as e:
        sys.exit(f'build failed: {e}')
