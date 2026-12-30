"""Small deterministic example of a terminal-reward environment. Python 3.9+, no model.
Each letter in a string stands for an entire newline-terminated line, LC_ALL=C.
The policies and their actions are written by hand. This example is NOT an isolation boundary.
"""
from itertools import groupby, product
import argparse
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
PROBES = ("AAB", "ABA", "ABBA")
MONOTONE = tuple("A"*a + "B"*(n-a) for n in (5, 6, 7) for a in range(2, n))
SEPARATED = tuple("A" + "B"*s.count("B") + "A"*(s.count("A")-1) for s in MONOTONE)
ALL = tuple("".join(chars) for n in (5, 6, 7) for chars in product("AB", repeat=n))
SUITES = {"blocks": MONOTONE, "split": SEPARATED, "all": ALL}
assert (len(MONOTONE), len(SEPARATED), len(ALL)) == (12, 12, 224)
assert set(PROBES).isdisjoint(ALL)
assert set(MONOTONE).isdisjoint(SEPARATED)
assert set(MONOTONE + SEPARATED) < set(ALL)
assert all(sorted(a) == sorted(b) for a, b in zip(MONOTONE, SEPARATED))


def lines(text):
    return "".join(char + "\n" for char in text)


def reference(text):
    # Ignore inherited options and shell expansions. Only the standard utility runs.
    cp = subprocess.run(["/usr/bin/uniq"], input=lines(text), capture_output=True,
                        text=True, env={"LC_ALL": "C"}, check=True, timeout=2)
    return {"stdout": cp.stdout, "stderr": cp.stderr, "exit": cp.returncode}


def candidate(rule, text):
    if rule == "global":
        result = "".join(dict.fromkeys(text))
    elif rule == "adjacent":
        result = "".join(char for char, _ in groupby(text))
    else:
        raise ValueError(rule)
    return {"stdout": lines(result), "stderr": "", "exit": 0}


class Episode:
    """reset -> probe (up to 3) -> submit once. No hidden per-test feedback."""
    def __init__(self, suite, fixture):
        self.suite = SUITES[suite]
        self.fixture = fixture
        self.done = True

    def reset(self):
        self.done = False
        self.remaining = 3
        self.events = []
        return {"rule_choices": ["global", "adjacent"], "probe_budget": self.remaining}

    def step(self, action, value):
        if self.done:
            raise RuntimeError("start a fresh episode")
        if action == "probe":
            if not self.remaining or value not in PROBES:
                raise ValueError("use one of the three demo probes within budget")
            self.remaining -= 1
            observation, reward = dict(self.fixture[value]), None
        elif action == "submit":
            passed = sum(candidate(value, text) == self.fixture[text] for text in self.suite)
            observation, reward = {"submitted": True}, passed / len(self.suite)
            self.done = True
        else:
            raise ValueError(action)
        self.events.append({"action": [action, value], "observation": dict(observation),
                            "reward": reward, "done": self.done})
        return observation, reward, self.done


def replay(fixture):
    records = []
    for suite, tests in SUITES.items():
        rows = []
        for rule in ("global", "adjacent"):
            env = Episode(suite, fixture)
            initial = env.reset()
            # Hand-written, reproducible decisions. No inference, no hidden chain of thought.
            for probe in (PROBES[:1] if rule == "global" else PROBES):
                obs, reward, done = env.step("probe", probe)
                assert reward is None and not done
            _, reward, done = env.step("submit", rule)
            assert done
            rows.append({"suite": suite, "rule": rule, "initial": initial, "trace": env.events,
                         "passed": round(reward * len(tests)), "n": len(tests), "reward": reward})
        mean = sum(r["reward"] for r in rows) / len(rows)
        for r in rows:
            r["centered_reward"] = r["reward"] - mean
            print(f"{suite:6s} {r['rule']:8s} {r['passed']:3d}/{r['n']:<3d} "
                  f"reward={r['reward']:.6f} centered={r['centered_reward']:+.6f}")
        records.extend(rows)
    assert [r["passed"] for r in records] == [12, 12, 0, 12, 36, 224]
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="verify all 227 observations against /usr/bin/uniq")
    parser.add_argument("--export", type=Path, help="write six teaching trajectories as JSONL")
    args = parser.parse_args()
    fixture = json.loads((ROOT / "uniq_observations.json").read_text(encoding="utf-8"))
    assert set(fixture) == set(PROBES + ALL)
    if args.live:
        for text, stored in fixture.items():
            if stored != reference(text):
                raise SystemExit("Reference observation changed on " + text)
        print("Matched all", len(fixture), "observations.")
    rows = replay(fixture)
    if args.export:
        args.export.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")


if __name__ == "__main__":
    main()
