const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'blog/assets/programbench');
const page = readFileSync(path.join(root, 'blog/posts/programbench.html'), 'utf8');
const read = file => readFileSync(path.join(assets, file), 'utf8');
const dataset = (file, name) => {
  const text = read(file).trim();
  const prefix = 'const ' + name + ' = ';
  assert.ok(text.startsWith(prefix) && text.endsWith(';'));
  return JSON.parse(text.slice(prefix.length, -1));
};
const data = dataset('scores.js', 'programBenchScores');

test('ProgramBench article and both rankings agree with the 200 unrounded task scores', () => {
  assert.equal(data.site.length, 39);
  assert.equal(data.repo.length, 48);
  assert.equal(new Set(data.tasks.map(t => t.id)).size, 200);
  const tables = [...page.matchAll(/<table class="pb-scores"[\s\S]+?<tbody>([\s\S]+?)<\/tbody>/g)];
  assert.equal(tables.length, 2);
  for (const [i, source] of ['site', 'repo'].entries()) {
    const rows = [...tables[i][1].matchAll(/<tr>(.+?)<\/tr>/g)];
    assert.equal(rows.length, i === 0 ? 3 : 4);
    rows.forEach(([, row], pos) => {
      const model = data[source][pos];
      const scores = data.vectors[model.idx];
      const cells = [...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
      const count = threshold => {
        const n = scores.filter(x => x >= threshold).length;
        return n + ' 题' + (n / 2).toFixed(1) + '%';
      };
      const mean = scores.reduce((acc, x) => acc + (x ?? 0), 0) / 2;
      assert.deepEqual(cells, [model.name, count(1), count(.95), mean.toFixed(1) + '%', model.usd.toFixed(2)]);
      assert.ok(row.includes('/' + model.ref + '/'));
    });
  }
  const opus = data.vectors[data.repo[0].idx];
  const gpt = data.vectors[data.repo[3].idx];
  const positives = opus.map((v, i) => v && gpt[i] ? i : null).filter(i => i !== null);
  assert.equal(positives.length, 144);
  for (const values of [opus, gpt]) {
    const avg = 100 * positives.reduce((s, idx) => s + values[idx], 0) / positives.length;
    assert.ok(page.includes(avg.toFixed(2) + '%'));
  }
  assert.ok(page.indexOf('programbench/scores.js') < page.indexOf('programbench/compare.js'));
  assert.ok(page.includes('id="pb-fallback"'));
});

test('ProgramBench invocation examples include the observed stdout, stderr and exit code for all 16 inputs', () => {
  const recordings = dataset('gron.js', 'gronReplays');
  assert.equal(recordings.length, 16);
  assert.equal(new Set(recordings.map(r => r.command + '\\n' + r.stdin)).size, 16);
  const seen = new Set();
  for (const r of recordings) {
    const [command, flag] = r.command.split(' ');
    assert.ok(page.includes('data-bin="' + command.slice(2) + '"'));
    assert.ok(page.includes('>' + r.stdin.trim() + '</option>'));
    const reverse = flag === '-u' || command.endsWith('ungron');
    const expectsJSON = r.stdin.startsWith('json.');
    const code = expectsJSON === reverse ? 0 : reverse ? 5 : 3;
    assert.equal(r.code, code);
    assert.equal(Boolean(r.stderr), code !== 0);
    assert.equal(Boolean(r.stdout), code === 0);
    if (expectsJSON && !code) assert.deepEqual(JSON.parse(r.stdout), {a: 1});
    seen.add(command);
  }
  assert.equal(seen.size, 4);
});

test('ProgramBench offline archive reproduces the page and matches the distributed scripts', () => {
  const python = process.env.BLOG_PYTHON || path.join(root, '.venv/bin/python');
  const check = spawnSync(python, ['-c', String.raw`
import csv, io, json, subprocess, sys, tempfile
from pathlib import Path
from zipfile import ZipFile
with ZipFile("reproduce.zip") as z, tempfile.TemporaryDirectory() as tmp:
    assert z.testzip() is None
    for f in ("scores.js", "gron.js", "recount.py", "rebuild.py", "verify_case.py"):
        assert z.read("programbench/" + f) == Path(f).read_bytes()
    subprocess.run([sys.executable, "recount.py", tmp], check=True)
    for csv_name in ("scores.csv", "tasks.csv"):
        assert z.read("programbench/" + csv_name) == (Path(tmp) / csv_name).read_bytes()
    outcomes = list(csv.DictReader(io.StringIO(z.read("programbench/zeros.csv").decode())))
    assert len(outcomes) == 7 and {row["verifier_error"] for row in outcomes} == {"compile_failed"}
    assert sum(row["compile_script_missing"] == "True" for row in outcomes) == 3
    site = json.loads(z.read("programbench/site-20261222.json"))
    local = json.loads(Path("scores.js").read_text().split(" = ",1)[1].strip()[:-1])
    assert site["hm"]["matrix"] == [local["vectors"][r["idx"]] for r in local["site"]]
`], { cwd: assets, encoding: 'utf8', timeout: 15000 });
  assert.equal(check.status, 0, check.error?.message || check.stderr || check.stdout);
});

test('ProgramBench training download reconstructs repository overlap and trace alignment offline', () => {
  const python = process.env.BLOG_PYTHON || path.join(root, '.venv/bin/python');
  const run = spawnSync(python, ['-c', String.raw`
import csv, json, subprocess, sys, tempfile
from pathlib import Path
from zipfile import ZipFile

with ZipFile("learning.zip") as z, tempfile.TemporaryDirectory() as tmp:
    assert z.testzip() is None
    for f in z.namelist():
        assert Path(f).name == f and z.read(f) == Path("learning", f).read_bytes()
    z.extractall(tmp)
    manifest = json.loads(Path("scores.js").read_text().split(" = ", 1)[1].strip()[:-1])
    ref = list(csv.DictReader((Path(tmp) / "benchmark.csv").open()))
    assert [(r["repo"], r["id"]) for r in ref] == [(r["repo"], r["id"]) for r in manifest["tasks"]]
    report = subprocess.check_output([sys.executable, "inventory.py"], cwd=tmp, text=True)
    for fact in ("755 5 3145", "187070", "7376 distinct 7001 ", "7376 distinct 7247 ",
                 "ProgramLab MindForge 153", "no match in either index 14", "perfect 405 partial 890", "jsonxf request messages 252",
                 "tool calls in request 126", "multi-call turns 2 final action finish"):
        assert fact in report, fact
    assert report.count("matched benchmark keys []") == 2
    subprocess.run([sys.executable, "uniq_env.py", "--export", "new.jsonl"], cwd=tmp, check=True)
    assert (Path(tmp) / "new.jsonl").read_bytes() == z.read("examples.jsonl")
    rows = [json.loads(s) for s in z.read("examples.jsonl").splitlines()]
    assert [(r["passed"],r["n"]) for r in rows] == [(12,12),(12,12),(0,12),(12,12),(36,224),(224,224)]
    for r in rows:
        assert r["trace"][-1]["done"] and r["trace"][-1]["observation"] == {"submitted":True}
        assert all(not x["done"] and x["reward"] is None for x in r["trace"][:-1])
        assert r["trace"][-1]["reward"] == r["passed"]/r["n"]
`], { cwd: assets, encoding: 'utf8' });
  assert.equal(run.status, 0, run.error?.message || run.stderr || run.stdout);
});

test('ProgramBench reward widget uses all observed inputs and keeps probes out of the test suites', () => {
  const observations = JSON.parse(read('learning/uniq_observations.json'));
  const samples = JSON.parse(read('uniq.js').match(/const samples = new Map\((.*)\);/)[1]);
  assert.equal(Object.keys(observations).length, 227);
  assert.equal(new Map(samples).size, 224);
  for (const [input, output] of samples) {
    assert.match(input, /^[AB]{5,7}$/);
    assert.deepEqual(observations[input], {stdout: [...output].join('\n') + '\n', stderr:'', exit:0});
    assert.equal(output, [...input].filter((x,i)=>x !== input[i-1]).join(''));
  }
  assert.equal(samples.filter(([x,out])=>[...new Set(x)].join('')===out).length, 36);
  assert.equal((page.match(/data-suite="/g) || []).length, 3);
  assert.ok(page.includes('programbench/learning.zip'));
  assert.ok(page.includes('programbench/uniq.js'));
  assert.ok(page.includes('7,001') && page.includes('2,584') && page.includes('126 次工具调用') && page.includes('890 条'));
});
