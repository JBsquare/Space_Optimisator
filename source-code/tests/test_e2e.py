"""
Functional end-to-end checks of the single-file build (Selenium WebDriver, Chrome).
Usage: python tests/test_e2e.py [path to single-file html]    (default: release/ING_Space_Optimizer.html)
Python standard library `unittest`; exits with 1 when a check fails.
"""
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from browser import Browser, file_url, fresh_storage_script  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.environ.get('APP_HTML') or os.path.join(ROOT, 'release', 'ING_Space_Optimizer.html')
RUN = re.compile(r'Run \d+ scenarios?')


class E2E(unittest.TestCase):
    def open(self, width=1600, height=1000):
        b = Browser(file_url(APP), width, height, init_script=fresh_storage_script())
        self.addCleanup(self._close, b)
        return b

    def _close(self, b):
        errors = b.errors()
        b.close()
        self.assertEqual(errors, [], 'page errors')

    def load_sample(self, b, which='Valid Data'):
        b.role('button', which).click()
        b.sleep(800)

    def run_scenarios(self, b):
        b.role('button', RUN).click()
        b.wait_for('#heatmap-table')
        b.wait_until(lambda: 'Optimization in progress' not in b.js('return document.body.innerText'), 60, 'the run')

    def test_01_empty_state(self):
        b = self.open()
        self.assertTrue(b.text_visible('Upload your working documents'), 'upload box missing')
        self.assertTrue(b.text_visible('Awaiting data initialization'), 'placeholder missing')
        self.assertEqual(len(b.all('#hotspots')), 0, 'hotspots panel shown without results')
        self.assertEqual(len(b.all('[role=separator]')), 0, 'separator shown without results')

    def test_02_valid_sample_stats_editor_export(self):
        b = self.open()
        self.load_sample(b)
        self.assertTrue(b.text_visible('Active Dataset'), 'no active dataset')
        self.assertTrue(b.text_exact_visible('Sub-departments'), 'stats tiles missing')
        b.role('button', 'Open table editor').click()
        self.assertTrue(b.visible('#data-editor'), 'editor not opened')
        for tab in b.all('#data-editor [role=tab], #data-editor nav button'):
            tab.click()
        saved = b.download(lambda: b.click('#btn-export-input'))
        self.assertRegex(os.path.basename(saved), r'^ING_input_data_.*\.xlsx$')
        self.assertGreater(os.path.getsize(saved), 1000, 'input export too small')
        b.role('button', 'View summary stats').click()
        self.assertTrue(b.text_exact_visible('Sub-departments'), 'stats not back')

    def test_03_errors_block_the_run(self):
        b = self.open()
        self.load_sample(b, 'Data with Errors')
        btn = b.role('button', re.compile(r'Resolve \d+ Error\(s\) to Run'))
        self.assertTrue(btn.is_displayed(), 'blocked run button missing')
        self.assertFalse(btn.is_enabled(), 'run button should be disabled')
        self.assertTrue(b.text_visible('Validation / Resolution Notice'), 'error notice missing')

    def test_04_raw_files_download_and_reupload(self):
        b = self.open()
        self.load_sample(b)
        b.role('button', 'Open table editor').click()
        b.click('#btn-raw-files')
        self.assertTrue(b.visible('#raw-files-viewer'), 'raw viewer not shown')
        buttons = b.all('#raw-files-viewer button[title="Download this sample file (.xlsx)"]')
        self.assertGreater(len(buttons), 0, 'no sample download buttons')
        files = [b.download(lambda btn=btn: btn.click()) for btn in buttons]
        second = self.open()
        second.upload('#file-upload', files)
        second.wait_for_text('Active Dataset', 20)
        self.assertTrue(second.role('button', RUN).is_enabled(), 'uploaded files do not give a runnable dataset')

    def test_05_run_panels_and_tabs(self):
        b = self.open()
        self.load_sample(b)
        self.run_scenarios(b)
        self.assertTrue(b.visible('#hotspots'), 'heatmap panel missing')
        self.assertEqual(len(b.all('[role=separator]')), 2, 'expected two separators')
        self.assertGreater(len(b.all('#heatmap-table td[data-heat-cell]')), 0, 'heatmap cells missing')
        for tab in ('Compare', 'Analysis', 'Concessions', 'Scenarios'):
            b.role('tab', tab).click()
            self.assertEqual(b.role('tab', tab).get_attribute('aria-selected'), 'true', f'{tab} not selected')
        b.role('tab', 'Compare').click()
        self.assertTrue(b.visible('#scenario-comparison'), 'comparison missing')
        b.role('tab', 'Analysis').click()
        self.assertTrue(b.visible('#scenario-analysis'), 'analysis missing')
        picker = b.one('select[aria-label="Scenario"]')
        options = [o.text for o in picker.find_elements('css selector', 'option')]
        self.assertTrue(any('— reference' in o for o in options), 'utopia reference missing from the picker')
        second = picker.find_elements('css selector', 'option')[1]
        second.click()
        b.sleep(200)
        self.assertEqual(b.one('select[aria-label="Scenario"]').get_attribute('value'), second.get_attribute('value'), 'picker did not change')

    def test_06_scenario_card_export_and_reupload(self):
        b = self.open()
        self.load_sample(b)
        self.run_scenarios(b)
        before = len(b.all('#scenarios h3'))
        b.role('button', 'Plan', exact=True).click()
        self.assertTrue(b.text_visible('Allocation overview'), 'plan table not shown')
        b.role('button', 'Heatmap', exact=True).click()
        self.assertTrue(b.by_role('button', 'On heatmap'), 'heatmap link state missing')
        saved = b.download(lambda: b.role('button', 'Export', exact=True).click())
        self.assertRegex(os.path.basename(saved), r'^ING_allocation_.*\.xlsx$')
        b.upload('#scenarios [data-testid="allocation-file-input"]', [saved])
        b.sleep(800)
        self.assertEqual(b.role('tab', 'Compare').get_attribute('aria-selected'), 'true', 'compare tab not opened after upload')
        b.role('tab', 'Scenarios').click()
        self.assertEqual(len(b.all('#scenarios h3')), before + 1, 'uploaded allocation not added')
        b.role('button', 'Remove', exact=True).click()
        self.assertEqual(len(b.all('#scenarios h3')), before, 'uploaded allocation not removed')

    def test_07_panels_fold_unfold_drag(self):
        b = self.open()
        self.load_sample(b)
        self.run_scenarios(b)
        b.click('button[title="Collapse Sidebar"]')
        self.assertAlmostEqual(b.width('#sidebar'), 60, delta=1.5, msg='sidebar not folded to 60px')
        b.click('button[title="Collapse Heatmap"]')
        self.assertFalse(b.one('button[title="At least one panel stays open"]').is_enabled(), 'last open panel can be folded')
        b.click('button[title="Expand Sidebar"]')
        b.click('button[title="Expand Heatmap"]')
        self.assertGreater(b.width('#sidebar'), 300, 'sidebar not unfolded')
        r = b.rect(b.one('[role=separator]'))
        cx, cy = r['x'] + r['width'] / 2, r['y'] + r['height'] / 2
        b.drag(cx, cy, r['x'] + 120, cy)
        self.assertGreater(b.width('#sidebar'), 520, 'drag did not widen the sidebar')
        r = b.rect(b.one('[role=separator]'))
        cx = r['x'] + r['width'] / 2
        b.drag(cx, cy, r['x'] - 600, cy, steps=8)
        self.assertAlmostEqual(b.width('#sidebar'), 60, delta=1.5, msg='dragging below the minimum does not fold')
        self.assertTrue(b.visible('button[title="Expand Sidebar"]'), 'fold state not synced after drag')

    def test_08_stale_results_banner(self):
        b = self.open()
        self.load_sample(b)
        self.run_scenarios(b)
        self.assertFalse(b.text_visible('changed since this run'), 'banner shown too early')
        b.click('#btn-open-weights-menu')
        b.js("""const el = document.querySelector('ing-optimization-weights-menu input[type=range]');
          el.value = String(Number(el.value) === Number(el.max) ? Number(el.min) : Number(el.max));
          el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));""")
        b.sleep(300)
        self.assertTrue(b.text_visible('changed since this run'), 'stale banner missing')

    def test_09_theme_toggle_remembered(self):
        b = Browser(file_url(APP), 1600, 1000)  # storage kept across the reload
        self.addCleanup(self._close, b)
        b.js('localStorage.clear()')
        b.driver.refresh()
        b.wait_for('header')
        before = b.js('return document.documentElement.dataset.theme')
        b.click('#theme-toggle-btn')
        after = b.js('return document.documentElement.dataset.theme')
        self.assertNotEqual(before, after, 'theme did not change')
        b.driver.refresh()
        b.wait_for('header')
        self.assertEqual(b.js('return document.documentElement.dataset.theme'), after, 'theme not remembered')

    def test_10_mapping_config_modal(self):
        b = self.open()
        b.click('#btn-open-mapping-config')
        b.sleep(200)
        self.assertTrue(b.visible('#mapping-config-modal-container'), 'mapping modal not shown')
        b.click('#btn-close-mapping-config')
        b.sleep(200)
        self.assertEqual(len(b.all('#mapping-config-modal-container')), 0, 'mapping modal not closed')

    def test_11_narrow_screen(self):
        b = self.open(width=1000, height=900)
        self.load_sample(b)
        self.run_scenarios(b)
        self.assertEqual(len(b.all('[role=separator]')), 0, 'separators on a narrow screen')
        self.assertEqual(len(b.all('[data-group]')), 0, 'panel group on a narrow screen')
        self.assertTrue(b.visible('#heatmap-table'), 'heatmap missing on a narrow screen')


if __name__ == '__main__':
    if len(sys.argv) > 1 and not sys.argv[1].startswith('-'):
        APP = os.path.abspath(sys.argv.pop(1))
    unittest.main(verbosity=2)
