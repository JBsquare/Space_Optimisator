"""
Browser session for the tests: Chrome driven by Selenium WebDriver, with the page set up through
the Chrome DevTools Protocol (exact viewport, colour scheme, reduced motion, downloads, a script
run before the page). Only the Python standard library and the `selenium` package are used.

Environment variables (all optional):
  CHROME_BINARY     path of the Chrome executable (the tests drive Chrome only)
  CHROMEDRIVER      path of the matching driver (otherwise Selenium Manager finds one)
  HEADED=1          show the browser window
"""
import json
import os
import re
import tempfile
import time
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.common.action_chains import ActionChains
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys

NO_ANIM = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}'

# Accessible-name lookup, close to what assistive technologies (and Playwright's getByRole) use:
# aria-label, then the visible text, then the title.
_FIND_BY_ROLE = r"""
const [role, pattern, flags, exact, rootSel] = arguments;
const root = rootSel ? document.querySelector(rootSel) : document;
if (!root) return [];
const selectors = { button: 'button,[role=button],input[type=button],input[type=submit]', tab: '[role=tab]', link: 'a[href],[role=link]' };
const norm = s => (s || '').replace(/\s+/g, ' ').trim();
const nameOf = el => norm(el.getAttribute('aria-label')) || norm(el.textContent) || norm(el.getAttribute('title'));
const re = pattern === null ? null : new RegExp(pattern, flags);
return [...root.querySelectorAll(selectors[role] || `[role=${role}]`)].filter(el => {
  const name = nameOf(el);
  if (re) return re.test(name);
  return exact ? name === exact : true;
});
"""


def _chrome_options(headed=False):
    opts = webdriver.ChromeOptions()
    if not headed:
        opts.add_argument('--headless=new')
    opts.add_argument('--window-size=1600,1000')
    opts.add_argument('--hide-scrollbars')
    opts.add_argument('--force-color-profile=srgb')
    opts.add_argument('--font-render-hinting=none')
    opts.add_argument('--no-sandbox')
    opts.add_argument('--disable-dev-shm-usage')
    opts.set_capability('goog:loggingPrefs', {'browser': 'ALL'})
    if os.environ.get('CHROME_BINARY'):
        opts.binary_location = os.environ['CHROME_BINARY']
    return opts


