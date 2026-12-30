"""Build the paired data from a saved extended results page and two pinned repositories.
Usage and exact revisions are in README.md in the evidence download. Python 3.10+.
"""
import argparse
import json
import re
from html import unescape
from pathlib import Path
from statistics import median

HEADER = "const programBenchScores = "
HARNESS = "895f65916bc5ba34a915d36da321fde0301125ad"
REGISTRY = "d2f842e554f6575b9793a81eb27f4e7cc19ca279"


def read_json(file):
    return json.loads(file.read_bytes())


def headline(scores):
    assert len(scores) == 200
    points = [v if v is not None else 0 for v in scores]
    assert all(0 <= v <= 1 for v in points)
    return [sum(v == 1 for v in points) / 2, sum(v >= .95 for v in points) / 2,
            round(sum(points) / 2, 1)]


def test_counts(manifest):
    branches, raw, kept = 0, 0, 0
    for branch in manifest["branches"].values():
        if branch.get("ignored"):
            continue
        names = set(branch["tests"])
        assert len(names) == len(branch["tests"])
        ignored = {item["name"] for item in branch.get("ignored_tests", [])}
        branches += 1
        raw += len(names)
        kept += len(names - ignored)
    return [branches, raw, kept]


def extract_site(html):
    if "Updated Dec. 22, 2026" not in html:
        raise ValueError("Site changed. Use site-20261222.json from the article.")

    def data(name):
        return json.loads(re.search(r"var " + name + r" = ([^\n]+);", html)[1])

    heat, meta = data("hm"), data("cmpData")
    displayed = {}
    for card in re.findall('<a class="scatter-side-item"[^>]*>(.*?)</a>', html, re.S):
        name = unescape(re.search('class="model-name">([^<]+)', card)[1])
        attrs = dict(re.findall('data-([a-z-]+)="([^"]+)"', card))
        displayed[name] = {key: attrs[key] for key in ("resolved", "near", "score", "cost")}
    return dict(source="https://programbench.com/extended/", date="2026-12-22",
                hm=heat, models=meta["models"], displayed=displayed)


def assemble(snapshot, code, report):
    assert snapshot["date"] == "2026-12-22"
    heat, displayed = snapshot["hm"], snapshot["displayed"]
    tasks = heat["tasks"]
    ids = [t["id"] for t in tasks]
    assert len(set(ids)) == len(ids) == 200
    for task in tasks:
        # Only the exact 200 website IDs. The source tree includes a calculator fixture.
        manifest = read_json(code / "src/programbench/data/tasks" / task["id"] / "tests.json")
        task["manifest"] = test_counts(manifest)
    fields = [sum(t["manifest"][i] for t in tasks) for i in range(3)]
    assert fields == [1832, 313289, 247444]
    assert median(t["manifest"][2] for t in tasks) == 761

    vectors = []

    def record(name, ref, scores, metrics, usd):
        assert headline(scores) == metrics, (name, headline(scores), metrics)
        if scores not in vectors:
            vectors.append(scores)
        return {"name": name, "ref": ref, "idx": vectors.index(scores), "usd": usd}

    public, compiled = [], []
    for i, model in enumerate(snapshot["models"]):
        name = model["name"]
        assert heat["models"][i] == name
        card = displayed[name]
        scores = heat["matrix"][i]  # raw ratios, not rounded percentages in the scatter plot
        metrics = [float(card[key].rstrip("%")) for key in ("resolved", "near", "score")]
        cost = float(card["cost"][1:]) if card["cost"].startswith("$") else None
        public.append(record(name, model["slug"], scores, metrics, cost))
    for row in read_json(report / "data/leaderboard.json")["entries"]:
        raw = read_json(report / row["details"] / "score.json")
        assert set(raw).issubset(ids)
        assert row["agent"] == "mini-SWE-agent"
        scores = [raw.get(key) for key in ids]  # null and an explicit 0 stay distinguishable
        metrics = [row[key] for key in ("resolved", "near_resolved", "mean_score")]
        cost = None if row["cost"] is None else round(row["cost"] / 200, 2)
        compiled.append(record(row["model"], Path(row["details"]).name, scores, metrics, cost))
    assert len(public) == 39 and len(compiled) == 48
    return dict(date="2026-12-22", harness=HARNESS, registry=REGISTRY,
                tasks=tasks, site=public, repo=compiled, vectors=vectors)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("page", type=Path, help="Archived site JSON or 22 December 2026 extended HTML")
    p.add_argument("programbench", type=Path)
    p.add_argument("compiled", type=Path)
    p.add_argument("-o", "--output", type=Path, default=Path("scores.js"))
    p.add_argument("--freeze", type=Path, help="Export the numeric leaderboard inputs from HTML")
    args = p.parse_args()
    if args.page.suffix == ".json":
        snapshot = read_json(args.page)
    else:
        snapshot = extract_site(args.page.read_text(encoding="utf-8"))
    if args.freeze:
        args.freeze.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n",
                               encoding="utf-8")
    dataset = assemble(snapshot, args.programbench, args.compiled)
    content = json.dumps(dataset, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    args.output.write_text(HEADER + content + ";\n", encoding="utf-8")
    print(f"{len(dataset['site'])} site rows, {len(dataset['repo'])} registry rows, "
          f"{len(dataset['tasks'])} tasks. All three metrics matched for every row.")


if __name__ == "__main__":
    main()
