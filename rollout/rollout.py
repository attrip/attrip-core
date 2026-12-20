"""One polling cycle for trusted, file-based releases. Python 3.9+, POSIX."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import uuid


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique_strings(items):
    return (isinstance(items, list) and bool(items)
            and all(isinstance(x, str) and x.strip() for x in items)
            and len(set(items)) == len(items))


def atomic_json(path, value):
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as f:
        json.dump(value, f, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)


def command(args, cwd, env, timeout):
    with subprocess.Popen(args, cwd=cwd, env=env, stdout=subprocess.PIPE,
                          start_new_session=True) as proc:
        try:
            output = proc.communicate(timeout=timeout)[0]
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
        if proc.returncode:
            raise RuntimeError(f'{args[0]} exited with status {proc.returncode}')
        return output


class Rollout:
    def __init__(self, config, state):
        self.config = config
        self.root = Path(state).resolve()
        self.current = self.root / 'current'
        self.pending = self.root / 'pending.json'
        self.remote = config['repository']
        require(re.fullmatch(r'https://github[.]com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', self.remote)
                or Path(self.remote).is_absolute(), 'Use a GitHub HTTPS URL or an absolute local repository')
        self.branch = 'refs/heads/' + config.get('branch', 'main')
        self.files = config['files']
        require(unique_strings(self.files), 'Expected a nonempty list of distinct files')
        for name in self.files:
            require(all(re.fullmatch(r'[a-zA-Z0-9_.-]+', p) and p not in ('.', '..', '.git')
                        for p in name.split('/')), 'Unsafe file name')
        self.ids = config['targets']
        require(unique_strings(self.ids), 'Expected distinct target IDs')
        self.delays = config.get('retryDelays', [])
        require(isinstance(self.delays, list) and len(self.delays) <= 10
                and all(type(d) is int and 0 <= d <= 3600 for d in self.delays),
                'Expected up to ten retry delays in seconds (0–3600)')
        hooks = ['test', 'verify', 'health']
        if 'notify' in config:
            hooks.append('notify')
        for key in hooks:
            args = config[key]
            require(isinstance(args, list) and args and all(isinstance(a, str) and a for a in args),
                    f'Expected an argument array for {key}')
        self.timeout = config.get('timeout', 300)
        require(type(self.timeout) is int and self.timeout > 0, 'Invalid timeout')
        self.policy = hashlib.sha256(json.dumps(config, sort_keys=True).encode()).hexdigest()
        self.phase = 'lock'
        self.sha = None

    def git(self, *args):
        return command(['git', '--git-dir=source.git', *args], self.root,
                       dict(os.environ, GIT_TERMINAL_PROMPT='0'), 90)

    def head(self):
        line = self.git('ls-remote', '--exit-code', '--refs', self.remote, self.branch)
        sha, ref = line.decode().split()
        require(ref == self.branch and re.fullmatch('[0-9a-f]{40}', sha), 'Unexpected remote head')
        return sha

    def active(self):
        if not self.current.is_symlink():
            require(not self.current.exists(), 'current must be a managed symlink')
            return None
        target = os.readlink(self.current)
        require(re.fullmatch('releases/[0-9a-f]{40}-[a-zA-Z0-9_-]+', target), 'Unmanaged link')
        return target

    def switch(self, target):
        if target is None:
            self.current.unlink(missing_ok=True)
            return
        require((self.root / target).is_dir(), 'Missing release')
        with tempfile.TemporaryDirectory(dir=self.root) as d:
            link = Path(d) / 'next'
            link.symlink_to(target)
            link.replace(self.current)

    def recover(self):
        if self.pending.exists():
            journal = json.loads(self.pending.read_text())
            active = self.active()
            require(active in (journal['new'], journal['old']), 'Unexpected active release')
            if active == journal['new']:
                self.switch(journal['old'])
            self.pending.unlink()

    def blobs(self, sha):
        result = {}
        for name in self.files:
            entry = self.git('ls-tree', sha, '--', name).decode().strip()
            require(entry.startswith(('100644 blob ', '100755 blob ')), f'Missing or unsafe file: {name}')
            result[name] = self.git('cat-file', 'blob', sha + ':' + name)
        return result

    @staticmethod
    def intact(path, blobs):
        files = set()
        for item in path.rglob('*'):
            if item.is_symlink():
                return False
            if not item.is_dir():
                files.add(item.relative_to(path).as_posix())
        return files == set(blobs) and all((path / key).read_bytes() == data for key, data in blobs.items())

    def hook(self, name, folder, targets=None):
        self.phase = name
        env = dict(os.environ, SB_REVISION=self.sha, SB_ALL_TARGETS=json.dumps(self.ids),
                   SB_TARGETS=json.dumps(self.ids if targets is None else targets),
                   SB_RELEASE=str(folder), SB_CURRENT=str(self.current))
        return command(self.config[name], folder, env, self.timeout)

    def validate(self, folder, blobs):
        self.hook('test', folder)
        remaining = self.ids.copy()
        for delay in [0, *self.delays]:
            if delay:
                time.sleep(delay)
            report = json.loads(self.hook('verify', folder, remaining))
            require(report['revision'] == self.sha, 'Stale verification')
            results = report['checks']
            require(isinstance(results, list), 'Invalid verification')
            pending = set(remaining)
            for row in results:
                require(isinstance(row, dict) and row.get('id') in pending,
                        'Duplicate or unexpected target')
                require(row.get('pass') is True, 'Target failed or unverified')
                pending.remove(row['id'])
            require(self.intact(folder, blobs), 'Release changed during verification')
            remaining = [key for key in remaining if key in pending]
            if not remaining:
                return
        raise ValueError(f'Incomplete verification: {len(remaining)} missing: {remaining[:10]}')

    def notify(self, failed):
        # Called under the rollout lock, after any rollback. Persist before
        # delivery and acknowledge each event separately, in incident order.
        path = self.root / 'notifications.json'
        state = json.loads(path.read_text()) if path.exists() else dict(incident=None, queue=[])
        incident = dict(revision=self.sha, phase=self.phase) if failed else None
        if incident != state['incident']:
            event = dict(id=uuid.uuid4().hex, event='failure' if failed else 'recovery',
                         revision=self.sha, phase=self.phase if failed else None,
                         previous=state['incident'], time=int(time.time()))
            state['incident'] = incident
            state['queue'].append(event)
            atomic_json(path, state)
        while state['queue']:
            event = state['queue'][0]
            env = dict(os.environ, SB_EVENT=json.dumps(event))
            command(self.config['notify'], self.root, env, self.timeout)
            state['queue'].pop(0)
            atomic_json(path, state)

    def run(self, force=False):
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (self.root / 'lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            self.sha = None
            try:
                result = self._run_locked(force)
            except Exception:
                if 'notify' in self.config:
                    try:
                        self.notify(True)
                    except Exception as error:
                        print(f'Failure notification pending: {error}', file=sys.stderr)
                raise
            if 'notify' in self.config:
                self.phase = 'notify'
                self.notify(False)
            return result

    def _run_locked(self, force):
        self.phase = 'recovery'
        self.recover()
        self.phase = 'fetch'
        if not (self.root / 'source.git').exists():
            self.git('init', '--bare', '--quiet')
        self.git('check-ref-format', self.branch)
        old = self.active()
        self.sha = self.head()
        self.git('fetch', '--quiet', '--no-tags', self.remote, self.branch)
        require(self.git('rev-parse', 'FETCH_HEAD').decode().strip() == self.sha, 'Branch moved')
        if old:
            self.git('merge-base', '--is-ancestor', old.split('/')[1][:40], self.sha)
        self.git('update-ref', 'refs/rollout/observed', self.sha)
        blobs = self.blobs(self.sha)
        receipt = self.root / 'verified.json'
        verified = json.loads(receipt.read_text()) if receipt.exists() else {}
        # A failed --recheck must pass again before reporting recovery.
        alerts = self.root / 'notifications.json'
        if 'notify' in self.config and alerts.exists():
            force = force or bool(json.loads(alerts.read_text())['incident'])
        if (old and not force and verified == {'active': old, 'policy': self.policy}
                and self.intact(self.current, blobs)):
            return {'status': 'unchanged', 'active': old, 'head': self.sha}
        releases = self.root / 'releases'
        releases.mkdir(exist_ok=True)
        folder = Path(tempfile.mkdtemp(prefix=self.sha + '-', dir=releases))
        new = folder.relative_to(self.root).as_posix()
        try:
            for name, data in blobs.items():
                dest = folder / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
            self.validate(folder, blobs)
            self.phase = 'lease'
            require(self.head() == self.sha and self.active() == old, 'Revision changed during verification')
            self.phase = 'activation'
            atomic_json(self.pending, {'old': old, 'new': new})
            self.switch(new)
            self.hook('health', self.current)
            require(self.active() == new and self.intact(folder, blobs), 'Active release changed')
            atomic_json(receipt, {'active': new, 'policy': self.policy})
            self.pending.unlink()
        except BaseException:
            self.recover()
            if self.active() != new:
                shutil.rmtree(folder)
            raise
        return {'status': 'activated', 'active': new, 'previous': old,
                'revision': self.sha, 'checked': len(self.ids), 'time': int(time.time())}


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('config', type=Path)
    parser.add_argument('state', type=Path)
    parser.add_argument('--recheck', action='store_true')
    args = parser.parse_args()
    job = None
    try:
        job = Rollout(json.loads(args.config.read_text()), args.state)
        print(json.dumps(job.run(args.recheck)))
    except Exception as error:
        print(json.dumps({'status': 'error', 'phase': job.phase if job else 'config',
                          'revision': job.sha if job else None, 'error': str(error)}), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
