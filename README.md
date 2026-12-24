# gdt-stackup

Part-centric fits, bolt patterns and tolerance stacks to ASME Y14.5-2018, in metric and inch.

This is phase 1: the calculation engine and a command-line tool. The web page and the Excel and PDF reports come next.

## Setup

Needs Node 22.18 or newer. TypeScript runs directly, so there is no build step.

```sh
npm install
npm run check                                  # type check and tests
npm run gdt -- run examples/5-radial-stack.json
npm run gdt -- run examples/5-radial-stack.json --json
npm run gdt -- fasteners inch
npm run gdt -- paths examples/5-radial-stack.json rotor.tip housing.wall --radial
```

Exit codes: 0 everything passed, 1 a fit, pattern or worst-case limit failed, 2 the input could not be used.

## Scripting

From TypeScript:

```ts
import { analyzeProject } from '@gdt-stackup/engine';
const result = analyzeProject(project, { samples: 200_000, seed: 1 });
```

From Python or anything else, write project JSON to the CLI and read JSON back. `examples/sweep.py` does this.

New mate types can be added from outside with `registerMateType`. The project validator checks the fields of built-in types only.

## Project file

`packages/engine/src/types.ts` documents every field, and `examples/` has one file per benchmark.

- **Units:** set for the project, and overridden with `units` on a part or on a single feature, pattern or dimension. One part can mix inch and metric. Results are in the project's units.
- **References:** features and patterns are written `part.feature`. To use a part more than once, list `instances` and refer to those ids instead.
- **Sizes:** `{min, max}`, `{nominal, upper, lower}` with signed deviations, `{nominal, class}` for ISO 286 (`H7`) or ANSI B4.1 (`RC4`), or `{clearanceFor, fit}` for a standard clearance hole.
- **B4.1 fits:** give the same class to both features. Holes get its hole limits and pins its shaft limits.
- **Fasteners:** `M6`, `M8x1`, `1/4-20`, `#10-32`, `DOWEL 6`, `DOWEL 1/4`, or your own under `fasteners`. Without a pitch you get the coarse thread.
- **Tapped holes:** set `projected: true` when the drawing has a projected tolerance zone. Without one, tilt is included and `engagement` and `thickness` are needed.
- **Pattern position:** use a `basic` dimension to locate a pattern. The bolted mate adds its position tolerance, so it is not counted twice.
- **Float:** `free` (default), `centered`, or `{"biased": 1}` / `{"biased": -1}`, which moves `b` in the plus or minus stack direction relative to `a`.

## How to read the results

- **Worst case** evaluates linked sizes together, so bonus tolerance and float are not counted twice.
- **RSS** treats each contributor as ±3σ and centered.
- **RSS with a safety factor** widens that range by 1.5, or by the stack's `rssFactor`. Neither RSS result extends past the worst case.
- **Monte Carlo** gives the 0.135 and 99.865 percentiles. For radial stacks these are the tightest and widest points around the circumference, and free float is spread evenly. This can be wider than RSS.

## Limits

- 1D and radial only: no 3D stacks, angular lever-arm effects, thermal growth or deflection.
- Bolted joints in a stack use one hole and fastener, not the tightest of the whole pattern, so pattern float is conservative.
- Worst case can be slightly conservative or miss a kink when a biased transition fit shares a size with a stack end face.
- ISO 286 covers grades 5 to 14 and letters d to h, js, k, m, n, p, r and s, up to 500 mm.
- ANSI B4.1 covers all 34 classes up to 19.69 in. Ten size cells had no legible source and give an error; `b41.ts` lists them.

## Table sources

These are published reproductions, not the standards themselves. Check a purchased copy before using a value for release.

| Table | Checked against | Coverage |
| --- | --- | --- |
| Metric threads, 6g | [ISO 965 tables](https://en.wikipedia.org/wiki/ISO_965) | Every coarse size, and all listed fine sizes |
| Inch threads, 2A | [ASME B1.1 tables](https://ns1.engineersedge.com/screw_threads_chart.htm) | Every size except #12 |
| Inch dowels | [ASME B18.8.2 tables](https://amesweb.info/Fasteners/Pins/Dowel-Pin-Sizes-Chart.aspx) | Sample sizes; one rule covers the rest |
| Metric dowels, m6 | [ISO 8734 tables](https://engineersedge.com/hardware/iso_metric_dowel_pins_13805.htm) and supplier listings | Sample sizes |
| Inch clearance holes | [ASME B18.2.8 minimums](https://mechanicalc.com/reference/fastener-size-tables) | Every listed size. Maximums use H12/H13/H14 and can differ by a few thousandths on large sizes |
| Metric clearance holes | [ISO 273 as IS 1821](https://law.resource.org/pub/in/bis/S01/is.1821.1987.pdf) | M1.6 to M30; the scan is only partly legible |
| ISO 286 | [Bearing supplier tables](https://simplybearings.co.uk/shop/Info-Pages-ISO-Limits/c4746_4779/index.html) | 18 classes from 3 to 40 mm. Larger sizes compared with an independent open-source data set |
| ANSI B4.1 | [RC3 table](https://www.metalabout.net/ansi-fit-calculator) and [1 in examples](https://mechcodex.com/reference/ansi-standard-fits) | RC3 in full, five classes at 1 in, and internal consistency for the rest |
