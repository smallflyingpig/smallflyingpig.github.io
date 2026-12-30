"""Run two small checks with the upstream scorer, without Docker or a language model.

See README.md in the evidence package. Use the pinned checkout on PYTHONPATH.
An optional argument points at a gron binary built at 88a6234.
"""
import csv
import json
from collections import Counter
from pathlib import Path
import subprocess
import tempfile
from urllib.request import urlopen

from programbench.eval.eval import EvaluationResult, _process_branch_xml
from programbench.utils.load_data import get_active_branches, get_expected_tests, get_ignored_tests

INSTANCE = "tomnomnom__gron.88a6234"
CODE = "895f65916bc5ba34a915d36da321fde0301125ad"
RUN = "000167aa3a0aa830fb98bf79a6fcad41bea7e4dc"
MANIFEST = f"https://raw.githubusercontent.com/facebookresearch/ProgramBench/{CODE}/src/programbench/data/tasks/{INSTANCE}/tests.json"
RUN_NAME = "20261005_mini-v2.4.5_opus-5.5-xhigh"
RAW = f"https://raw.githubusercontent.com/ProgramBench/{RUN_NAME}/{RUN}"
RESULT = f"{RAW}/{INSTANCE}/{INSTANCE}.eval.json"


def source(path, url):
    if path and path.is_file():
        return path.read_bytes()
    with urlopen(url, timeout=40) as response:
        return response.read()


def recount(directory):
    inst = json.loads(source(directory / "grontests.json", MANIFEST))
    raw = EvaluationResult.model_validate_json(source(directory / f"{INSTANCE}.eval.json", RESULT))
    filtered = (raw.for_branches(get_active_branches(inst))
                .only_expected(get_expected_tests(inst))
                .without_ignored(get_ignored_tests(inst)))
    assert len(raw) == 233 and raw.n_resolved == 232
    assert len(filtered) == 224 and filtered.n_resolved == 223
    failed = [test.name for test in filtered if not test.is_resolved]
    assert failed == ["tests.test_ungron.test_ungron_via_symlink"]
    print(f"gron: {raw.n_resolved}/{len(raw)} -> {filtered.n_resolved}/{len(filtered)} "
          f"({filtered.score:.4%})", failed)


def missing_case():
    # This JUnit document is synthetic. It does not come from a model run.
    names = [f"suite.t{i}" for i in range(10)]
    for count in (10, 9):
        xml = "<testsuites><testsuite>" + "".join(
            f'<testcase classname="suite" name="t{i}"/>' for i in range(count)
        ) + "</testsuite></testsuites>"
        results, _ = _process_branch_xml(xml, "demo", {"demo": names})
        score = EvaluationResult(test_results=results)
        hist = Counter(t.status for t in results)
        assert len(results) == 10 and hist["not_run"] == 10 - count
        assert score.score == count / 10
        print(f"JUnit: {count} reports, {hist['not_run']} not_run, score={score.score:.0%}")


def audit_zeros(directory, output):
    """Check published outcome codes only. Do not infer causes for other runs or missing scores."""
    dataset = json.loads((Path(__file__).parent / "scores.js").read_text(encoding="utf-8")
                         .split(" = ", 1)[1].rstrip(";\n"))
    run = next(row for row in dataset["repo"] if row["ref"] == RUN_NAME)
    scores = dataset["vectors"][run["idx"]]
    assert scores.count(0) == 7 and scores.count(None) == 5
    records = []
    for task, score in zip(dataset["tasks"], scores):
        if score != 0:
            continue
        task_id = task["id"]
        filename = f"{task_id}.eval.json"
        url = f"{RAW}/{task_id}/{filename}"
        row = json.loads(source(directory / filename, url))
        states = Counter(t["status"] for t in row["test_results"])
        assert row["error_code"] == "compile_failed"
        assert states == {"not_run": task["manifest"][1]}
        missing_script = "cannot access './compile.sh'" in (row["error_details"] or "")
        trace = f"{task_id}.traj.json"
        trace_url = f"{RAW}/{task_id}/{trace}"
        info = json.loads(source(directory / trace, trace_url))["info"]
        records.append([task_id, info["exit_status"], info["model_stats"]["api_calls"],
                        row["error_code"], missing_script, states["not_run"],
                        task["manifest"][2], url, trace_url])
    assert Counter(r[1] for r in records) == {"BadRequestError": 4, "RepeatedFormatError": 3}
    assert sum(r[4] for r in records) == 3
    assert sum(r[5] for r in records) == 34855
    assert sum(r[6] for r in records) == 25953
    with output.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["task", "agent_exit", "api_calls", "verifier_error", "compile_script_missing",
                         "raw_not_run", "counted", "report_url", "trace_url"])
        writer.writerows(records)
    print("Opus 5.5 xhigh: 4 BadRequestError + 3 RepeatedFormatError, 7 compile_failed "
          "(3 missing compile.sh), 5 absent scores.")


def probe(program, output=None):
    # Keep the binary fixed. Vary the invocation name, flag and standard input.
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        binary = Path(program).resolve(strict=True)
        names = ["gron", "ungron", "my-ungron", "ungron-copy"]
        inputs = ["json.a = 1;\n", '{"a":1}\n']
        records = []
        for name in names:
            (work / name).symlink_to(binary)
            for flags in ([], ["-u"]):
                for data in inputs:
                    args = ["./" + name, *flags]
                    out = subprocess.run(args, cwd=work, input=data.encode("utf-8"),
                                         capture_output=True, timeout=5)
                    records.append(dict(command=" ".join(args), stdin=data, code=out.returncode,
                                        stdout=out.stdout.decode(), stderr=out.stderr.decode()))
        assert len(records) == 16
        expected = {"./gron": 3, "./ungron": 0, "./my-ungron": 0, "./ungron-copy": 3}
        for row in records:
            reverse = expected.get(row["command"], 0) == 0
            valid = (row["stdin"] == inputs[0]) == reverse
            assert row["code"] == (0 if valid else 5 if reverse else 3)
            if valid:
                assert not row["stderr"]
                if reverse:
                    assert json.loads(row["stdout"]) == {"a": 1}
                else:
                    assert row["stdout"] == "json = {};\njson.a = 1;\n"
            else:
                assert row["stderr"] and not row["stdout"]
        assert records[2]["stdout"] == records[4]["stdout"]
        print("gron: 16 verified combinations of invocation name, -u flag and input")
        if output:
            output.write_text("const gronReplays = " + json.dumps(records, indent=2) + ";\n",
                              encoding="utf-8")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", type=Path, default=Path(__file__).parent,
                        help="Optional cache of grontests.json and the instance eval.json")
    parser.add_argument("--binary", type=Path, help="Path to the gron executable to probe")
    parser.add_argument("--replays", type=Path, help="Write JS with the exact gron results")
    parser.add_argument("--audit-zeros", type=Path, metavar="CSV",
                        help="Read all seven zero-score reports for Opus 5.5, write a CSV")
    args = parser.parse_args()
    if args.replays and not args.binary:
        parser.error("--replays needs --binary")
    recount(args.local)
    missing_case()
    if args.binary:
        probe(args.binary, args.replays)
    if args.audit_zeros:
        audit_zeros(args.local, args.audit_zeros)
