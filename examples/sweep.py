"""Drive the calculator from Python: sweep the cover's hole tolerance in example 3."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
project = json.loads((ROOT / "examples/3-fixed-pattern.json").read_text())


def run(project: dict) -> dict:
    done = subprocess.run(
        ["node", str(ROOT / "packages/cli/src/main.ts"), "run", "-", "--json"],
        input=json.dumps(project), capture_output=True, text=True,
    )
    if done.returncode == 2:
        raise ValueError(done.stderr)
    return json.loads(done.stdout)


for tol in (0.2, 0.3, 0.4, 0.5):
    project["parts"][0]["patterns"][0]["position"]["tolerance"] = tol
    margins = [p["pairs"][0]["margin"] for p in run(project)["patterns"]]
    print(f"cover position {tol}: margin {margins[0]:+.3f} projected, {margins[1]:+.3f} not projected")
