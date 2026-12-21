import fcntl
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

from rollout import Rollout, atomic_json


def python(code):
    return [sys.executable, '-c', code]


class ReleaseTests(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(['git', '-C', self.repo, *args]).decode().strip()

    def commit(self, text, name='app.js'):
        (self.repo / name).write_text(text)
        self.git('add', name)
        self.git('commit', '-qm', 'fixture')
        return self.git('rev-parse', 'HEAD')

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = Path(tmp.name) / 'source'
        self.repo.mkdir()
        self.git('init', '-q')
        self.git('symbolic-ref', 'HEAD', 'refs/heads/main')
        self.git('config', 'user.name', 'Example')
        self.git('config', 'user.email', 'demo@example.org')
        self.git('config', 'commit.gpgsign', 'false')
        self.first = self.commit('v1')
        self.state = Path(tmp.name) / 'state'
        self.config = {
            'repository': str(self.repo),
            'files': ['app.js'],
            'targets': ['a', 'b'],
            'test': python("import sys; sys.exit(0 if open('app.js').read().startswith('v') else 1)"),
            'verify': python("""import json, os
print(json.dumps(dict(revision=os.environ['SB_REVISION'],
 checks=[{'id': key, 'pass': True} for key in json.loads(os.environ['SB_TARGETS'])])))"""),
            'health': python("import os; assert os.path.samefile(os.environ['SB_CURRENT'], '.')")
        }
        self.job = Rollout(self.config, self.state)

    def test_upgrade_and_skip_docs(self):
        self.assertEqual(self.job.run()['checked'], 2)
        self.commit('notes', 'README.md')
        self.assertEqual(self.job.run()['status'], 'unchanged')
        second = self.commit('v2')
        result = self.job.run()
        self.assertEqual(result['revision'], second)
        self.assertEqual((self.state / result['previous'] / 'app.js').read_text(), 'v1')
        self.assertEqual((self.job.current / 'app.js').read_text(), 'v2')

    def test_bad_health_rolls_back_even_on_first_install(self):
        health = self.config['health']
        self.config['health'] = python('raise SystemExit(1)')
        with self.assertRaises(RuntimeError):
            self.job.run()
        self.assertIsNone(self.job.active())
        self.config['health'] = health
        old = self.job.run()['active']
        self.commit('v2')
        self.config['health'] = python('raise SystemExit(2)')
        with self.assertRaises(RuntimeError):
            self.job.run()
        self.assertEqual(self.job.active(), old)
        self.assertFalse(self.job.pending.exists())

    def test_incomplete_duplicate_stale_or_unknown_results_never_activate(self):
        old = self.job.run()['active']
        sha = self.commit('v2')
        for revision, checks in [(sha, [('a', True)]), (sha, [('a', True), ('a', True)]),
                                 (sha, [('a', True), ('b', None)]), (sha, [('a', True), ('b', False)]),
                                 (self.first, [('a', True), ('b', True)])]:
            report = dict(revision=revision, checks=[{'id': k, 'pass': v} for k,v in checks])
            self.config['verify'] = python('print(' + repr(json.dumps(report)) + ')')
            with self.assertRaises(ValueError):
                self.job.run()
            self.assertEqual(self.job.active(), old)

    def test_bad_tests_changed_head_and_rewrite(self):
        old = self.job.run()['active']
        self.commit('broken')
        with self.assertRaises(RuntimeError):
            self.job.run()
        second = self.commit('v2')
        with patch.object(self.job, 'head', side_effect=[second, 'f' * 40]):
            with self.assertRaisesRegex(ValueError, 'Revision changed'):
                self.job.run()
        self.assertEqual(self.job.active(), old)
        self.job.run()
        self.git('reset', '--hard', self.first)
        with self.assertRaises(RuntimeError):
            self.job.run()
        self.assertEqual((self.job.current / 'app.js').read_text(), 'v2')

    def test_inventory_changes_and_recheck(self):
        self.job.run()
        opts = dict(self.config, targets=['a', 'b', 'c'])
        job = Rollout(opts, self.state)
        self.assertEqual(job.run()['checked'], 3)
        self.assertEqual(job.run()['status'], 'unchanged')
        self.assertEqual(job.run(force=True)['checked'], 3)

    def test_recovery_and_lock(self):
        old = self.job.run()['active']
        self.commit('v2')
        new = self.job.run()['active']
        atomic_json(self.job.pending, {'new': new, 'old': old})
        self.job.recover()
        self.assertEqual(self.job.active(), old)
        with (self.state / 'lock').open('a') as f:
            fcntl.flock(f, fcntl.LOCK_EX)
            with self.assertRaises(BlockingIOError):
                self.job.run()

    def test_only_regular_files_and_no_changes_by_hooks(self):
        for path in ['../a', '/tmp/demo', '.git/config', 'x//y']:
            with self.assertRaises(ValueError):
                Rollout(dict(self.config, files=[path]), self.state)
        self.config['test'] = python("open('app.js','w').write('changed')")
        with self.assertRaisesRegex(ValueError, 'changed during'):
            self.job.run()
        (self.repo / 'app.js').unlink()
        (self.repo / 'app.js').symlink_to('elsewhere')
        self.git('add', 'app.js')
        self.git('commit', '-qm', 'link')
        with self.assertRaisesRegex(ValueError, 'unsafe file'):
            self.job.run()

    def test_retry_only_missing_after_two_incomplete_attempts(self):
        ids = [str(i) for i in range(119)]
        self.config.update(targets=ids, retryDelays=[5, 15, 30, 60])
        self.config['verify'] = python("""import os, json
from pathlib import Path
log = Path(os.environ['SB_CURRENT']).parent / 'calls'
ids = json.loads(os.environ['SB_TARGETS'])
assert len(json.loads(os.environ['SB_ALL_TARGETS'])) == 119
attempt = len(log.read_text().splitlines()) if log.exists() else 0
with log.open('a') as f: print(json.dumps(ids), file=f)
checked = ids[:108] if attempt == 0 else [] if attempt == 1 else ids
print(json.dumps(dict(revision=os.environ['SB_REVISION'],
 checks=[{'id': i, 'pass': True} for i in checked])))""")
        # Keep subprocess polling sleeps out of the retry schedule.
        with patch('rollout.time', wraps=time) as clock:
            sleep = clock.sleep
            sleep.return_value = None
            result = Rollout(self.config, self.state).run()
        self.assertEqual(result['checked'], 119)
        self.assertEqual([c.args[0] for c in sleep.call_args_list], [5, 15])
        calls = (self.state / 'calls').read_text().splitlines()
        self.assertEqual(list(map(json.loads, calls)), [ids, ids[108:], ids[108:]])

    def test_retries_cannot_overwrite_a_result_or_mask_failure(self):
        self.config['retryDelays'] = [0, 0]
        job = Rollout(self.config, self.state)
        old = job.run()['active']
        revision = self.commit('v2')
        for key, passed, sha, count in [('a', False, revision, 1), ('a', None, revision, 1),
                                        ('foreign', True, revision, 1), ('a', True, self.first, 1),
                                        ('a', True, revision, 2), (None, None, revision, 3)]:
            checks = [] if key is None else [dict(id=key, **{'pass': passed})]
            self.config['verify'] = python('print(' + repr(json.dumps(
                dict(revision=sha, checks=checks))) + ')')
            with patch.object(job, 'hook', wraps=job.hook) as hook:
                with self.assertRaises(ValueError):
                    job.run()
                self.assertEqual(sum(c.args[0] == 'verify' for c in hook.call_args_list), count)
            self.assertEqual(job.active(), old)

    def test_outbox_survives_restarts_and_delivers_recovery_after_rollback(self):
        self.config['notify'] = python("""import os, json, sys
from pathlib import Path
event = json.loads(os.environ['SB_EVENT'])
event['live'] = Path('current/app.js').read_text()
with open('events','a') as f: print(json.dumps(event), file=f)
sys.exit(int(Path('offline').exists()))""")
        def poll():
            return Rollout(self.config, self.state).run()
        poll()
        events = self.state / 'events'
        self.assertFalse(events.exists())
        bad = self.commit('v2')
        health = self.config['health']
        self.config['health'] = python('raise SystemExit(1)')
        offline = self.state / 'offline'
        offline.touch()
        with patch('sys.stderr'), self.assertRaises(RuntimeError):
            poll()
        offline.unlink()
        for _ in range(2):
            with self.assertRaises(RuntimeError):
                poll()
        self.config['health'] = health
        offline.touch()
        with self.assertRaises(RuntimeError):
            poll()
        offline.unlink()
        self.assertEqual(poll()['status'], 'unchanged')
        poll()
        rows = list(map(json.loads, events.read_text().splitlines()))
        self.assertEqual([r['event'] for r in rows], ['failure']*2 + ['recovery']*2)
        self.assertEqual([r['live'] for r in rows], ['v1', 'v1', 'v2', 'v2'])
        self.assertEqual(rows[0], rows[1])
        self.assertEqual(rows[2], rows[3])
        self.assertNotEqual(rows[0]['id'], rows[2]['id'])
        self.assertEqual(rows[2]['previous'], dict(phase='health', revision=bad))
        self.assertEqual(json.loads((self.state/'notifications.json').read_text())['queue'], [])

    def test_failed_recheck_cannot_recover_by_skipping(self):
        self.config['notify'] = python("pass")
        self.config['verify'] = python("""import json, os
from pathlib import Path
ok = not (Path(os.environ['SB_CURRENT']).parent / 'broken').exists()
print(json.dumps(dict(revision=os.environ['SB_REVISION'],
 checks=[{'id': key, 'pass': ok} for key in json.loads(os.environ['SB_TARGETS'])])))""")
        job = Rollout(self.config, self.state)
        job.run()
        marker = self.state / 'broken'
        marker.touch()
        for force in (True, False):
            with self.assertRaises(ValueError):
                job.run(force)
        marker.unlink()
        self.assertEqual(job.run()['status'], 'activated')

    def test_mail_preview(self):
        hook = Path(__file__).with_name('notify-mail.py')
        for event, subject in [('failure', 'failed'), ('recovery', 'recovered')]:
            payload = dict(event=event, id='test-id', phase='verify' if event=='failure' else None,
                           revision=None, previous=dict(phase='verify'))
            email = subprocess.check_output(
                [sys.executable, hook, '--preview', 'ops@example.org'],
                env={'SB_EVENT': json.dumps(payload)}, text=True)
            self.assertIn('Subject: [StillBroken] Rollout ' + subject, email)
            self.assertIn('Failed stage: verify', email)
            self.assertIn('X-StillBroken-Event: test-id', email)

    def test_bad_options(self):
        for changes in [dict(retryDelays=[True]), dict(retryDelays=[-1]),
                        dict(retryDelays='soon'), dict(notify='mail'), dict(notify=[])]:
            with self.assertRaises(ValueError):
                Rollout({**self.config, **changes}, self.state)


if __name__ == '__main__':
    unittest.main()
