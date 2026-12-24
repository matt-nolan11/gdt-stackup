import { jsPDF } from 'jspdf';
import { autoTable, type RowInput } from 'jspdf-autotable';
import { SOURCE_NOTE, type ProjectResult, type StackResult } from '@gdt-stackup/engine';
import { day, digits, jointVerdict, refs, usedSources, verdict, type ReportOptions } from './common.ts';

const NAVY: [number, number, number] = [27, 44, 69], GOLD: [number, number, number] = [176, 132, 38], GREY: [number, number, number] = [95, 100, 110];
const GREEN: [number, number, number] = [28, 107, 58], RED: [number, number, number] = [179, 38, 30], M = 48;
/** The built-in PDF fonts cover Western European text only. */
const text = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014\u2212]/g, '-').replace(/[^\n\x20-\xff]/g, '?');

export function pdfReport(r: ProjectResult, options: ReportOptions = {}): Uint8Array {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' }), W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), ref = refs(r);
  const n = (v: number) => (v === 0 ? 0 : v).toFixed(digits(r));
  let y = M;
  const room = (h: number) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const line = (s: string, size = 9.5, color = GREY, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...color);
    for (const part of doc.splitTextToSize(text(s), W - 2 * M) as string[]) { room(size * 1.35); y += size; doc.text(part, M, y); y += size * 0.35; }
  };
  const heading = (s: string, keep = 90) => { y += 16; room(keep); line(s, 14, NAVY, true); y += 4; };
  const table = (head: string[], body: RowInput[], right: number[], widths: Record<number, number> = {}) => {
    const styles: Record<number, object> = {};
    for (const i of right) styles[i] = { halign: 'right' };
    for (const [i, w] of Object.entries(widths)) styles[+i] = { ...styles[+i], cellWidth: w };
    autoTable(doc, { startY: y, margin: { left: M, right: M, top: M, bottom: M }, head: [head], body, theme: 'plain', rowPageBreak: 'avoid', columnStyles: styles,
      styles: { fontSize: 8.5, cellPadding: { top: 3, bottom: 3, left: 4, right: 4 }, textColor: [35, 38, 45], lineColor: [215, 210, 195], lineWidth: { bottom: 0.5 } },
      headStyles: { textColor: NAVY, fontStyle: 'bold', lineColor: GOLD, lineWidth: { bottom: 1 } },
      didParseCell: (d) => {
        if (d.section === 'head' && right.includes(d.column.index)) d.cell.styles.halign = 'right';
        const v = d.cell.raw;
        if (v === 'PASS, SHARED') { d.cell.styles.textColor = GOLD; d.cell.styles.fontStyle = 'bold'; }
        if (v === 'PASS' || v === 'FAIL') { d.cell.styles.textColor = v === 'PASS' ? GREEN : RED; d.cell.styles.fontStyle = 'bold'; }
      } });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  };
  /** The four result ranges on one scale, with the limits marked. */
  const chart = (s: StackResult) => {
    const bars: [string, number, number, boolean | undefined][] = [['Worst case', s.worstCase.min, s.worstCase.max, s.worstCase.pass], ['RSS', s.rss.min, s.rss.max, s.rss.pass],
      [`RSS x ${s.rssFactored.factor}`, s.rssFactored.min, s.rssFactored.max, s.rssFactored.pass], ['Monte Carlo', s.monteCarlo.low, s.monteCarlo.high, undefined]];
    const lim = [s.limits?.min, s.limits?.max].filter((v) => v !== undefined), all = [...bars.flatMap((b) => [b[1], b[2]]), ...lim];
    const lo = Math.min(...all), hi = Math.max(...all), x0 = M + 76, x1 = W - M - 170, x = (v: number) => (hi > lo ? x0 + ((v - lo) / (hi - lo)) * (x1 - x0) : (x0 + x1) / 2);
    room(84); y += 8;
    const top = y;
    for (const [label, a, b, pass] of bars) {
      doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(35, 38, 45).text(label, M, y + 8);
      doc.setFillColor(...(label === 'Worst case' ? NAVY : GOLD)).rect(x(a), y + 2, Math.max(1, x(b) - x(a)), 7, 'F');
      doc.text(`${n(a)} to ${n(b)}`, x1 + 12, y + 8);
      if (pass !== undefined) doc.setFont('helvetica', 'bold').setTextColor(...(pass ? GREEN : RED)).text(verdict(pass), W - M, y + 8, { align: 'right' });
      y += 15;
    }
    doc.setDrawColor(...RED).setLineWidth(1).setLineDashPattern([3, 2], 0);
    for (const v of lim) doc.line(x(v), top - 2, x(v), y);
    doc.setLineDashPattern([], 0).setDrawColor(90).setLineWidth(0.5).line(x(s.mean), top - 2, x(s.mean), y);
    y += 4;
    line(`Thin line: mean ${n(s.mean)}.${lim.length ? ` Dashed: limit ${lim.map(n).join(' and ')}.` : ''} Monte Carlo: middle 99.73% of ${s.monteCarlo.samples} samples${s.monteCarlo.yield === undefined ? '' : `, ${(100 * s.monteCarlo.yield).toFixed(2)}% within limits`}.`, 8);
  };

  /** The stack in travel order. Arrows are to scale; tolerances are numbers, since they would be too small to see. */
  const chain = (s: StackResult) => {
    let at = 0;
    const rows = [...s.chain.map((c) => { const a = at; at += c.mean; return { label: c.label, a, b: at, note: c.kind === 'mate' && !c.contributors.length ? 'contact' : `${n(c.mean)}  +/-${n(c.plusMinus)}`, end: false }; }),
      { label: 'Result, mean', a: 0, b: s.mean, note: n(s.mean), end: true }];
    const all = rows.flatMap((q) => [q.a, q.b]), lo = Math.min(...all), hi = Math.max(...all), x0 = M + 170, x1 = W - M - 120, h = 15;
    const x = (v: number) => (hi > lo ? x0 + ((v - lo) / (hi - lo)) * (x1 - x0) : (x0 + x1) / 2);
    room(Math.min(rows.length * h + 20, H - 2 * M)); y += 4;
    rows.forEach((q, i) => {
      if (y + h > H - M) { doc.addPage(); y = M; }
      const mid = y + h / 2, a = x(q.a), b = x(q.b), color = q.end ? NAVY : GOLD, d = Math.sign(b - a) * 5;
      doc.setDrawColor(190, 185, 170).setLineWidth(0.5);
      doc.setLineDashPattern([1, 2], 0).line(x(0), i ? y : mid, x(0), q.end ? mid : y + h).setLineDashPattern([], 0);
      if (i) doc.line(q.end ? b : a, y, q.end ? b : a, mid);
      if (i < rows.length - 1) doc.line(b, mid, b, y + h);
      doc.setDrawColor(...color).setFillColor(...color).setLineWidth(1.5);
      if (Math.abs(b - a) < 6) { if (Math.abs(b - a) > 1) doc.line(a, mid, b, mid); doc.circle(b, mid, 1.8, 'F'); }
      else { doc.line(a, mid, b - d, mid); doc.triangle(b, mid, b - d, mid - 2.5, b - d, mid + 2.5, 'F'); }
      doc.setFont('helvetica', q.end ? 'bold' : 'normal').setFontSize(8.5).setTextColor(35, 38, 45).text((doc.splitTextToSize(text(q.label), x0 - M - 10) as string[])[0]!, M, mid + 3);
      doc.text(q.note, W - M, mid + 3, { align: 'right' });
      y += h;
    });
    y += 8;
  };

  line(r.name, 20, NAVY, true); line(`${r.standard}. Values in ${r.units}. ${day(options)}`);
  if (r.sources.length) line('Numbers in brackets refer to the sources at the end.');
  if (r.fits.length) {
    heading('Fits');
    table(['Fit', 'Hole or slot', 'Pin or tab', 'Min clearance', 'Max clearance', 'Type', 'Result'], r.fits.map((f) => [f.name,
      ...([[f.internalSize, f.internalLabel, f.internalSources], [f.externalSize, f.externalLabel, f.externalSources]] as const).map(([z, l, s]) => `${n(z.min)} to ${n(z.max)}${l ? `\n${l} ${ref(s)}` : ''}`),
      n(f.minClearance), n(f.maxClearance), f.type, verdict(f.pass)].map(text)), [3, 4]);
  }
  if (r.patterns.length) {
    heading(`Bolt patterns ${ref(['fastenerFormulas'])}`);
    table(['Joint', 'Fastener', 'Parts', 'Used', 'Available', 'Margin', 'Result'], r.patterns.flatMap((p) => p.pairs.map((q) => [`${p.name}\n${p.case}`, `${p.count} x ${p.fastener} ${ref(p.fastenerSources)}\nmax ${n(p.fastenerMax)}`,
      `${q.first}: ${n(q.firstHole)}, position ${n(q.firstTolerance)}${q.firstLabel ? `\n(${q.firstLabel} ${ref(q.firstSources)})` : ''}\n${q.second}: ${q.secondHole === undefined ? '' : `${n(q.secondHole)}, `}position ${n(q.secondTolerance)}${q.tiltFactor > 1 ? ` x ${q.tiltFactor.toFixed(3)} tilt` : ''}${q.secondLabel ? `\n(${q.secondLabel} ${ref(q.secondSources)})` : ''}`,
      n(q.used), n(q.available), n(q.margin), jointVerdict({ pass: q.pass, sharesClearance: p.sharesClearance && Math.min(...(q.ownMargins ?? [0])) < 0 })].map(text))), [3, 4, 5]);
    for (const p of r.patterns) for (const w of p.warnings) line(`${p.name}: ${w}.`, 8.5);
  }
  for (const s of r.stacks) {
    heading(`${s.name}, ${s.direction} stack`, 170);
    chart(s); y += 6; chain(s);
    table(['Contributor', 'Table size', 'Mean', '+/-', 'RSS share'], s.contributors.map((c) => [c.label, `${c.tableSizes.join(', ')} ${ref(c.sources)}`.trim(), n(c.mean), n(c.plusMinus), `${(100 * c.rssShare).toFixed(1)}%`].map(text)), [2, 3, 4]);
    for (const w of s.warnings) line(w, 8.5);
  }
  const used = usedSources(r);
  if (used.length) {
    heading('Sources'); line(SOURCE_NOTE); y += 6;
    used.forEach((s, i) => {
      room(60);
      line(`[${i + 1}] ${s.standard}`, 10, NAVY, true); line(`${s.provides}.`, 9, [35, 38, 45]); line(s.checked, 8.5);
      for (const l of s.links) { room(13); y += 9; doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(11, 87, 164); doc.textWithLink(text(l.label), M, y, { url: l.url }); y += 4; }
      y += 8;
    });
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) doc.setPage(p).setFont('helvetica', 'normal').setFontSize(8).setTextColor(...GREY).text(`${p} of ${pages}`, W - M, H - 24, { align: 'right' });
  doc.setProperties({ title: text(r.name) });
  return new Uint8Array(doc.output('arraybuffer'));
}
