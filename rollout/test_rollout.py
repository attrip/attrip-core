import fcntl
import json
from pathlib import Path
import subprocess
import sys
import tempfile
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


if __name__ == '__main__':
    unittest.main()
