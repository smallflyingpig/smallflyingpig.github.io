"""Check one teacher trajectory and reconcile three ProgramGen indexes. No command in the trace runs."""
from collections import Counter
import csv
import json
import re
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent
TASK = "gamache__jsonxf.ab914dc"
TRIAL = TASK + "__7zX2RLB"
TRACE = "trajectories/data/reverse/" + TRIAL + "/agent/litellm-trajectory.jsonl"
INDEX = "trajectories/index_1.3k%2B1.3k.jsonl"


def build(cache):
    def load(name):
        return [json.loads(l) for l in (cache / name).read_text(encoding="utf-8").splitlines() if l]
    verified = {v["task_id"] for v in load("verified.jsonl")}
    training = {v["task_id"] for v in load("training.jsonl")}
    rows = load("trajectories.jsonl")
    ids = {v["task_id"] for v in rows}
    assert len(ids) == len(rows)
    sample = next(x for x in rows if x["trial"] == TRIAL)
    assert sample["task_id"] == TASK
    # Minimal derived fields. A missing mapping does not prove a sample is unusable.
    data = sorted((r["task_id"], r["mode"], str(r["n_messages"]), str(int(r["task_id"] in training)),
                   str(int(r["task_id"] in verified)), str(r["reward"])) for r in rows)
    records = load("jsonxf-trajectory.jsonl")
    assert len(records) == 1
    record = records[0]
    messages = record["request_body"]["messages"]
    assert len(messages) == sample["n_messages"]
    actions = [t for m in messages for t in m.get("tool_calls", [])]
    responses = [m for m in messages if m["role"] == "tool"]
    assert len(actions) == len(set(a["id"] for a in actions))
    assert Counter(a["id"] for a in actions) == Counter(r["tool_call_id"] for r in responses)
    obs = {}
    # Keep structural facts only. Do not run the captured shell text or publish model messages.
    obs["roles"] = [m["role"] for m in messages]
    obs["calls"] = [t["function"]["name"] for t in actions]
    obs["batch_sizes"] = [len(m.get("tool_calls", [])) for m in messages if m["role"] == "assistant"]
    obs["finish"] = record["response_body"]["choices"][0]["message"]["tool_calls"][0]["function"]["name"]
    obs["editor_create"] = [
        [i, a.get("path")] for i, t in enumerate(actions, 1)
        if t["function"]["name"] == "file_editor"
        for a in [json.loads(t["function"]["arguments"])]
        if a.get("command") == "create" and a.get("path") in ("/tmp/model.py", "/workspace/src/lib.rs")
    ]
    probe = next(m for m in responses if "IN=[}] OPTS=[] EXIT=0" in m["content"])
    stanza = probe["content"].split("IN=[}] OPTS=[] EXIT=0\n", 1)[1].split("---", 1)[0]
    assert re.sub(r"\s", "", stanza) == r"0000000\n}\n0000003ERR:"
    obs["probe"] = {"stdin": "}", "exit": 0, "stdout": "\n}\n", "stderr": ""}
    obs["task"] = TASK
    obs["reward"] = sample["reward"]
    return data, obs


def audit(cache=None):
    with (ROOT / "trajectory_keys.csv").open(encoding="utf-8", newline="") as f:
        rows = list(map(tuple, list(csv.reader(f))[1:]))
    obs = json.loads((ROOT / "jsonxf_counts.json").read_text(encoding="utf-8"))
    if cache is not None and (rows, obs) != build(cache):
        raise ValueError("Mismatch in ProgramGen task mappings or the jsonxf example.")
    counts = Counter((t, v) for _, _, _, t, v, _ in rows)
    print("ProgramGen trajectory IDs", len(rows), "matched to training-task index",
          counts["1","1"] + counts["1","0"], "no match in either index", counts["0","0"])
    for mode in ("forward", "reverse"):
        n = [int(x[2]) for x in rows if x[1] == mode]
        rewards = [float(x[5]) for x in rows if x[1] == mode]
        print(mode, "trajectories", len(n), "median final message count", median(n),
              "perfect", rewards.count(1.0), "partial", sum(r < 1 for r in rewards),
              "minimum", min(rewards))
    print("jsonxf request messages", len(obs["roles"]), dict(Counter(obs["roles"])))
    print("tool calls in request", len(obs["calls"]), dict(Counter(obs["calls"])),
          "multi-call turns", sum(n > 1 for n in obs["batch_sizes"]), "final action", obs["finish"])
    print("first create for temporary model and Rust library", obs["editor_create"][0], obs["editor_create"][-1])
    print("probe", obs["probe"], "trajectory reward", obs["reward"])


if __name__ == "__main__":
    audit()
