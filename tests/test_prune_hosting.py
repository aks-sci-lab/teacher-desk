import unittest
import urllib.error

from tools import prune_hosting as ph


class PruneHostingTests(unittest.TestCase):
    def _versions(self, n):
        return [{"name": f"sites/s/versions/v{i}", "createTime": f"2026-12-{i:02d}T00:00:00Z"} for i in range(1, n + 1)]

    def test_keeps_newest(self):
        names = ph.old_versions(self._versions(8), keep=5)
        self.assertEqual(sorted(names), ["sites/s/versions/v1", "sites/s/versions/v2", "sites/s/versions/v3"])

    def test_nothing_to_delete_when_few(self):
        self.assertEqual(ph.old_versions(self._versions(3), keep=5), [])

    def test_prune_skips_refused_and_counts(self):
        calls = []

        def fake(method, url, token):
            calls.append((method, url))
            if method == "GET":
                return {"versions": self._versions(7)}
            if url.endswith("/v1"):
                raise urllib.error.URLError("지금 나가 있는 기록")
            return {}

        done, total = ph.prune("tok", keep=5, call=fake)
        self.assertEqual((done, total), (1, 2))
        self.assertEqual(sum(1 for m, _ in calls if m == "DELETE"), 2)


if __name__ == "__main__":
    unittest.main()