class Browser:
    """One fresh browser profile per instance (like a new private window)."""

    def __init__(self, url, width=1600, height=1000, theme='light', init_script='', download_dir=None, ready='header'):
        service = webdriver.ChromeService(executable_path=os.environ['CHROMEDRIVER']) if os.environ.get('CHROMEDRIVER') else None
        self.driver = webdriver.Chrome(options=_chrome_options(os.environ.get('HEADED') == '1'), service=service)
        self.download_dir = download_dir or tempfile.mkdtemp(prefix='ing-downloads-')
        self.view_width, self.view_height = width, height
        self.cdp('Emulation.setDeviceMetricsOverride', {'width': width, 'height': height, 'deviceScaleFactor': 1, 'mobile': False})
        self.cdp('Emulation.setEmulatedMedia', {'features': [
            {'name': 'prefers-color-scheme', 'value': theme},
            {'name': 'prefers-reduced-motion', 'value': 'reduce'},
        ]})
        self.cdp('Browser.setDownloadBehavior', {'behavior': 'allow', 'downloadPath': self.download_dir})
        # Confirmation dialogs are accepted, like a user clicking OK.
        script = 'window.confirm = () => true; window.alert = () => {};' + init_script
        self.cdp('Page.addScriptToEvaluateOnNewDocument', {'source': script})
        self.driver.get(url)
        if ready:
            self.wait_for(ready)

    # --- plumbing
    def cdp(self, cmd, args=None):
        return self.driver.execute_cdp_cmd(cmd, args or {})

    def js(self, script, *args):
        return self.driver.execute_script(script, *args)

    def close(self):
        self.driver.quit()

    def errors(self):
        """Errors logged by the page (uncaught exceptions and console.error)."""
        return [e['message'] for e in self.driver.get_log('browser') if e['level'] == 'SEVERE']

    def no_animations(self):
        self.js('const s = document.createElement("style"); s.textContent = arguments[0]; document.head.append(s);', NO_ANIM)

    def sleep(self, ms):
        time.sleep(ms / 1000)

    def wait_until(self, fn, timeout=60, what='condition'):
        end = time.time() + timeout
        while time.time() < end:
            if fn():
                return
            time.sleep(0.1)
        raise TimeoutError(f'timed out waiting for {what}')

    def wait_for(self, css, timeout=60):
        self.wait_until(lambda: self.driver.find_elements(By.CSS_SELECTOR, css), timeout, css)

    def wait_for_text(self, text, timeout=60):
        self.wait_until(lambda: text in self.js('return document.body.innerText'), timeout, repr(text))

    # --- finding
    def all(self, css):
        return self.driver.find_elements(By.CSS_SELECTOR, css)

    def one(self, css):
        found = self.all(css)
        if not found:
            raise AssertionError(f'not found: {css}')
        return found[0]

    def by_role(self, role, name=None, exact=False, within=None):
        """Elements with this role whose accessible name matches `name`: a regex (re.Pattern),
        an exact string (exact=True) or a case-insensitive substring."""
        if isinstance(name, re.Pattern):
            pattern, flags, exact_name = name.pattern, 'i' if name.flags & re.I else '', None
        elif name is None:
            pattern, flags, exact_name = None, '', None
        elif exact:
            pattern, flags, exact_name = None, '', name
        else:
            pattern, flags, exact_name = re.escape(name), 'i', None
        return self.js(_FIND_BY_ROLE, role, pattern, flags, exact_name, within)

    def role(self, role, name=None, exact=False, within=None):
        found = self.by_role(role, name, exact, within)
        if not found:
            raise AssertionError(f'no {role} named {name!r}')
        return found[0]

    def text_visible(self, text):
        return bool(self.js(
            """const t = arguments[0]; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            while (w.nextNode()) { const n = w.currentNode; if (n.textContent.includes(t)) { const el = n.parentElement;
              const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden') return true; } }
            return false;""", text))

    def text_exact_visible(self, text):
        return bool(self.js(
            """const t = arguments[0]; return [...document.querySelectorAll('body *')].some(el =>
              el.children.length === 0 && el.textContent.trim() === t && el.getBoundingClientRect().width > 0);""", text))

    def visible(self, css):
        return any(e.is_displayed() for e in self.all(css))

    def width(self, css):
        return self.js('const e = document.querySelector(arguments[0]); return e ? e.getBoundingClientRect().width : 0;', css)

    # --- acting
    def click(self, target):
        el = self.one(target) if isinstance(target, str) else target
        el.click()

    def press(self, key):
        ActionChains(self.driver).send_keys(getattr(Keys, key.upper())).perform()

    def click_at(self, x, y):
        self.cdp('Input.dispatchMouseEvent', {'type': 'mousePressed', 'x': x, 'y': y, 'button': 'left', 'clickCount': 1})
        self.cdp('Input.dispatchMouseEvent', {'type': 'mouseReleased', 'x': x, 'y': y, 'button': 'left', 'clickCount': 1})

    def drag(self, x0, y0, x1, y1, steps=5):
        mouse = lambda t, x, y: self.cdp('Input.dispatchMouseEvent', {'type': t, 'x': x, 'y': y, 'button': 'left', 'buttons': 1, 'clickCount': 1})
        mouse('mouseMoved', x0, y0)
        mouse('mousePressed', x0, y0)
        for i in range(1, steps + 1):
            mouse('mouseMoved', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
        mouse('mouseReleased', x1, y1)

    def rect(self, el):
        return self.js('const r = arguments[0].getBoundingClientRect(); return {x: r.x, y: r.y, width: r.width, height: r.height};', el)

    def upload(self, css, files):
        self.one(css).send_keys('\n'.join(str(Path(f).resolve()) for f in files))

    def download(self, action, timeout=30):
        """Runs `action` and returns the path of the file it downloaded."""
        before = set(os.listdir(self.download_dir))
        action()
        end = time.time() + timeout
        while time.time() < end:
            new = [f for f in set(os.listdir(self.download_dir)) - before if not f.endswith('.crdownload')]
            if new:
                path = os.path.join(self.download_dir, new[0])
                time.sleep(0.2)
                return path
            time.sleep(0.1)
        raise TimeoutError('no download')

    # --- screenshots
    def screenshot(self, path, css=None, full_page=False):
        """Viewport, one element (`css`, captured even beyond the viewport) or the whole page."""
        import base64
        params = {'format': 'png', 'fromSurface': True}
        if css:
            el = self.one(css)
            self.js('arguments[0].scrollIntoView({block: "nearest", inline: "nearest"})', el)
            r = self.js('const r = arguments[0].getBoundingClientRect(); return {x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height, top: r.y, bottom: r.bottom};', el)
            # Beyond the viewport only when needed: that mode re-lays out the page while capturing.
            beyond = r.pop('top') < 0 or r.pop('bottom') > self.view_height
            params.update(captureBeyondViewport=beyond, clip={**r, 'scale': 1})
        elif full_page:
            size = self.js('return {w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight}')
            self.cdp('Emulation.setDeviceMetricsOverride', {'width': self.view_width, 'height': size['h'], 'deviceScaleFactor': 1, 'mobile': False})
            time.sleep(0.3)
        data = self.cdp('Page.captureScreenshot', params)['data']
        if full_page:
            self.cdp('Emulation.setDeviceMetricsOverride', {'width': self.view_width, 'height': self.view_height, 'deviceScaleFactor': 1, 'mobile': False})
        Path(path).write_bytes(base64.b64decode(data))


def file_url(path):
    return Path(path).resolve().as_uri()


def fresh_storage_script(theme=None):
    """Script run before the page: empty local storage (and the given theme saved)."""
    return 'try { localStorage.clear();' + (f' localStorage.setItem("ing_theme", {json.dumps(theme)});' if theme else '') + ' } catch (e) {}'
