import { h, svg } from './dom.ts';
import { sourceIcon } from './sources.ts';

type Kid = Node | string;
export type GuideId = 'start' | 'parts' | 'sizes' | 'patterns' | 'dimensions' | 'fits' | 'bolts' | 'contacts' | 'stacks' | 'results' | 'files' | 'limits' | 'terms';
const p = (...k: Kid[]) => h('p', {}, ...k), b = (t: string) => h('b', {}, t);
const list = (...rows: Kid[][]) => h('ul', {}, ...rows.map((r) => h('li', {}, ...r))), steps = (...rows: Kid[][]) => h('ol', {}, ...rows.map((r) => h('li', {}, ...r)));
const terms = (...rows: [string, string][]) => h('dl', { class: 'terms' }, ...rows.map(([t, d]) => h('div', {}, h('dt', {}, t), h('dd', {}, d))));
const go = (id: GuideId, text: string) => h('a', { href: `#guide-${id}` }, text);

/** Opens the guide at a section from anywhere in the app. */
export const openGuide = (id: GuideId): void => void document.dispatchEvent(new CustomEvent('guide', { detail: id }));
export const helpLink = (id: GuideId, about: string): HTMLElement => h('button', { type: 'button', class: 'help', 'aria-label': `Help with ${about}`, onclick: () => openGuide(id) }, 'Help');

const rect = (cls: string, x: number, y: number, width: number, height: number) => svg('rect', { class: cls, x, y, width, height });
const label = (x: number, y: number, t: string, anchor = 'middle') => svg('text', { x, y, 'text-anchor': anchor }, t);
/** Section through one bolt: two clearance holes, or a clearance hole over a tapped one. */
function joint(fixed: boolean): SVGElement {
  const top = [rect('plate', 10, 50, 62, 34), rect('plate', 128, 50, 62, 34)];
  const low = fixed ? [rect('plate two', 10, 84, 74, 40), rect('plate two', 116, 84, 74, 40)] : [rect('plate two', 10, 84, 62, 34), rect('plate two', 128, 84, 62, 34)];
  return svg('svg', { viewBox: '0 0 200 165', role: 'img', 'aria-label': fixed ? 'Fixed joint: clearance hole in the top part, tapped hole in the bottom part' : 'Floating joint: clearance holes in both parts, with a nut' },
    ...top, ...low, rect('bolt', 84, 46, 32, fixed ? 78 : 92), rect('bolt', 66, 30, 68, 16), fixed ? null : rect('bolt', 66, 118, 68, 16), label(100, 20, fixed ? 'Fixed' : 'Floating'), label(100, 156, fixed ? 'Threads hold the bolt in place' : 'The bolt can move in both holes'));
}
/** A cover that could rest on two faces at once. */
const twoContacts = () => svg('svg', { viewBox: '0 0 320 150', role: 'img', 'aria-label': 'A cover touching a housing rim on both sides, with a small gap above a bearing in the middle' },
  rect('plate two', 10, 60, 50, 80), rect('plate two', 260, 60, 50, 80), rect('plate two', 60, 120, 200, 20), rect('plate', 10, 34, 300, 26), rect('bolt', 110, 68, 100, 52),
  label(160, 22, 'Cover'), label(35, 105, 'Rim'), label(285, 105, 'Rim'), svg('text', { x: 160, y: 99, 'text-anchor': 'middle', class: 'on-gold' }, 'Bearing'), svg('path', { class: 'mark', d: 'M222 60v8M218 60h8M218 68h8' }), label(230, 80, 'gap', 'start'));

