import unittest

from research_maintenance import prepare, candidate


class Maintenance(unittest.TestCase):
    def setUp(self):
        self.base = dict(code='1100', version='v4', approved=True, as_of='2026-10-30',
                         hypothesis='margin', checkpoint='cash', private_notes='不得出站')
        self.rows = [dict(id='e1', code='1100', source='mops', metric='margin', period='2026-Q3',
                          available_on='2026-11-16', old=21, new=25, unit='pct', raw='不得出站'),
                     dict(id='e2', code='1100', source='mops', metric='cash', period='2026-Q3',
                          available_on='2026-11-16', old=600, new=400, unit='TWD_thousand')]
        self.day = '2026-11-17'

    def test_only_reviewable_delta_and_no_repeat(self):
        job = prepare(self.base, self.rows, self.day)
        self.assertNotIn('不得出站', str(job))
        self.assertEqual(job, prepare(self.base, self.rows[::-1], self.day))
        self.assertIsNone(prepare(self.base, self.rows, self.day, seen={job['fingerprint']}))
        self.assertIsNone(prepare(None, self.rows, self.day))
        self.assertIsNone(prepare(self.base, [dict(r, new=r['old']) for r in self.rows], self.day))
        proposal = self.proposal(job)
        result = candidate(job, proposal, self.base)
        self.assertEqual(result['state'], 'review')
        self.assertEqual(self.base['version'], 'v4')
        self.assertIsNone(candidate(job, proposal, dict(self.base, version='v5')))
        for field, bad in [('code','2200'), ('cutoff','2026-11-18'), ('support',['e3']), ('counter',['e1']),
                           ('price',45), ('summary','立即買進'), ('summary','獲利成長八倍'), ('fingerprint','x')]:
            with self.subTest(field=field):
                self.assertIsNone(candidate(job, dict(proposal, **{field:bad}), self.base))

    def proposal(self, job):
        return dict(code='1100', version='v4', cutoff=self.day, fingerprint=job['fingerprint'],
                    status='更新', summary='毛利改善，但現金流轉弱', support=['e1'], counter=['e2'],
                    hypothesis='margin', checkpoint='cash')

    def test_foreign_future_and_ambiguous_inputs_fail_closed(self):
        for change in [dict(code='2200'),dict(available_on='2026-11-18'),dict(period='2026-Q4'),dict(unit='USD'),
                       dict(source='unknown'),dict(new=float('nan')),dict(id='e2')]:
            self.assertIsNone(prepare(self.base, [dict(self.rows[0],**change),self.rows[1]], self.day))
        self.assertIsNone(prepare(dict(self.base, approved=False), self.rows, self.day))
        self.assertIsNone(prepare(self.base, self.rows+[dict(self.rows[0],id='e3',new=30)], self.day))
