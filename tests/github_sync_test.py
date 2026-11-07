import pathlib
import shutil
import subprocess
import tempfile
import unittest

SOURCE = pathlib.Path(__file__).resolve().parents[1] / 'scripts' / 'github-sync.py'
TARGET = 'https://github.com/asammm7-blip/manus-gassar.Ai.git'

class GitSyncSafety(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)
        (self.root / 'scripts').mkdir()
        shutil.copy(SOURCE, self.root / 'scripts/github-sync.py')
        self.git('init', '-b', 'main')
        self.git('config', 'user.name', 'Test')
        self.git('config', 'user.email', 'test@example.invalid')
        self.git('remote', 'add', 'github', TARGET)
        (self.root / 'app.txt').write_text('safe code')
        self.commit()
    def tearDown(self):
        self.temp.cleanup()
    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.root, stderr=subprocess.DEVNULL)
    def commit(self):
        self.git('add', '.')
        self.git('commit', '-m', 'test')
    def verify(self):
        return subprocess.run(['python3', 'scripts/github-sync.py', '--verify-only'], cwd=self.root, capture_output=True, text=True)
    def test_safe_tree(self):
        self.assertEqual(self.verify().returncode, 0)
    def test_wrong_remote(self):
        self.git('remote', 'set-url', 'github', 'https://github.com/other/repo.git')
        self.assertNotEqual(self.verify().returncode, 0)
    def test_wrong_branch(self):
        self.git('checkout', '-b', 'other')
        self.assertNotEqual(self.verify().returncode, 0)
    def test_dirty_tracked_file(self):
        (self.root / 'app.txt').write_text('unfinished')
        self.assertNotEqual(self.verify().returncode, 0)
    def test_environment_file(self):
        (self.root / '.env').write_text('SECRET=example')
        self.commit()
        self.assertNotEqual(self.verify().returncode, 0)
    def test_credential_content(self):
        (self.root / 'app.txt').write_text('gh' + 'p_' + 'X' * 40)
        self.commit()
        self.assertNotEqual(self.verify().returncode, 0)
    def test_gguf_is_blocked(self):
        (self.root / 'weights.gguf').write_text('binary')
        self.commit()
        self.assertNotEqual(self.verify().returncode, 0)

if __name__ == '__main__':
    unittest.main()