interface Section { id: GuideId; title: string; body: Kid[] }
const sections = (example: (n: number) => void): Section[] => {
  const open = (n: number, text: string) => h('button', { type: 'button', onclick: () => example(n) }, text);
  return [
    { id: 'start', title: 'Quick start', body: [
      p('Describe your parts, say how they go together, then check fits, bolted joints and gaps.'),
      steps([b('Start a project.'), ' Choose File, then New project. Pick millimeters or inches for the results.'],
        [b('Add your parts.'), ' For each one, add the holes, pins and faces that matter. You can skip everything else. See ', go('parts', 'Parts and features'), '.'],
        [b('Join them with mates.'), ' Use a fit for a pin in a hole, a bolted joint for a bolt pattern, and a face contact where two faces seat.'],
        [b('Add a stack'), ' for any gap or distance you care about. Pick its two ends and the tool finds the path between them. See ', go('stacks', 'Stacks'), '.'],
        [b('Open Results'), ' for the full picture, and export a report from the File menu.']),
      p('Seeing a finished one first helps. These replace what you have open, and Undo brings it back.'),
      h('div', { class: 'actions' }, open(2, 'Bolted cover'), open(3, 'Bearing stack'), open(4, 'Rotor clearance'), open(6, 'Mixed units')),
      p('Gold “Needed” notes mark empty fields. Unfinished items are left out of the results until they are complete, and everything else still calculates.')] },
    { id: 'parts', title: 'Parts and features', body: [
      p('A part is a list of features and the dimensions between them.'),
      terms(['Hole, pin', 'Round features. They have a size and an axis, so they work in linear and radial stacks.'], ['Slot, tab', 'Flat-sided features with a width.'], ['Flat face', 'A plane. It has no size, and is where parts touch and dimensions start and end.'], ['Datum letter', 'A note for your own reference. It does not change the math.'],
        ['Position tolerance', 'The diameter of the position zone. Choose how it applies: regardless of size, or at MMC or LMC, which adds bonus tolerance as the size moves away from that limit.']),
      p(b('Copies. '), 'If the assembly uses a part twice, such as a pair of bearings, add a copy instead of a second part. Both share one definition, and each varies on its own.'),
      p(b('Units. '), 'The project, each part and each single feature or dimension can use mm or inches. Changing units keeps the numbers as typed, so 10 mm becomes 10 in.')] },
    { id: 'sizes', title: 'Entering sizes', body: [
      terms(['Min and max', 'The two limits, such as 9.98 and 10.00.'], ['Plus and minus', 'A nominal with signed tolerances. For 20 with -0.007 and -0.020, enter the minus signs.'], ['Fit class', 'An ISO 286 class such as H7 or g6, or an ANSI B4.1 inch class such as RC4. For an inch class, give the hole and the pin the same class.'], ['Standard clearance hole', 'A close, normal or loose hole for a standard metric or inch screw.']),
      p('Fractions work: 1/4, 1 1/4 or 1-1/4. The limits appear under the fields as soon as the size is complete.'),
      p('An info icon ', h('span', { class: 'info sample', 'aria-hidden': 'true' }, 'i'), ' beside a value means it came from a published table. Open it to see where.')] },
    { id: 'patterns', title: 'Bolt patterns', body: [
      p('A pattern is a group of holes sharing one position callout. It is defined on a part, then used by a bolted joint.'),
      terms(['Clearance holes', 'Drilled larger than the bolt. Enter the thickness if the holes they mate with have no projected zone.'], ['Tapped holes, pressed dowels', 'These hold the fastener, so it cannot move sideways.'],
        ['Projected tolerance zone', 'Controls the axis where the fastener sticks out of the part. Without one, the fastener can lean, and the tool adds that lean using the engagement depth and the thickness of the other part.'],
        ['Lower segment', 'The tighter line of a composite position callout, controlling the holes relative to each other.'])] },
    { id: 'dimensions', title: 'Dimensions and axis controls', body: [
      p('Dimensions link features inside one part. Stacks travel along them, so add the ones on your drawing.'),
      p(b('Distance'), ' is a length between two features. Enter a negative number if it runs opposite to your plus direction. It can be toleranced by:'),
      terms(['Upper and lower', 'An ordinary plus and minus tolerance.'], ['Profile', 'A total zone width, shared equally on both sides.'], ['Position of a feature', "Uses that feature's own position tolerance."], ['Basic only', 'No tolerance here. Use it to locate a bolt pattern, because the bolted joint adds the position tolerance.']),
      p(b('Runout, position or play'), ' links two round features on one part. Radial stacks need these. Runout is the full indicator reading, and internal play is the total diametral looseness inside a bearing.'),
      p(b('Datum shift'), ' applies when the datum is called out at MMC and can move. Enter the size of the gauge boundary, such as the datum hole’s MMC size.')] },
    { id: 'fits', title: 'Fits', body: [
      p('A fit joins a hole with a pin, or a slot with a tab. It reports the least and most clearance. Negative clearance is interference.'),
      p('Set the least and most clearance you accept to get a pass or fail. For a press fit, use negative limits. If either feature has a position tolerance, the fit also checks that the two still assemble at their worst size and location together.')] },
    { id: 'bolts', title: 'Bolted joints', body: [
      p('A joint checks whether every bolt goes in, even when the holes are at their smallest and furthest out of place.', sourceIcon(['fastenerFormulas'], 'the fastener formulas') ?? ''),
      h('div', { class: 'figures' }, joint(false), joint(true)),
      list([b('Floating: '), 'clearance holes in every part. The tolerances of two parts must fit within the clearance of both holes.'], [b('Fixed: '), 'one part is tapped or holds a dowel. Both tolerances must fit within the one clearance hole.']),
      p(b('Margin'), ' is what is left over. Zero still passes.'),
      p(b('Passes by sharing clearance'), ' means one part needs more than its own hole gives and borrows from the other. The parts assemble, but that part would not pass alone. Turn on “Check each part alone” for parts that are reused, or gauged with fixed pins.'),
      p(b('Located by: '), 'choose “The bolts themselves” if nothing else lines the parts up. The lower segment of a composite callout then decides whether the bolts fit.')] },
    { id: 'contacts', title: 'Face contacts', body: [
      p('A contact says that two faces touch. Stacks cross from part to part there with nothing added.'),
      p('Add only the contacts that really seat. In this example the cover can rest on the rim or on the bearing, but tolerances rarely let it touch both.'),
      h('div', { class: 'figures wide' }, twoContacts()),
      p('Model the face that should seat. Then add a stack across the other pair of faces and require it to stay above zero. If worst case goes negative, the other face sometimes touches first.'),
      p('If you do add both, a stack that could use either one explains the conflict and offers to set up that check for you.')] },
    { id: 'stacks', title: 'Stacks', body: [
      p('A stack is the distance between two features, traced through dimensions and mates.'),
      list([b('Linear'), ' measures along a line. Every distance in the path must run along the same line.'], [b('Radial'), ' measures between round features that share an axis, such as a rotor inside a housing. It uses fits, bolted joints and axis controls.'],
        [b('Sign: '), 'the result is the end minus the start. If a gap comes out negative, swap the ends.'], [b('Measured at: '), 'choose the center or one side of a hole or pin. In a radial stack, choose its surface or its axis.']),
      p(b('More than one path. '), 'Usually there is just one. Several paths mean the model says the same thing twice: contacts that cannot all touch, extra dimensions on a part, or parts joined in two ways. The page tells you which, and lets you pick a path or fix the model.'),
      p(b('The drawing'), ' shows each step in order. Arrows are to scale, and the dashed line marks the start, so the last step shows the gap.'),
      p(b('Clearance in a stack. '), 'Fits and bolted joints let parts shift. “Free to float” allows any position and is the safe choice. Use “Centered” if the parts center themselves, or “Pushed” if a load always holds them to one side.')] },
    { id: 'results', title: 'Reading the results', body: [
      terms(['Worst case', 'Every tolerance at its most harmful limit at once. If this passes, every in-spec assembly passes.'], ['RSS', 'A statistical estimate for many varying parts. It assumes each tolerance is ±3σ and centered, so it is only as good as your process.'], ['RSS × 1.5', 'The same with a safety factor, for processes that drift. You can change the factor on each stack.'],
        ['Monte Carlo', '100,000 simulated assemblies. The bar covers the middle 99.73%, and the text gives the share within your limits. The same model always gives the same result.'], ['Share of RSS', 'How much each contributor matters. Tighten the largest first; halving a small one barely changes the total.']),
      p('Use worst case for safety, low volumes or few contributors. RSS and Monte Carlo suit longer stacks made in quantity by a controlled process.'),
      p('In a radial stack, Monte Carlo reports the tightest and widest points around the circle, so it can be wider than RSS.')] },
    { id: 'files', title: 'Saving and exporting', body: [
      list(['Your project saves itself in this browser as you work. Clearing browser data removes it, so save a project file to keep a copy or move to another device.'], [b('Excel'), ' has live formulas for fits, bolt patterns, worst case and RSS. Change a shaded cell and it recalculates. Monte Carlo is a stored result.'], [b('PDF'), ' has the results, stack drawings and sources, ready to share.'], ['Undo covers everything, including opening another project and deleting a part.']),
      p('On a keyboard, Ctrl or ⌘ with Z undoes, with Shift and Z redoes, and with S saves a project file.')] },
    { id: 'limits', title: 'What it does not do', body: [
      list(['No 3D stacks, and no effect from a tilted face acting over a distance.'], ['No thermal growth, bending or bolt preload.'], ['Form and orientation errors are assumed to be within the size or location tolerance, not added on top.'], ['Pattern float in a stack uses one bolt, not the tightest of the group, so it is slightly cautious.']),
      p('Table values come from published copies of the standards. Check a purchased copy before releasing a drawing.')] },
    { id: 'terms', title: 'Terms', body: [
      terms(['MMC', 'Maximum material condition: the smallest hole or the largest pin.'], ['LMC', 'Least material condition: the largest hole or the smallest pin.'], ['Bonus tolerance', 'Extra position tolerance gained as a feature moves away from the size limit named in its callout.'], ['Boundary margin', 'Room left between a hole and a pin once size and position errors are combined. Below zero, they can clash.'], ['Basic dimension', 'An exact target with no tolerance of its own.'], ['Runout', 'Indicator reading as a part turns. It counts as an offset of half the reading.'], ['Contributor', 'Anything that adds variation to a stack.'])] },
  ];
};

export function guideView(example: (n: number) => void): HTMLElement {
  const all = sections(example);
  return h('div', { class: 'guide' }, h('nav', { class: 'tree', 'aria-label': 'Guide sections' }, ...all.map((s) => h('a', { href: `#guide-${s.id}` }, s.title))),
    h('div', { class: 'guide-body' }, h('h1', {}, 'How to use this tool'), ...all.map((s) => h('section', { id: `guide-${s.id}`, tabindex: '-1' }, h('h2', {}, s.title), ...s.body))));
}
