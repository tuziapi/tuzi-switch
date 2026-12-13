"""Compare committed trees only. Equality does not imply runtime compatibility."""

import argparse
import collections
import csv
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DESKTOP = "f2c495b601828f4027e536e0df07c722b4ae6bf3"
SOURCES = (
    ("OpenTu", "f6a3e0cf1b1e1a66d271ceb57eb4bbf6bd029114",
     "485876c1f93df7d125f2f7ea1109d836c816296b", "packages/creative-workspace/upstream/"),
    ("CC Switch", "bc8242049eb5d9c547a06a7d329d6333a3bb8352",
     "8f0a0e4d067040fb55416babf117e2ee35e5d48c", ""),
)


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, *args]).decode("utf-8")


def tree(repo, rev):
    rows = git(repo, "ls-tree", "-rz", rev).split("\0")
    return {path: meta.split()[2] for meta, path in
            (line.split("\t", 1) for line in rows if line)}


def classify(old, new, local):
    if not new:
        return "上游移除，桌面保留" if local else "双方无文件"
    if not local:
        return "无同路径"
    if local == new:
        return "相同"
    if local == old:
        return "沿用区间起点"
    return "存在差异"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opentu", type=Path)
    parser.add_argument("cc_switch", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    local = tree(ROOT, DESKTOP)
    args.output.mkdir(parents=True, exist_ok=True)
    with (args.output / "commits.tsv").open("w", encoding="utf8", newline="") as log, \
            (args.output / "paths.tsv").open("w", encoding="utf8", newline="") as paths:
        commits = csv.writer(log, delimiter="\t", lineterminator="\n")
        files = csv.writer(paths, delimiter="\t", lineterminator="\n")
        commits.writerow(["来源", "提交", "标题"])
        files.writerow(["来源", "相对路径", "文件内容比对", "上游 blob", "桌面 blob"])
        for (name, base, rev, prefix), repo in zip(SOURCES, [args.opentu, args.cc_switch]):
            history = git(repo, "log", "--format=%H%x09%s", f"{base}..{rev}").splitlines()
            for line in history:
                sha, title = line.split("\t", 1)
                commits.writerow([name, sha, title.strip()])
            old, new = tree(repo, base), tree(repo, rev)
            changed = git(repo, "diff", "--no-renames", "--name-only", "-z", base, rev)
            totals = collections.Counter()
            for path in changed.split("\0"):
                if not path:
                    continue
                target = local.get(prefix + path)
                state = classify(old.get(path), new.get(path), target)
                totals[state] += 1
                files.writerow([name, path, state, new.get(path, "-"), target or "-"])
            print(name, len(history), "commits", sum(totals.values()), "paths", dict(totals))


if __name__ == "__main__":
    main()
