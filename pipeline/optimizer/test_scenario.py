"""In-memory scenarios and incremental upgrade tests. Run python -m unittest optimizer.test_scenario."""
import json
import unittest
from optimizer import optimize as o, scenario

STAR = dict(type='Star', tier='Supreme', stats=dict(criticalPower=60, redPollen=70),
            passives=['Scorching Star', 'Star Saw'])


class ScenarioTests(unittest.TestCase):
    def build(self, **kw):
        r = o.optimize(slots=13, budget=1000, seed=42, **kw)
        o.validate(r)
        return r

    def test_policy(self):
        for policy in ['require', 'exclude', 'auto']:
            r = self.build(blooms=dict(policy=policy, perMinute=60, burst=5))
            self.assertEqual('HC356' in o.match(r['layout'], True), policy != 'exclude')
        self.build(blooms=dict(policy='require'))
        self.build(blooms=dict(policy='require'), combo_weight=0)
        self.build(profile='early')
        with self.assertRaisesRegex(ValueError, 'gifted'):
            self.build(profile='early', blooms=dict(policy='require'))

    def test_account(self):
        r = self.build()
        self.assertEqual(r, self.build(amulets=[], alts={}, blooms=scenario.DEFAULTS))
        self.assertNotEqual(r['counts'], self.build(amulets=[STAR])['counts'])
        self.assertNotEqual(r['counts'], self.build(alts=dict(fuzzy=2, tadpole=2, gumdrop=1))['counts'])

    def test_blue_tad_sync_and_guide_amulets(self):
        solo = self.build(profile='blue', mode='macro')
        synced = self.build(
            profile='blue', mode='macro',
            alts=dict(tadpole=2, guiding=1, aura=1),
            amulets=[
                dict(type='Star', tier='Supreme',
                     stats=dict(bluePollen=70, convertRateMult=25, beeAbilityRate=7, pollen=20, criticalChance=7),
                     passives=['Pop Star', 'Star Shower']),
                dict(type='Cog', tier='Supreme',
                     stats=dict(bluePollen=30, bubblePollen=30, abilityLifespan=10, instantBlueConversion=5),
                     passives=[]),
            ],
        )
        self.assertGreater(synced['counts'].get('Diamond', 0), solo['counts'].get('Diamond', 0))
        self.assertLessEqual(synced['counts'].get('Tadpole', 0), solo['counts'].get('Tadpole', 0))
        self.assertNotIn('Pink Shades', [g['item'] for g in synced['gear']])

    def test_incremental_current_hive_upgrade(self):
        hf = o.optimize(profile='white', mode='boost', slots=13, budget=1000)
        budget = dict(max_slot_changes=6, max_new_gifted_mythics=2, max_moved_events=0, max_new_mutations=2)
        up = o.optimize(profile='red', mode='boost', slots=13, budget=1000, current_hive=hf, upgrade=budget)
        o.validate(up)
        self.assertIn('upgrade_plan', up)
        used = up['upgrade_plan']['used']
        self.assertLessEqual(used['slot_changes'], 6)
        self.assertLessEqual(used['new_gifted_mythics'], 2)
        self.assertEqual(used['moved_events'], 0)
        self.assertLessEqual(used['new_mutations'], 2)

    def test_burst(self):
        def estimate(rate, burst, collection=1):
            return scenario.inspire(dict(perMinute=rate, burst=burst, collection=collection),
                                    dict(pollen=1), 1)
        self.assertEqual(estimate(1200, 100)['meanPollenMultiplier'], 51)
        self.assertEqual(estimate(50, 50, 0)['points'], 0)
        self.assertLess(estimate(60, 60)['points'], estimate(60, 5)['points'])
        self.assertEqual(estimate(60, 5, .8)['meanPollenMultiplier'], 5)

