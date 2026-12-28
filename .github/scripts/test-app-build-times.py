"""Run with python3 .github/scripts/test-app-build-times.py."""

import io
import json
import unittest
from contextlib import redirect_stdout
from importlib import import_module
from unittest.mock import patch


times = import_module("app-build-times")


def step(name, conclusion="success"):
    return {
        "name": name,
        "conclusion": conclusion,
        "started_at": "2026-12-24T13:18:54Z",
        "completed_at": "2026-12-24T13:25:39Z",
    }


class BuildTimesTests(unittest.TestCase):
    def test_only_the_example_build_counts_even_if_later_tests_fail(self):
        widgets = step("Build the widgets example")
        widgets["completed_at"] = "2026-12-24T13:20:00Z"
        example = step("Build Debug simulator app")
        tests = step("Run iOS functional tests", "failure")
        jobs = [{"name": "Build iOS", "steps": [widgets, example, tests]}]
        elapsed = times.duration(jobs, "Build iOS", "Build Debug simulator app")
        self.assertEqual(elapsed, 405)

    def test_report_skips_incomplete_builds_and_does_not_repeat_current_run(self):
        current = {"id": 20, "run_number": 2, "head_sha": "abcdef1234", "html_url": "url", "status": "completed"}
        previous = dict(current, id=10, run_number=1)
        apk = step("Build Debug APK")
        cancelled = step("Build Debug simulator app", "cancelled")
        jobs = [{"name": "Build Android", "steps": [apk]}, {"name": "Build iOS", "steps": [cancelled]}]
        responses = {
            "runs/20": current,
            "runs/20/jobs": {"jobs": jobs},
            "workflows/app.yml/runs?branch=main&event=push&per_page=10": {"workflow_runs": [current, previous]},
            "runs/10/jobs": {"jobs": [jobs[0]]},
        }
        output = io.StringIO()
        with patch.object(times, "api", side_effect=responses.__getitem__), redirect_stdout(output):
            times.report(20)
        lines = output.getvalue().splitlines()
        self.assertEqual(lines[-2:], [
            "| [Current #2](url) | `abcdef12` | 6m 45s | - |",
            "| [main #1](url) | `abcdef12` | 6m 45s | - |",
        ])


class RegressionTests(unittest.TestCase):
    run_info = {
        "head_sha": "abcdef1234", "head_repository": {"full_name": "contributor/nitro-ui"},
        "head_branch": "timings", "html_url": "url", "created_at": "2026-12-24T13:18:54Z",
    }

    def test_both_thresholds_are_inclusive(self):
        for typical, elapsed, expected in [(300, 360, True), (200, 259, False), (500, 599, False), (500, 600, True)]:
            samples = [typical - 10] * 5 + [typical + 10] * 5
            body, flagged = times.comparison(self.run_info, {"iOS": elapsed}, {"iOS": samples})
            self.assertEqual(flagged, expected)
            self.assertIn("abcdef12", body)

    def test_collects_ten_successful_steps_independently(self):
        builds = [{"android": i, "ios": None} for i in range(10)]
        builds.extend({"android": 100, "ios": i} for i in range(10))
        with patch.object(times, "api", return_value={"workflow_runs": builds}), patch.object(times, "measurements", side_effect=builds):
            samples = times.baseline(self.run_info, ["android", "ios"])
        self.assertEqual(samples["android"], samples["ios"])
        count = len(samples["ios"])
        self.assertEqual(count, 10)

    def test_incomplete_history_cannot_trigger_a_warning(self):
        samples = {"ios": [300] * 9, "android": [600] * 10}
        body, flagged = times.comparison(self.run_info, {"ios": 900, "android": 600}, samples)
        self.assertFalse(flagged)
        self.assertNotIn("| ios |", body)
        self.assertIn("| android |", body)

    def test_only_a_regression_creates_a_comment_and_ignores_user_copies(self):
        user = {"user": {"login": "contributor"}, "body": times.MARKER}
        pages = json.dumps([[user]])
        with patch.object(times, "github", return_value=pages) as github:
            times.update_comment(42, "ok", False)
            github.assert_called_once()
            times.update_comment(42, "slow", True)
            github.assert_called_with("issues/42/comments", "-X", "POST", "-f", "body=slow")

    def test_updates_existing_warning_on_regression_and_recovery(self):
        bot = {"id": 12, "user": {"login": "github-actions[bot]"}, "body": times.MARKER}
        pages = json.dumps([[], [bot]])
        with patch.object(times, "github", return_value=pages) as github:
            for body, slower in [("slow", True), ("ok", False)]:
                times.update_comment(42, body, slower)
                github.assert_called_with("issues/comments/12", "-X", "PATCH", "-f", f"body={body}")

    def test_only_the_current_fork_commit_can_comment(self):
        head = {"sha": "new", "repo": self.run_info["head_repository"]}
        output = io.StringIO()
        with patch.object(times, "measurements", return_value={"ios": 600}), \
             patch.object(times, "baseline", return_value={"ios": [300] * 10}), \
             patch.object(times, "github") as github, patch.object(times, "update_comment") as update, \
             redirect_stdout(output):
            github.return_value = json.dumps([{"number": 42, "head": head}])
            times.comment_on_run(self.run_info)
            update.assert_not_called()
            head["sha"] = self.run_info["head_sha"]
            github.return_value = json.dumps([{"number": 42, "head": head}])
            times.comment_on_run(self.run_info)
            update.assert_called_once()
            self.assertEqual(update.call_args.args[0], 42)
            self.assertTrue(update.call_args.args[2])


if __name__ == "__main__":
    unittest.main()
