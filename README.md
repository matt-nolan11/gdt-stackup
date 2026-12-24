# gdt-stackup

Part-centric fits, bolt patterns and tolerance stacks to ASME Y14.5-2018, in metric and inch.

**Use it at [matt-nolan11.github.io/gdt-stackup](https://matt-nolan11.github.io/gdt-stackup/).** Build parts, features, bolt patterns, mates and stacks in the page, see results as you type, and export Excel and PDF reports. Projects stay on your device: they are kept in the browser, and you can save them as files. To check a stack, pick its two ends and the page proposes the paths between them.

New to it? The [in-app guide](https://matt-nolan11.github.io/gdt-stackup/#guide) covers every feature.

## Setup

Needs Node 22.18 or newer. TypeScript runs directly, so only the web page has a build step.

```sh
npm install
npm run check                                  # type check and tests
npm run gdt -- run examples/5-radial-stack.json
npm run gdt -- run examples/5-radial-stack.json --json
npm run gdt -- fasteners inch
npm run gdt -- sources
npm run gdt -- export examples/5-radial-stack.json report.xlsx   # or .pdf
npm run gdt -- paths examples/5-radial-stack.json rotor.tip housing.wall --radial
```

For the web page, use `npm run dev` while working and `npm run build` for the finished files. To publish it, make the repository public and set Settings > Pages > Source to GitHub Actions. Every push to `main` then deploys.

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
- **Names:** the `id` of each item is its name. Spaces are fine; `. : ~ / |` are not.
- **References:** features and patterns are written `part.feature`. To use a part more than once, list `instances` and refer to those ids instead.
- **Sizes:** `{min, max}`, `{nominal, upper, lower}` with signed deviations, `{nominal, class}` for ISO 286 (`H7`) or ANSI B4.1 (`RC4`), or `{clearanceFor, fit}` for a standard clearance hole.
- **B4.1 fits:** give the same class to both features. Holes get its hole limits and pins its shaft limits.
- **Fasteners:** `M6`, `M8x1`, `1/4-20`, `#10-32`, `DOWEL 6`, `DOWEL 1/4`, or your own under `fasteners`. Without a pitch you get the coarse thread.
- **Tapped holes:** set `projected: true` when the drawing has a projected tolerance zone. Without one, tilt is included and `engagement` and `thickness` are needed.
- **Pattern position:** use a `basic` dimension to locate a pattern. The bolted mate adds its position tolerance, so it is not counted twice.
- **Float:** `free` (default), `centered`, or `{"biased": 1}` / `{"biased": -1}`, which moves `b` in the plus or minus stack direction relative to `a`.

## How to read the results

- **The path drawing** follows the stack in order. Arrows are to scale; the dashed line marks the start, so the last step shows the gap. Tolerances are given as numbers because they would be too small to see.
- **Several paths** can join the same two features. That means the model says something twice, such as two contacts that cannot both touch or a redundant dimension. The page says which, and can turn a doubtful contact into a gap check.
- **Worst case** evaluates linked sizes together, so bonus tolerance and float are not counted twice.
- **RSS** treats each contributor as ±3σ and centered.
- **RSS with a safety factor** widens that range by 1.5, or by the stack's `rssFactor`. Neither RSS result extends past the worst case.
- **Monte Carlo** gives the 0.135 and 99.865 percentiles. For radial stacks these are the tightest and widest points around the circumference, and free float is spread evenly. This can be wider than RSS.

- **Excel reports** use live formulas for fits, bolt patterns, worst case and RSS. Monte Carlo is a stored result, and so is a worst case where contributors share a size.
- **Floating joints** let two parts share their clearance. Y14.5 applies H = F + T to each part, so the result says when a joint passes only by sharing. Set `checkEachPart` on the mate to fail those joints instead.

## Limits

- 1D and radial only: no 3D stacks, angular lever-arm effects, thermal growth or deflection.
- Bolted joints in a stack use one hole and fastener, not the tightest of the whole pattern, so pattern float is conservative.
- Worst case can be slightly conservative or miss a kink when a biased transition fit shares a size with a stack end face.
- ISO 286 covers grades 5 to 14 and letters d to h, js, k, m, n, p, r and s, up to 500 mm.
- ANSI B4.1 covers all 34 classes up to 19.69 in. Ten size cells had no legible source and give an error; `b41.ts` lists them.

## Sources

The app shows the same references behind its info icons, and both exported reports list the ones they used. All of them come from `packages/engine/src/sources.ts`; run `npm run readme` after editing it.

<!-- sources:start -->
These are published reproductions, not the standards themselves. Check a purchased copy before using a value for release.

| Standard | Used for | Sources | How it was checked |
| --- | --- | --- | --- |
| ISO 286-1, ISO 286-2 | Limits for metric classes such as H7 and g6, and the H12, H13 and H14 widths used for clearance holes | [Simply Bearings, ISO limits and fits](https://simplybearings.co.uk/shop/Info-Pages-ISO-Limits/c4746_4779/index.html)<br>[standards-mcp-server, open-source ISO 286 tables](https://github.com/ottonic/standards-mcp-server)<br>[Wikipedia, IT grade](https://en.wikipedia.org/wiki/IT_Grade) | 18 classes from 3 to 40 mm match the first page, except K6 at 6 to 10 mm: the page shows -6 for the lower limit, which conflicts with its own tolerance width, so -7 is used. IT grades 5 to 14 and shaft letters d to n match the open-source tables up to 500 mm. |
| ANSI B4.1-1967 | Limits for inch fit classes RC, LC, LT, LN and FN | [spec-bench-open, open-source B4.1 tables](https://github.com/JonathanS1212/spec-bench-open)<br>[Metalabout, RC3 table](https://www.metalabout.net/ansi-fit-calculator)<br>[MechCodex, limits at 1 in](https://mechcodex.com/reference/ansi-standard-fits)<br>[King Saud University, B4.1 table scan](https://faculty.ksu.edu.sa/sites/default/files/1_-_lt5_ansi_b4_1_fit.pdf) | Values come from the first source. RC3 matches a second table at every size, and RC3, RC5, RC6, RC8 and RC9 match at 1 in. Other classes passed consistency checks only. Ten size cells were not legible and give an error. |
| ISO 273 | Metric clearance hole diameters | [IS 1821:1987, identical to ISO 273](https://law.resource.org/pub/in/bis/S01/is.1821.1987.pdf)<br>[Albany County Fasteners, clearance hole chart](https://www.albanycountyfasteners.com/media/6b/b8/g0/1764944339/clearance-hole-chart.pdf) | M4 to M12 match the fastener chart. The scan of the standard is only partly legible, so other sizes are less certain. |
| ASME B18.2.8 | Inch clearance hole diameters | [MechaniCalc, fastener size tables](https://mechanicalc.com/reference/fastener-size-tables)<br>[J & E Supply, bolt clearance hole chart](https://www.jandesupply.com/reference-clearance-holes.php)<br>[Grokipedia, ASME B18.2.8 sample limits](https://grokipedia.com/page/ASME_B1828) | Every minimum matches the first table. Maximums are the minimum plus H12, H13 or H14; against the published samples they agree within 0.005 in. |
| ISO 965 | Metric thread major diameters, tolerance class 6g | [Wikipedia, ISO 965](https://en.wikipedia.org/wiki/ISO_965) | Every coarse size from M1.6 to M30 matches, as do the 11 fine sizes the page lists. |
| ASME B1.1 | Inch thread major diameters, class 2A | [Engineers Edge, external screw thread chart](https://ns1.engineersedge.com/screw_threads_chart.htm) | Every size matches except #12, which the page does not list. |
| ISO 8734 | Metric dowel pin diameters, tolerance class m6 | [Engineers Edge, ISO metric dowel pins](https://engineersedge.com/hardware/iso_metric_dowel_pins_13805.htm)<br>[McMaster-Carr, ISO 8734 dowel pins](https://www.mcmaster.com/products/dowel-pins/specifications-met~iso-8734/) | Most sizes match the first page. It shows +0.009 up to 3 mm and +0.021 at 16 mm; ISO 286 m6 gives +0.008 and +0.018, which are used here. The supplier also lists +0.008. |
| ASME B18.8.2 | Inch dowel pin diameters, standard series | [AmesWeb, dowel pin sizes chart](https://amesweb.info/Fasteners/Pins/Dowel-Pin-Sizes-Chart.aspx)<br>[Engineers Edge, machine dowel pins chart](https://engineersedge.com/hardware/machine_dowel_pins_chart_ansi_asme__13076.htm) | Five sample sizes match these pages. The same rule, nominal plus 0.0001 to 0.0003 in, is used for the rest. |
| ASME Y14.5, Appendix B | Floating and fixed fastener formulas, including tilt without a projected tolerance zone | [Dimensioning and Tolerancing Handbook, chapter 22](https://www-eng.lbl.gov/~matthewjohnson/Drafting%20&%20Design/METROLOGY/Dimensioning%20and%20Tolerancing%20Handbook/81314_22.pdf)<br>[Eng-Tips, fixed fastener formulas from B.4 and B.5](https://www.eng-tips.com/threads/fixed-fastner-equation-projected-vs-non-projected-tolerance-zone.453267/latest)<br>[Eng-Tips, floating formula applied to each part](https://www.eng-tips.com/threads/floating-fastener-positional-tolerance.365585) | The fixed formulas match the quoted appendix text. The appendix applies H = F + T to each part of a floating joint. This tool lets two parts share their clearance, and says so when a joint passes only because of that. The editions quoted are older than 2018. |
<!-- sources:end -->
