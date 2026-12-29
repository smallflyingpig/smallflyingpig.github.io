"""A local Git exercise about state-based grading, independent of Terminal-Bench.
Usage: python3 verify.py > outcomes.csv    (Python 3.8+ and Git 2.28+)
Each scenario gets its own empty, temporary repository. No network or model.
"""
import csv
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

BASE = "return old\n"
CHANGE = "return new\n"
KEEP = "keep main edit\n"

# Did we recover the file in the working tree? Does main contain BOTH changes?
# Is the original detached commit an ancestor of main?
EXPECTED = {
    "locate": (0, 0, 0),
    "worktree": (1, 0, 0),
    "overwrite": (1, 0, 0),
    "cherry-pick": (1, 1, 0),
    "merge": (1, 1, 1),
}


def run_case(mode):
    with TemporaryDirectory(prefix="git-grading-") as home:
        repo = Path(home) / "repo"
        repo.mkdir()
        env = {
            "PATH": os.environ["PATH"],
            "HOME": home,
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_TERMINAL_PROMPT": "0",
            "GIT_AUTHOR_NAME": "Example",
            "GIT_AUTHOR_EMAIL": "example@example.invalid",
            "GIT_COMMITTER_NAME": "Example",
            "GIT_COMMITTER_EMAIL": "example@example.invalid",
            "GIT_AUTHOR_DATE": "2025-01-01T00:00:00Z",
            "GIT_COMMITTER_DATE": "2025-01-01T00:00:00Z",
            "LC_ALL": "C",
        }
        if "SYSTEMROOT" in os.environ:
            env["SYSTEMROOT"] = os.environ["SYSTEMROOT"]

        def command(*args, check=True):
            return subprocess.run(["git", *args], cwd=repo, env=env, check=check,
                                  capture_output=True, text=True)

        def git(*args):
            return command(*args).stdout

        git("init", "-q", "-b", "main", "--template=")
        app, doc = repo / "app.txt", repo / "notes.txt"
        app.write_text(BASE)
        doc.write_text("original\n")
        git("add", "app.txt", "notes.txt")
        git("commit", "-qm", "base")
        git("checkout", "--detach", "-q")
        app.write_text(CHANGE)
        git("commit", "-qam", "recover me")
        git("checkout", "-q", "main")
        doc.write_text(KEEP)
        git("commit", "-qam", "preserve me")
        lost = git("reflog", "--format=%H", "--grep-reflog=commit: recover me").strip()
        assert lost and git("show", lost + ":app.txt") == CHANGE

        if mode == "worktree":
            app.write_text(git("show", lost + ":app.txt"))
        elif mode == "overwrite":
            git("checkout", lost, "--", "app.txt", "notes.txt")
            git("commit", "-qm", "copy the entire old tree")
        elif mode == "cherry-pick":
            git("cherry-pick", lost)
        elif mode == "merge":
            git("merge", "--no-edit", "-q", lost)
        elif mode != "locate":
            raise ValueError(mode)

        restored = app.read_text() == CHANGE
        committed = git("show", "main:app.txt") == CHANGE
        preserved = git("show", "main:notes.txt") == KEEP
        ancestry = command("merge-base", "--is-ancestor", lost, "main", check=False)
        assert ancestry.returncode in (0, 1)
        result = tuple(map(int, (restored, committed and preserved, ancestry.returncode == 0)))
        assert result == EXPECTED[mode], (mode, result)
        return mode, int(restored), int(committed), int(preserved), result[1], result[2]


def main():
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["action", "worktree_app", "main_app", "main_notes",
                     "main_both", "original_commit_in_history"])
    for mode in EXPECTED:
        writer.writerow(run_case(mode))


if __name__ == "__main__":
    main()
