import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent


class ChipsWorkflowTest(unittest.TestCase):
    def test_thin_job_has_automatic_retry_and_no_market_republish_side_effects(self):
        source = (ROOT / '.github/workflows/chips-update.yml').read_text(encoding='utf-8')
        workflow = yaml.load(source, Loader=yaml.BaseLoader)
        events = workflow['on']
        self.assertIn('workflow_dispatch', events)
        # 盤後每十分鐘由 Worker 觸發；GitHub 只排每小時備援及晨間補抓。
        self.assertCountEqual(events['schedule'], [
            {'cron': '25 7-13 * * 1-5'},
            {'cron': '50 22 * * 0-5'},
        ])
        self.assertEqual(workflow['permissions'], {'contents': 'read'})
        self.assertEqual(workflow['concurrency'], {'group': 'chips-state-write', 'cancel-in-progress': 'false'})
        self.assertEqual(events['workflow_dispatch']['inputs']['dry_run']['default'], 'true')
        steps = workflow['jobs']['update']['steps']
        run = '\n'.join(step.get('run', '') for step in steps)
        self.assertIn('chips_update.py', run)
        self.assertIn('--dry-run', run)
        self.assertIn('"$DAY_INPUT"', run)
        for forbidden in ['daily_update.py', 'state_sync.py upload', 'wrangler', 'agy', 'd1_import', '--republish']:
            self.assertNotIn(forbidden, run)
        self.assertTrue(any(step.get('if') == 'always()' and step.get('uses', '').startswith('actions/upload-artifact@') for step in steps))

    def test_holdings_share_existing_schedule_without_manual_chip_writes(self):
        path = ROOT / '.github/workflows/chips-update.yml'
        workflow = yaml.load(path.read_text(encoding='utf8'), Loader=yaml.BaseLoader)
        self.assertEqual(workflow['on']['workflow_dispatch']['inputs']['positions_only']['default'], 'false')
        steps = workflow['jobs']['update']['steps']
        chips = next(s for s in steps if 'chips_update.py' in s.get('run',''))
        self.assertIn('inputs.positions_only != true',chips['if'])
        positions = next(s for s in steps if 'research_positions.py' in s.get('run',''))
        for expected in ['refs/heads/main',"github.event_name == 'schedule'",'inputs.positions_only == true',"vars.MARKET_ANA_RESEARCH_HOLDINGS == 'on'"]:
            self.assertIn(expected,positions['if'])
        self.assertIn('"$DRY_RUN" = "false"',positions['run'])
        self.assertIn('--publish',positions['run'])

    def test_new_public_regressions_are_registered_in_cloud_ci(self):
        modules = {line.strip() for line in (ROOT / '.github/ci/python-tests.txt').read_text(encoding='utf-8').splitlines() if line.strip() and not line.startswith('#')}
        self.assertIn('test_chips_update', modules)
        self.assertIn('test_chips_workflow', modules)


if __name__ == '__main__':
    unittest.main()
