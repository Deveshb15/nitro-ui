"""Show example Debug build times from Actions. Run locally with an authenticated gh CLI."""

import json
import os
import subprocess
import sys
from datetime import datetime
from statistics import median
from urllib.parse import urlencode


MARKER = "<!-- nitro-ui-example-build-times -->"
SAMPLES = 10


def github(path, *args):
    repository = os.environ.get("GITHUB_REPOSITORY", "margelo/nitro-ui")
    endpoint = f"repos/{repository}/{path}"
    return subprocess.check_output(["gh", "api", endpoint, *args])


def api(path):
    output = github(f"actions/{path}")
    return json.loads(output)


def duration(jobs, job_name, step_name):
    for job in jobs:
        if job["name"] != job_name:
            continue
        for step in job["steps"]:
            if step["name"] == step_name and step["conclusion"] == "success":
                start = datetime.strptime(step["started_at"], "%Y-%m-%dT%H:%M:%SZ")
                end = datetime.strptime(step["completed_at"], "%Y-%m-%dT%H:%M:%SZ")
                elapsed = end - start
                return int(elapsed.total_seconds())
    return None


def formatted(seconds):
    if seconds is None:
        return "-"
    minutes, remainder = divmod(seconds, 60)
    whole_minutes = int(minutes)
    return f"{whole_minutes}m {remainder:02g}s"


def measurements(run):
    result = api(f"runs/{run['id']}/jobs")
    jobs = result["jobs"]
    return {
        "Android APK": duration(jobs, "Build Android", "Build Debug APK"),
        "iOS simulator": duration(jobs, "Build iOS", "Build Debug simulator app"),
    }


def report(current_id):
    print("### Example app Debug build times")
    print()
    print("Only successful build steps count. Runner load and compiler caches can affect times.")
    print()
    print("| Run | Commit | Android APK | iOS simulator |")
    print("| --- | --- | ---: | ---: |")
    if current_id:
        current = api(f"runs/{current_id}")
        show_run(current, "Current")

    history = api("workflows/app.yml/runs?branch=main&event=push&per_page=10")
    for run in history["workflow_runs"]:
        if current_id and run["run_number"] >= current["run_number"]:
            continue
        if run["status"] == "completed":
            show_run(run, "main")


def show_run(run, label):
    times = measurements(run)
    android = times["Android APK"]
    ios = times["iOS simulator"]
    if label == "main" and android is None and ios is None:
        return
    sha = run["head_sha"][:8]
    url = run["html_url"]
    android = formatted(android)
    ios = formatted(ios)
    print(f"| [{label} #{run['run_number']}]({url}) | `{sha}` | {android} | {ios} |")


def baseline(run, platforms):
    samples = {name: [] for name in platforms}
    page = 1
    # A cancelled run can still contain a successful build on one platform.
    while True:
        params = urlencode({"branch": "main", "event": "push", "status": "completed",
                            "created": "<" + run["created_at"], "per_page": 100, "page": page})
        history = api(f"workflows/app.yml/runs?{params}")
        for previous in history["workflow_runs"]:
            times = measurements(previous)
            for name, values in samples.items():
                if times[name] is not None and len(values) < SAMPLES:
                    values.append(times[name])
            complete = [len(values) == SAMPLES for values in samples.values()]
            if all(complete):
                return samples
        if len(history["workflow_runs"]) < 100:
            return samples
        page += 1


def comparison(run, current, samples):
    rows = []
    slower = []
    for name, seconds in current.items():
        values = samples[name]
        if len(values) < SAMPLES:
            continue
        typical = median(values)
        difference = seconds - typical
        change = difference / typical
        if difference >= 60 and change >= 0.20:
            slower.append(name)
        elapsed = formatted(seconds)
        reference = formatted(typical)
        rows.append(f"| {name} | {elapsed} | {reference} | {difference:+g}s ({change:+.1%}) |")

    sha = run["head_sha"][:8]
    title = "Slower Debug builds for " + ", ".join(slower) if slower else "Example app Debug builds"
    lines = [
        MARKER, f"### {title}", "",
        f"[Example app build for `{sha}`]({run['html_url']})", "",
        "| Platform | PR | Main median | Change |", "| --- | ---: | ---: | ---: |", *rows, "",
        "Flagged when a build takes at least 20% and 60 seconds longer than the median of the previous "
        "10 successful `main` builds for that platform. Runner load and compiler caches can affect times.",
    ]
    if not slower:
        lines.extend(["", "No measured build crossed both thresholds."])
    return "\n".join(lines), bool(slower)


def update_comment(number, body, regression):
    path = f"issues/{number}/comments"
    output = github(path + "?per_page=100", "--paginate", "--slurp")
    pages = json.loads(output)
    for page in pages:
        for comment in page:
            if comment["user"]["login"] == "github-actions[bot]" and comment["body"].startswith(MARKER):
                if body != comment["body"]:
                    github(f"issues/comments/{comment['id']}", "-X", "PATCH", "-f", f"body={body}")
                return
    if regression:
        github(path, "-X", "POST", "-f", f"body={body}")


def comment_on_run(run):
    current = measurements(run)
    measured = {name: seconds for name, seconds in current.items() if seconds is not None}
    if not measured:
        return
    samples = baseline(run, measured)
    counts = [len(values) for values in samples.values()]
    if SAMPLES not in counts:
        print("Too few successful main builds for a comparison.")
        return
    body, regression = comparison(run, measured, samples)
    print(body)

    # Fork runs can have an empty pull_requests list. Match the open PR at its current head.
    repo = run["head_repository"]["full_name"]
    owner = repo.split("/")[0]
    params = urlencode({"state": "open", "head": f"{owner}:{run['head_branch']}"})
    output = github(f"pulls?{params}")
    pulls = json.loads(output)
    matches = []
    for pr in pulls:
        head = pr["head"]
        if head["sha"] == run["head_sha"] and head["repo"]["full_name"] == repo:
            matches.append(pr)
    if len(matches) == 1:
        update_comment(matches[0]["number"], body, regression)


if __name__ == "__main__":
    if "--comment" in sys.argv:
        with open(os.environ["GITHUB_EVENT_PATH"]) as event:
            payload = json.load(event)
        comment_on_run(payload["workflow_run"])
    else:
        run_id = int(os.environ.get("GITHUB_RUN_ID", "0"))
        report(run_id)
