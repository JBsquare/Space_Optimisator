"""
Visual capture of every screen and state of the app (both themes), for regression checks.
Usage: python tests/visual_capture.py <single-file html> <output dir> [name filter]
Compare two captures with tests/visual_diff.py.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser import Browser, file_url, fresh_storage_script  # noqa: E402

html_file, out_dir = sys.argv[1], sys.argv[2]
only = sys.argv[3] if len(sys.argv) > 3 else None
os.makedirs(out_dir, exist_ok=True)
url = file_url(html_file)
errors = []


def open_page(theme, width=1600, height=1000):
    b = Browser(url, width, height, theme, init_script=fresh_storage_script(theme))
    b.no_animations()
    b.sleep(300)
    return b


def close(b):
    errors.extend(b.errors())
    b.close()


def settle(b):
    b.sleep(350)


def shot(b, name, css=None, full_page=False):
    if only and only not in name:
        return
    settle(b)
    b.screenshot(os.path.join(out_dir, name + '.png'), css=css, full_page=full_page)


def click(b, target):
    b.click(target)
    settle(b)


def by_role(b, role, name, within=None):
    b.role(role, name, within=within).click()
    settle(b)


def expand_cards(b):
    for _ in range(3):
        found = b.all('button[title="Expand"]')
        if not found:
            break
        found[0].click()
    settle(b)


def load_sample(b, which=re.compile('Valid Data')):
    by_role(b, 'button', which)
    b.sleep(1200)


def run(b):
    b.role('button', re.compile(r'Run \d+ scenarios')).click()
    b.wait_until(lambda: 'Optimization in progress' not in b.js('return document.body.innerText'), 60, 'the run')
    b.sleep(800)


def button_with_text(b, css, text):
    for el in b.all(css):
        if text in el.text:
            return el
    raise AssertionError(f'no {css} with text {text!r}')


for theme in ('light', 'dark'):
    T = theme[0]
    # --- Before any data
    b = open_page(theme)
    shot(b, f'{T}-01-empty')
    expand_cards(b)
    shot(b, f'{T}-02-empty-cards-open', '#sidebar')
    close(b)

    # --- Sample loaded, sidebar and dialogs
    b = open_page(theme, height=2600)
    load_sample(b)
    shot(b, f'{T}-03-sample-loaded')
    expand_cards(b)
    shot(b, f'{T}-04-sidebar-cards-open', '#sidebar')
    by_role(b, 'button', re.compile('Open table editor'))
    for i, tab in enumerate([re.compile('^Zones'), re.compile('^Departments &'), re.compile('^Presence'), re.compile('^Department rules')]):
        by_role(b, 'button', tab, within='#data-editor')
        shot(b, f'{T}-05-editor-{i}', '#data-editor')
    click(b, '#btn-raw-files')
    shot(b, f'{T}-06-raw-uwp')
    click(b, '[data-testid="raw-sheet-Capacity"]')
    shot(b, f'{T}-07-raw-capacity')
    click(b, '#raw-files-viewer button[aria-label=Close]')
    click(b, '#btn-review-import')
    shot(b, f'{T}-08-review-mapping')
    for i, tab in enumerate(['Files, sheets & columns', 'Perimeter & business families', re.compile('^Checks')]):
        by_role(b, 'button', tab, within='#import-review-dialog')
        shot(b, f'{T}-09-review-{i}')
    close(b)

    b = open_page(theme)
    click(b, '#btn-open-mapping-config')
    shot(b, f'{T}-10-mapping-config')
    close(b)

    # --- Errors sample
    b = open_page(theme, height=1800)
    load_sample(b, re.compile('Data with Errors'))
    shot(b, f'{T}-11-errors-sample')
    close(b)

    # --- Results
    b = open_page(theme, height=1400)
    load_sample(b)
    run(b)
    shot(b, f'{T}-12-results')
    button_with_text(b, '#heatmap-scenario-switch button', 'Scenario A').click()
    shot(b, f'{T}-13-heatmap-scenario-a')
    b.all('#heatmap-table td[data-heat-cell]')[6].click()
    shot(b, f'{T}-14-cell-card')
    b.press('escape')
    button_with_text(b, '#heatmap-scenario-switch button', 'Utopia').click()
    b.all('#heatmap-table td[data-heat-cell]')[8].click()
    shot(b, f'{T}-15-cell-card-utopia')
    b.press('escape')
    click(b, 'button[title="Collapse Sidebar"]')
    shot(b, f'{T}-16-sidebar-folded')
    click(b, 'button[title="Collapse Heatmap"]')
    shot(b, f'{T}-17-two-folded')
    for tab in ('Scenarios', 'Compare', 'Analysis', 'Concessions'):
        b.role('tab', tab).click()
        shot(b, f'{T}-18-tab-{tab.lower()}')
    click(b, 'button[title="Expand Sidebar"]')
    click(b, 'button[title="Expand Heatmap"]')
    shot(b, f'{T}-19-all-unfolded')
    close(b)

    # --- Analysis tab in full (tall viewport, side panels folded)
    b = open_page(theme, height=6000)
    load_sample(b)
    run(b)
    click(b, 'button[title="Collapse Sidebar"]')
    click(b, 'button[title="Collapse Heatmap"]')
    b.role('tab', 'Analysis').click()
    shot(b, f'{T}-20-analysis-full', '#scenario-analysis')
    b.role('tab', 'Compare').click()
    shot(b, f'{T}-21-compare-full', '#scenario-comparison')
    b.role('tab', 'Scenarios').click()
    shot(b, f'{T}-22-scenarios-full')
    close(b)

    # --- Narrow screen (stacked layout)
    b = open_page(theme, width=1100, height=1000)
    load_sample(b)
    run(b)
    shot(b, f'{T}-23-narrow', full_page=True)
    close(b)

print('errors:', errors)
sys.exit(1 if errors else 0)
