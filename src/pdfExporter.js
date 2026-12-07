/**
 * PE 315 Combatives — Zero-Dependency Pure-JS Vector PDF 1.4 Exporter
 *
 * Generates official PE 315 GR 1 and GR 2 US Letter Landscape (11" x 8.5" = 792 x 612 pt)
 * scoresheets (2 bouts / 4 people per page) with exact BLUE vs GRAY matrices, blocked cells,
 * Grade Scale, GR 1 Hour of Power / GR 2 Courage + App of Tech & Rubric, and red ROE warning.
 *
 * Works 100% offline in browsers, Omarchy native app, GitHub Pages, and Node.js.
 */

const PDF_PAGE_W = 792; // 11.0 in * 72 pt/in (US Letter Landscape)
const PDF_PAGE_H = 612; // 8.5 in * 72 pt/in

function pdfSanitizeText(str) {
  return String(str ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00d7/g, 'x')
    .replace(/\u2022|\u00b7/g, '-')
    .replace(/[^\x20-\x7e]/g, ' ');
}

function pdfEsc(str) {
  return pdfSanitizeText(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function pdfHexRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)}`;
}

// Approximate Helvetica character width ratio for clean centering / right-align / fit
function pdfEstTextWidth(str, fontSize, isBold = false) {
  const s = pdfSanitizeText(str);
  let units = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ('ilI.,!|:;\' '.includes(c)) units += 0.28;
    else if ('fjrt()[]-'.includes(c)) units += 0.35;
    else if ('mwMW@'.includes(c)) units += 0.84;
    else if (c >= 'A' && c <= 'Z') units += 0.67;
    else if (c >= '0' && c <= '9') units += 0.56;
    else units += 0.53;
  }
  return units * fontSize * (isBold ? 1.05 : 1.0);
}

function createPdfPageCanvas() {
  const ops = [];
  const py = (yTop) => (PDF_PAGE_H - yTop).toFixed(2);
  const f = (n) => Number(n).toFixed(2);

  return {
    rect(x, yTop, w, h, fillHex = null, strokeHex = null, lineWidth = 0.75) {
      if (!fillHex && !strokeHex) return;
      ops.push('q');
      if (fillHex) ops.push(`${pdfHexRgb(fillHex)} rg`);
      if (strokeHex) {
        ops.push(`${pdfHexRgb(strokeHex)} RG`);
        ops.push(`${f(lineWidth)} w`);
      }
      ops.push(`${f(x)} ${py(yTop + h)} ${f(w)} ${f(h)} re`);
      if (fillHex && strokeHex) ops.push('B');
      else if (fillHex) ops.push('f');
      else ops.push('S');
      ops.push('Q');
    },

    line(x1, y1, x2, y2, strokeHex = '#000000', lineWidth = 0.75) {
      ops.push(`q ${pdfHexRgb(strokeHex)} RG ${f(lineWidth)} w ${f(x1)} ${py(y1)} m ${f(x2)} ${py(y2)} l S Q`);
    },

    polyline(points, strokeHex = '#0f172a', lineWidth = 0.9) {
      if (!Array.isArray(points) || points.length === 0) return;
      ops.push(`q 1 J 1 j ${pdfHexRgb(strokeHex)} RG ${f(lineWidth)} w`);
      if (points.length === 1) {
        const [x, y] = points[0];
        ops.push(`${f(x)} ${py(y)} m ${f(x + 0.4)} ${py(y + 0.4)} l S`);
      } else {
        ops.push(`${f(points[0][0])} ${py(points[0][1])} m`);
        for (let i = 1; i < points.length; i++) {
          ops.push(`${f(points[i][0])} ${py(points[i][1])} l`);
        }
        ops.push('S');
      }
      ops.push('Q');
    },

    ellipse(cx, cyTop, rx, ry, strokeHex = '#000000', fillHex = null, lineWidth = 1.1) {
      const k = 0.55228475;
      const cy = PDF_PAGE_H - cyTop;
      const ox = rx * k;
      const oy = ry * k;
      ops.push('q');
      if (fillHex) ops.push(`${pdfHexRgb(fillHex)} rg`);
      if (strokeHex) ops.push(`${pdfHexRgb(strokeHex)} RG ${f(lineWidth)} w`);
      ops.push(`${f(cx + rx)} ${f(cy)} m`);
      ops.push(`${f(cx + rx)} ${f(cy + oy)} ${f(cx + ox)} ${f(cy + ry)} ${f(cx)} ${f(cy + ry)} c`);
      ops.push(`${f(cx - ox)} ${f(cy + ry)} ${f(cx - rx)} ${f(cy + oy)} ${f(cx - rx)} ${f(cy)} c`);
      ops.push(`${f(cx - rx)} ${f(cy - oy)} ${f(cx - ox)} ${f(cy - ry)} ${f(cx)} ${f(cy - ry)} c`);
      ops.push(`${f(cx + ox)} ${f(cy - ry)} ${f(cx + rx)} ${f(cy - oy)} ${f(cx + rx)} ${f(cy)} c`);
      ops.push(fillHex && strokeHex ? 'B' : fillHex ? 'f' : 'S');
      ops.push('Q');
    },

    text(str, x, yBaselineTop, opts = {}) {
      const s = pdfSanitizeText(str);
      if (!s) return;
      const font = opts.font || 'F1'; // F1=Reg, F2=Bold, F3=Italic, F4=BoldItalic
      const isBold = font === 'F2' || font === 'F4';
      let size = opts.size || 9;
      if (opts.maxWidth) {
        let est = pdfEstTextWidth(s, size, isBold);
        while (est > opts.maxWidth && size > 5.5) {
          size -= 0.4;
          est = pdfEstTextWidth(s, size, isBold);
        }
      }
      const w = pdfEstTextWidth(s, size, isBold);
      let tx = x;
      if (opts.align === 'center') tx = x - w / 2;
      else if (opts.align === 'right') tx = x - w;

      const color = opts.color || '#000000';
      ops.push('q');
      ops.push(`${pdfHexRgb(color)} rg`);
      ops.push(`BT /${font} ${f(size)} Tf 1 0 0 1 ${f(tx)} ${py(yBaselineTop)} Tm (${pdfEsc(s)}) Tj ET`);
      if (opts.underline) {
        ops.push(`${pdfHexRgb(color)} RG 0.55 w ${f(tx)} ${py(yBaselineTop + 1.3)} m ${f(tx + w)} ${py(yBaselineTop + 1.3)} l S`);
      }
      ops.push('Q');
    },

    rotatedText90CCW(str, cx, cyTop, opts = {}) {
      const s = pdfSanitizeText(str);
      if (!s) return;
      const font = opts.font || 'F2';
      const size = opts.size || 19;
      const isBold = font === 'F2' || font === 'F4';
      const w = pdfEstTextWidth(s, size, isBold);
      const color = opts.color || '#000000';
      // 90 deg CCW rotation matrix: [0 1 -1 0 tx ty]
      const tx = cx + size * 0.34;
      const ty = PDF_PAGE_H - cyTop - w / 2;
      ops.push('q');
      ops.push(`${pdfHexRgb(color)} rg`);
      ops.push(`BT /${font} ${f(size)} Tf 0 1 -1 0 ${f(tx)} ${f(ty)} Tm (${pdfEsc(s)}) Tj ET`);
      ops.push('Q');
    },

    toStream() {
      return ops.join('\n') + '\n';
    },
  };
}

const PDF_QUAL_DIMS = [
  { key: 'basePosture',       label: '1. Base & Posture' },
  { key: 'handFighting',      label: '2. Hand-Fight & Control' },
  { key: 'anglesTransitions', label: '3. Angles & Transitions' },
  { key: 'submissionThreat',  label: '4. Sub Threat & Defense' },
  { key: 'couragePace',       label: '5. Courage & Pace' },
];

const PDF_TIER_PTS = {
  'A': 16, 'A-': 15, 'B+': 14, 'B': 13.5, 'B-': 13,
  'C+': 12, 'C': 11.5, 'C-': 11, 'D': 9.5, 'F': 4, '0': 0,
};

function drawPe315FighterTablePdf(cv, x0, y0, totalW, rowHeights, fighter, side, isGr2, gr1ScoreVal, doubleNote, showAbility, filledData = null) {
  const palette = side === 'BLUE'
    ? { hdrLbl: '#1f4e79', tint: '#d9e2f3', banner: '#1f4e79', mid: '#9bc2e6', strip: '#e8f1fb', accent: '#1d4ed8' }
    : { hdrLbl: '#111827', tint: '#d4d4d8', banner: '#404040', mid: '#bfbfbf', strip: '#ececec', accent: '#334155' };

  const colPcts = [0.155, 0.115, 0.115, 0.115, 0.125, 0.190, 0.185];
  const colW = colPcts.map((p) => totalW * p);
  const colX = [];
  let acc = x0;
  for (let i = 0; i < colW.length; i++) {
    colX.push(acc);
    acc += colW[i];
  }

  const rowY = [];
  let ry = y0;
  for (let i = 0; i < rowHeights.length; i++) {
    rowY.push(ry);
    ry += rowHeights[i];
  }

  const cellBox = (cStart, cSpan, rStart, rSpan, fillHex = null) => {
    let w = 0;
    for (let c = cStart; c < cStart + cSpan; c++) w += colW[c];
    let h = 0;
    for (let r = rStart; r < rStart + rSpan; r++) h += rowHeights[r];
    cv.rect(colX[cStart], rowY[rStart], w, h, fillHex, '#000000', 0.6);
    return { x: colX[cStart], y: rowY[rStart], w, h, cx: colX[cStart] + w / 2, cy: rowY[rStart] + h / 2 };
  };

  const nameStr = fighter ? fighter.name : '';
  const wtStr = fighter ? (Number.isInteger(Number(fighter.weight)) ? String(Number(fighter.weight)) : Number(fighter.weight).toFixed(1)) : '';
  const isM = fighter && fighter.sex === 'M';
  const isF = fighter && fighter.sex === 'F';

  const hasFilled = Boolean(filledData && filledData.hasData);
  const rubric = (filledData && filledData.rubric) || null;

  // Row 0: Fighter Header (Name | M/F | Wt + GR1/Skill | TOTAL | GRADE)
  const bName = cellBox(0, 3, 0, 1);
  cv.text(`Name (${side})`, bName.x + 3, bName.y + 7.5, { font: 'F2', size: 6.4, color: palette.hdrLbl });
  if (nameStr) {
    cv.text(nameStr, bName.x + 3, bName.y + 19.5, { font: 'F2', size: 9.8, color: '#000000', maxWidth: bName.w - 6 });
  }

  const bSex = cellBox(3, 1, 0, 1);
  if (isM) cv.ellipse(bSex.cx, bSex.y + bSex.h * 0.30, 7.5, 5.0, '#000000', '#f1f5f9', 1.0);
  if (isF) cv.ellipse(bSex.cx, bSex.y + bSex.h * 0.72, 7.5, 5.0, '#000000', '#f1f5f9', 1.0);
  cv.text('M', bSex.cx, bSex.y + bSex.h * 0.30 + 2.6, { font: 'F2', size: 7.4, color: palette.hdrLbl, align: 'center' });
  cv.text('F', bSex.cx, bSex.y + bSex.h * 0.72 + 2.6, { font: 'F2', size: 7.4, color: palette.hdrLbl, align: 'center' });

  const bWt = cellBox(4, 1, 0, 1);
  if (isGr2) {
    cv.text(wtStr ? `${wtStr} lb` : 'Wt', bWt.cx, bWt.y + 8.5, { font: 'F2', size: 6.6, color: palette.hdrLbl, align: 'center', maxWidth: bWt.w - 3 });
    const gr1Lbl = (gr1ScoreVal !== null && gr1ScoreVal !== undefined && gr1ScoreVal !== '') ? `GR1: ${gr1ScoreVal}` : 'GR1: __';
    cv.text(gr1Lbl, bWt.cx, bWt.y + 19.5, { font: 'F2', size: 6.8, color: '#0f172a', align: 'center', maxWidth: bWt.w - 3 });
  } else {
    cv.text('Weight', bWt.cx, bWt.y + 7.5, { font: 'F2', size: 6.2, color: palette.hdrLbl, align: 'center' });
    if (wtStr) {
      const wtDisp = fighter && showAbility ? `${wtStr} (${Number(fighter.ability).toFixed(1)})` : wtStr;
      cv.text(wtDisp, bWt.cx, bWt.y + 19.5, { font: 'F2', size: 8.2, color: '#000000', align: 'center', maxWidth: bWt.w - 3 });
    }
  }

  const bTot = cellBox(5, 1, 0, 1, palette.strip);
  cv.text('TOTAL (0-100)', bTot.cx, bTot.y + 7.5, { font: 'F2', size: 6.0, color: palette.hdrLbl, align: 'center' });
  if (hasFilled && filledData.total !== null && filledData.total !== undefined) {
    cv.text(String(filledData.total), bTot.cx, bTot.y + 20.0, { font: 'F2', size: 11.2, color: '#000000', align: 'center' });
  }

  const bGrd = cellBox(6, 1, 0, 1, palette.strip);
  cv.text('GRADE', bGrd.cx, bGrd.y + 7.5, { font: 'F2', size: 6.2, color: palette.hdrLbl, align: 'center' });
  if (hasFilled && filledData.grade && filledData.grade !== '-') {
    cv.text(String(filledData.grade), bGrd.cx, bGrd.y + 20.0, { font: 'F2', size: 11.2, color: palette.accent, align: 'center' });
  }

  // Row 1: Quantitative Section Banner
  const r1Left = cellBox(0, 5, 1, 1, palette.banner);
  cv.text('QUANTITATIVE (MAX 20 PTS):   / = 5 pts    + = 10 pts', r1Left.cx, r1Left.cy + 2.5, { font: 'F2', size: 6.8, color: '#ffffff', align: 'center', maxWidth: r1Left.w - 4 });
  const r1Right = cellBox(5, 2, 1, 1, palette.mid);
  const quantStr = hasFilled && filledData.quant !== null && filledData.quant !== undefined
    ? `Quant (20): ${filledData.quant} / 20`
    : 'Quant (20): ____ / 20';
  cv.text(quantStr, r1Right.cx, r1Right.cy + 2.5, { font: 'F2', size: 7.0, color: '#000000', align: 'center' });

  // Row 2: Quantitative Column Subheaders
  const r2Headers = ['SUBS', 'Guard', 'Side Mt', 'Front Mt', 'Knee/Rear', 'ADVANCEMENT', 'POSITION'];
  r2Headers.forEach((lbl, idx) => {
    const box = cellBox(idx, 1, 2, 1, idx === 0 ? palette.strip : palette.mid);
    cv.text(lbl, box.cx, box.cy + 2.4, { font: 'F2', size: 6.4, align: 'center', maxWidth: box.w - 3 });
  });

  // Rows 3..6: 4x4 Submissions + 4 Advancements + 4 Positions
  const subRows = [
    { key: 'armbar',    label: 'Armbar',    advKey: 'sweep',     advLbl: 'Sweep',     posKey: 'sideMt',   posLbl: 'Side Mt' },
    { key: 'americana', label: 'Americana', advKey: 'pass',      advLbl: 'Pass',      posKey: 'kneeMt',   posLbl: 'Knee Mt' },
    { key: 'kimura',    label: 'Kimura',    advKey: 'escapeRev', advLbl: 'Esc/Rev',   posKey: 'frontMt',  posLbl: 'Front Mt' },
    { key: 'choke',     label: 'Choke',     advKey: 'takeBack',  advLbl: 'Take Back', posKey: 'rearFig4', posLbl: 'Rear/Fig4' },
  ];
  const subColKeys = ['guard', 'sideMt', 'frontMt', 'kneeRear'];

  subRows.forEach((sr, offset) => {
    const rIdx = 3 + offset;
    const leftBox = cellBox(0, 1, rIdx, 1, palette.strip);
    cv.text(sr.label, leftBox.cx, leftBox.cy + 2.4, { font: 'F2', size: 6.8, align: 'center', maxWidth: leftBox.w - 3 });

    for (let c = 0; c < 4; c++) {
      const cBox = cellBox(1 + c, 1, rIdx, 1, '#ffffff');
      const val = rubric && rubric.quant && rubric.quant.submissions ? rubric.quant.submissions[`${sr.key}_${subColKeys[c]}`] : '';
      if (hasFilled && val) {
        const hasPlus = String(val).includes('+');
        cv.text(val, cBox.cx, cBox.cy + (hasPlus ? 3.8 : 2.8), { font: 'F2', size: hasPlus ? 11.8 : 8.5, color: palette.accent, align: 'center', maxWidth: cBox.w - 3 });
      }
    }

    // Col 5: Advancement label + tally box
    const advBox = cellBox(5, 1, rIdx, 1, '#ffffff');
    const advSplit = advBox.x + advBox.w * 0.62;
    cv.rect(advBox.x, advBox.y, advBox.w * 0.62, advBox.h, palette.strip, '#000000', 0.45);
    cv.text(sr.advLbl, advBox.x + 2.5, advBox.cy + 2.4, { font: 'F2', size: 6.4, maxWidth: advBox.w * 0.58 });
    const advVal = rubric && rubric.quant && rubric.quant.advancements ? rubric.quant.advancements[sr.advKey] : '';
    if (hasFilled && advVal) {
      cv.text(advVal, advSplit + (advBox.w * 0.38) / 2, advBox.cy + 2.8, { font: 'F2', size: 8.2, color: palette.accent, align: 'center' });
    }

    // Col 6: Position label + tally box
    const posBox = cellBox(6, 1, rIdx, 1, '#ffffff');
    const posSplit = posBox.x + posBox.w * 0.62;
    cv.rect(posBox.x, posBox.y, posBox.w * 0.62, posBox.h, palette.strip, '#000000', 0.45);
    cv.text(sr.posLbl, posBox.x + 2.5, posBox.cy + 2.4, { font: 'F2', size: 6.4, maxWidth: posBox.w * 0.58 });
    const posVal = rubric && rubric.quant && rubric.quant.positions ? rubric.quant.positions[sr.posKey] : '';
    if (hasFilled && posVal) {
      cv.text(posVal, posSplit + (posBox.w * 0.38) / 2, posBox.cy + 2.8, { font: 'F2', size: 8.2, color: palette.accent, align: 'center' });
    }
  });

  // Row 7: Qualitative Section Banner
  const r7Left = cellBox(0, 5, 7, 1, palette.banner);
  cv.text('QUALITATIVE RUBRIC (MAX 80 PTS — 5 x 16 pts +/-)', r7Left.cx, r7Left.cy + 2.5, { font: 'F2', size: 6.7, color: '#ffffff', align: 'center', maxWidth: r7Left.w - 4 });
  const r7Tier = cellBox(5, 1, 7, 1, palette.mid);
  cv.text('Tier (+/-)', r7Tier.cx, r7Tier.cy + 2.5, { font: 'F2', size: 6.6, align: 'center' });
  const r7Pts = cellBox(6, 1, 7, 1, palette.mid);
  const qualStr = hasFilled && filledData.qual !== null && filledData.qual !== undefined
    ? `Qual: ${filledData.qual}/80`
    : 'Qual (80)';
  cv.text(qualStr, r7Pts.cx, r7Pts.cy + 2.5, { font: 'F2', size: 6.6, align: 'center' });

  // Rows 8..12: 5 Qualitative Dimensions
  PDF_QUAL_DIMS.forEach((dim, idx) => {
    const rIdx = 8 + idx;
    const dBox = cellBox(0, 5, rIdx, 1, idx % 2 === 1 ? '#f8fafc' : '#ffffff');
    cv.text(dim.label, dBox.x + 3.5, dBox.cy + 2.4, { font: 'F2', size: 6.9, color: '#0f172a', maxWidth: dBox.w - 6 });

    const tBox = cellBox(5, 1, rIdx, 1, '#ffffff');
    const pBox = cellBox(6, 1, rIdx, 1, '#ffffff');
    const tierCode = rubric && rubric.qual ? rubric.qual[dim.key] : '';
    if (hasFilled && tierCode) {
      cv.text(tierCode, tBox.cx, tBox.cy + 2.6, { font: 'F2', size: 8.0, color: palette.accent, align: 'center' });
      const pts = PDF_TIER_PTS[tierCode];
      if (pts !== undefined) {
        cv.text(`${pts} / 16`, pBox.cx, pBox.cy + 2.5, { font: 'F2', size: 7.2, color: '#0f172a', align: 'center' });
      }
    } else {
      cv.text('/ 16', pBox.x + pBox.w - 4, pBox.cy + 2.4, { font: 'F1', size: 6.4, color: '#64748b', align: 'right' });
    }
  });

  // Row 13: ROE / Safety / Bearing Deduction
  const r13Left = cellBox(0, 5, 13, 1, '#fef2f2');
  cv.text('ROE / Safety / Bearing Deduction (0 or negative):', r13Left.x + 3.5, r13Left.cy + 2.4, { font: 'F2', size: 6.6, color: '#991b1b', maxWidth: r13Left.w - 6 });
  const r13Lbl = cellBox(5, 1, 13, 1, '#fee2e2');
  cv.text('ROE Adj', r13Lbl.cx, r13Lbl.cy + 2.4, { font: 'F2', size: 6.6, color: '#991b1b', align: 'center' });
  const r13Val = cellBox(6, 1, 13, 1, '#ffffff');
  if (hasFilled && filledData.roeAdj !== undefined && filledData.roeAdj !== null) {
    cv.text(String(filledData.roeAdj), r13Val.cx, r13Val.cy + 2.6, { font: 'F2', size: 7.8, color: Number(filledData.roeAdj) < 0 ? '#dc2626' : '#0f172a', align: 'center' });
  } else {
    cv.text('0', r13Val.cx, r13Val.cy + 2.4, { font: 'F1', size: 6.6, color: '#94a3b8', align: 'center' });
  }

  // Row 14: Sustain / Improve Comments + Double/Guest notes
  const bCom = cellBox(0, 7, 14, 1, '#ffffff');
  cv.text('Sustain / Improve Comments:', bCom.x + 3.5, bCom.y + 8.5, { font: 'F2', size: 6.7, underline: true });
  let nextLineY = bCom.y + 18.5;
  if (doubleNote) {
    cv.text(doubleNote, bCom.x + 3.5, nextLineY, { font: 'F2', size: 6.3, color: '#b91c1c', maxWidth: bCom.w - 7 });
    nextLineY += 10;
  }
  const commentTxt = hasFilled && rubric && rubric.comments ? rubric.comments.trim() : '';
  if (commentTxt) {
    const rawLines = commentTxt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const maxLines = doubleNote ? 1 : 2;
    const renderLines = rawLines.length > 1
      ? rawLines.slice(0, maxLines)
      : (commentTxt.length > 78 && maxLines === 2
          ? [commentTxt.slice(0, 78).trim(), commentTxt.slice(78).trim()]
          : [commentTxt]);
    renderLines.forEach((ln) => {
      cv.text(ln, bCom.x + 3.5, nextLineY, { font: 'F1', size: 6.5, color: '#0f172a', maxWidth: bCom.w - 7 });
      nextLineY += 9.5;
    });
  }
  const inkStrokes = hasFilled && rubric && Array.isArray(rubric.notesStrokes) ? rubric.notesStrokes : [];
  if (inkStrokes.length > 0) {
    const padX = bCom.x + 4;
    const padY = Math.max(bCom.y + 11, nextLineY - 5);
    const padW = bCom.w - 8;
    const padH = Math.max(14, (bCom.y + bCom.h - 2) - padY);
    const colorMap = { ink: '#0f172a', blue: '#1d4ed8', red: '#dc2626' };
    inkStrokes.forEach((st) => {
      if (!st || !Array.isArray(st.pts) || st.pts.length === 0) return;
      const mapped = st.pts.map(([nx, ny]) => [padX + nx * padW, padY + ny * padH]);
      cv.polyline(mapped, colorMap[st.color] || '#0f172a', 0.85);
    });
  }
}

function drawGradeScalePdf(cv, x, y, w, blockH) {
  const rows = [
    ['93-100', 'A'], ['90-92', 'A-'], ['87-89', 'B+'], ['83-86', 'B'], ['80-82', 'B-'],
    ['77-79', 'C+'], ['73-76', 'C'], ['70-72', 'C-'], ['60-69', 'D'], ['0-59', 'F'],
  ];
  const hdrH = 15;
  const rowH = 13.5;
  const scaleH = hdrH + rows.length * rowH; // 150 pt
  cv.rect(x, y, w, scaleH, '#f5f0dc', '#000000', 1.0);
  cv.line(x, y + hdrH, x + w, y + hdrH, '#000000', 1.0);
  cv.text('Grade Scale', x + w / 2, y + hdrH * 0.70, { font: 'F2', size: 7.0, align: 'center' });

  const splitX = x + w * 0.62;
  rows.forEach(([range, grade], i) => {
    const ry = y + hdrH + i * rowH;
    if (i > 0) cv.line(x, ry, x + w, ry, '#000000', 0.55);
    cv.line(splitX, ry, splitX, ry + rowH, '#000000', 0.55);
    cv.text(range, splitX - 2, ry + rowH * 0.72, { font: 'F1', size: 6.7, align: 'right' });
    cv.text(grade, splitX + 2.5, ry + rowH * 0.72, { font: 'F2', size: 6.9, align: 'left' });
  });

  // 80/20 Rubric Tier Points Reference Key below Grade Scale
  const keyY = y + scaleH + 6;
  const keyH = Math.max(70, blockH - scaleH - 6);
  cv.rect(x, keyY, w, keyH, '#f8fafc', '#000000', 0.9);
  cv.rect(x, keyY, w, 13, '#1e293b', '#000000', 0.7);
  cv.text('80/20 KEY', x + w / 2, keyY + 9.2, { font: 'F2', size: 6.6, color: '#ffffff', align: 'center' });
  const keyLines = [
    'Quant: 20 max',
    '/ = 5   + = 10',
    'Qual: 5 x 16',
    'A=16   A-=15',
    'B+=14  B=13.5',
    'B-=13  C+=12',
    'C=11.5 C-=11',
    'D=9.5  F=4',
  ];
  keyLines.forEach((line, idx) => {
    cv.text(line, x + w / 2, keyY + 22 + idx * 9.5, { font: idx < 3 ? 'F2' : 'F1', size: 6.0, color: '#0f172a', align: 'center', maxWidth: w - 4 });
  });
}

function drawBoutBlockPdf(cv, x, y, totalW, matchup, grLabel, isGr2, gr1Scores, showAbility, boutScoreEntry = null) {
  const railW = 26;
  const gap = 5;
  const scaleW = 58;
  const vsW = 15;
  const mainW = totalW - railW - gap - scaleW;
  const sideW = (mainW - vsW) / 2;

  // 15 rows summing to 252 pt
  const rowHeights = [24, 13, 12, 13.5, 13.5, 13.5, 13.5, 13, 15.8, 15.8, 15.8, 15.8, 15.8, 14.5, 42.5];
  const blockH = rowHeights.reduce((a, b) => a + b, 0);

  // Left rail: FIGHT # box + vertical rotated GR label
  const fightBoxH = 44;
  cv.rect(x, y, railW, fightBoxH, '#ffffff', '#000000', 1.0);
  cv.text('FIGHT', x + railW / 2, y + 10.5, { font: 'F2', size: 6.8, align: 'center' });
  cv.text('#', x + railW / 2, y + 18, { font: 'F2', size: 6.8, align: 'center' });
  if (matchup && matchup.matchNumber !== undefined) {
    cv.text(String(matchup.matchNumber), x + railW / 2, y + 36, { font: 'F2', size: 14, align: 'center' });
  }
  cv.rotatedText90CCW(grLabel, x + railW / 2, y + fightBoxH + (blockH - fightBoxH) / 2, { font: 'F2', size: 18 });

  // Main bordered bout grid (BLUE | VS | GRAY)
  const gridX = x + railW;
  const fighterA = matchup ? matchup.fighterA : null;
  const fighterB = matchup ? matchup.fighterB : null;
  const scA = isGr2 && fighterA && gr1Scores ? gr1Scores[fighterA.id] : null;
  const scB = isGr2 && fighterB && gr1Scores ? gr1Scores[fighterB.id] : null;
  let noteA = '';
  let noteB = '';
  const buildNote = (fighter, isDouble) => {
    const parts = [];
    if (isDouble) parts.push(`2x FIGHT (${matchup.doubleSlot === 'first' ? 'FIRST BOUT' : 'LAST BOUT'}) - Keeps highest score`);
    if (fighter && fighter.crossSectionGuest) {
      parts.push(`CROSS-SECTION GUEST${fighter.guestSection ? ` (Home Sec: ${fighter.guestSection})` : ''}`);
    }
    return parts.join(' | ');
  };
  if (matchup) {
    noteA = buildNote(fighterA, Boolean(matchup.doubleFighterId && fighterA && fighterA.id === matchup.doubleFighterId));
    noteB = buildNote(fighterB, Boolean(matchup.doubleFighterId && fighterB && fighterB.id === matchup.doubleFighterId));
  }

  const extractSideFilled = (entry, suffix) => {
    if (!entry) return null;
    const total = entry[`score${suffix}`];
    const quant = entry[`quant${suffix}`];
    const qual = entry[`qual${suffix}`];
    const roeAdj = entry[`roe${suffix}`];
    const grade = entry[`grade${suffix}`];
    const rubric = entry[`rubric${suffix}`] || null;
    const hasData = (total !== null && total !== undefined && total !== '') || Boolean(rubric);
    if (!hasData) return null;
    return { hasData: true, total, quant, qual, roeAdj: roeAdj ?? 0, grade, rubric };
  };

  const filledA = extractSideFilled(boutScoreEntry, 'A');
  const filledB = extractSideFilled(boutScoreEntry, 'B');

  drawPe315FighterTablePdf(cv, gridX, y, sideW, rowHeights, fighterA, 'BLUE', isGr2, scA, noteA, showAbility, filledA);

  // Center black VS bar
  const vsX = gridX + sideW;
  cv.rect(vsX, y, vsW, blockH, '#000000', '#000000', 0.8);
  cv.text('VS', vsX + vsW / 2, y + 18, { font: 'F2', size: 9.5, color: '#ffffff', align: 'center' });

  drawPe315FighterTablePdf(cv, vsX + vsW, y, sideW, rowHeights, fighterB, 'GRAY', isGr2, scB, noteB, showAbility, filledB);

  // Outer heavy border on main grid
  cv.rect(gridX, y, mainW, blockH, null, '#000000', 1.2);

  // Right-hand Grade Scale + 80/20 Key table
  const scaleX = gridX + mainW + gap;
  drawGradeScalePdf(cv, scaleX, y, scaleW, blockH);

  return blockH;
}

function assemblePdf14(pageStreams) {
  const enc = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushStr = (s) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };

  const nPages = pageStreams.length;
  const totalObjs = 6 + nPages * 2;
  const offsets = new Array(totalObjs + 1).fill(0);

  const writeObj = (num, body) => {
    offsets[num] = offset;
    pushStr(`${num} 0 obj\n${body}\nendobj\n`);
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>');

  const kids = [];
  for (let i = 0; i < nPages; i++) kids.push(`${7 + i * 2} 0 R`);
  writeObj(2, `<< /Type /Pages /Kids [ ${kids.join(' ')} ] /Count ${nPages} >>`);

  writeObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  writeObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  writeObj(5, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  writeObj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-BoldOblique /Encoding /WinAnsiEncoding >>');

  for (let i = 0; i < nPages; i++) {
    const pageObj = 7 + i * 2;
    const streamObj = 8 + i * 2;
    const streamStr = pageStreams[i];
    const streamLen = enc.encode(streamStr).length;

    writeObj(
      pageObj,
      `<< /Type /Page /Parent 2 0 R /MediaBox [ 0 0 ${PDF_PAGE_W} ${PDF_PAGE_H} ] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${streamObj} 0 R >>`
    );
    writeObj(streamObj, `<< /Length ${streamLen} >>\nstream\n${streamStr}endstream`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i <= totalObjs; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Generates a vector US Letter Landscape PDF containing official PE 315 80/20 (+/-)
 * GR 1 or GR 2 gradesheets (2 bouts / 4 people per page) + Blank Ad-Hoc Sheets + Ad-Hoc Swap Pods.
 *
 * @param {Array} matchups Approved matchup objects
 * @param {Object} opts { isGr2, course, grLabel, instructor, section, goVal, dateStr, gr1Scores, showAbility, boutScores, includeFilledScores, blankPages, adHocGroups, crossSectionFlags }
 * @returns {Uint8Array} Ready-to-save PDF binary
 */
function buildPe315SheetsPdf(matchups, opts = {}) {
  const isGr2 = Boolean(opts.isGr2);
  const course = opts.course || 'PE 315';
  const grLabel = opts.grLabel || (isGr2 ? 'GR 2' : 'GR 1');
  const instructor = opts.instructor || '';
  const section = opts.section || '';
  const goVal = opts.goVal || '';
  const dateStr = opts.dateStr || '';
  const gr1Scores = opts.gr1Scores || null;
  const showAbility = Boolean(opts.showAbility);
  const boutScores = opts.includeFilledScores && opts.boutScores ? opts.boutScores : null;
  const blankPages = opts.blankPages !== undefined ? Math.max(0, Number(opts.blankPages) || 0) : 2;

  const marginX = 18;
  const contentW = PDF_PAGE_W - marginX * 2; // 756 pt (10.5 in)
  const pageStreams = [];

  const appendBoutSheetPage = (bout1, idx1, bout2, idx2, pageNum, isBlankSheet = false) => {
    const cv = createPdfPageCanvas();
    cv.rect(0, 0, PDF_PAGE_W, PDF_PAGE_H, '#ffffff');

    const hdrY = 30;
    cv.text(course, marginX, hdrY, { font: 'F2', size: 16 });
    cv.text(`${grLabel} (80/20)`, PDF_PAGE_W - marginX, hdrY + 1, { font: 'F2', size: 17, align: 'right' });

    const drawMetaField = (label, val, x, lineLen) => {
      cv.text(label, x, hdrY - 1, { font: 'F2', size: 8.0 });
      const lw = pdfEstTextWidth(label, 8.0, true) + 3;
      const lineX = x + lw;
      cv.line(lineX, hdrY + 1, lineX + lineLen, hdrY + 1, '#9ca3af', 0.7);
      if (val) cv.text(val, lineX + 3, hdrY - 1, { font: 'F2', size: 8.0, maxWidth: lineLen - 4 });
    };
    drawMetaField('INSTRUCTOR:', instructor, marginX + 86, 112);
    drawMetaField('SECTION:', section, marginX + 266, 56);
    drawMetaField('GO:', goVal, marginX + 372, 40);
    drawMetaField('DATE:', dateStr, marginX + 440, 86);

    const score1 = bout1 && boutScores ? (boutScores[bout1.id] || boutScores[String(idx1)] || null) : null;
    const score2 = bout2 && boutScores ? (boutScores[bout2.id] || boutScores[String(idx2)] || null) : null;

    let curY = 40;
    const h1 = drawBoutBlockPdf(cv, marginX, curY, contentW, bout1, grLabel, isGr2, gr1Scores, showAbility, score1);
    curY += h1 + 10;
    const h2 = drawBoutBlockPdf(cv, marginX, curY, contentW, bout2, grLabel, isGr2, gr1Scores, showAbility, score2);
    curY += h2 + 8;

    const warnY = Math.min(curY + 10, PDF_PAGE_H - 34);
    cv.text(
      '*FAILURE TO MEET THE INTENT OF THE GR, COMPLY W/ ROEs, COMPLY W/ INSTRUCTOR DIRECTIONS, &/OR LOSS OF BEARING MAY',
      PDF_PAGE_W / 2,
      warnY,
      { font: 'F2', size: 8.0, color: '#dc2626', align: 'center' }
    );
    cv.text(
      'RESULT IN A GRADE DEDUCTION &/OR FAILING GRADE FOR THE GR &/OR COURSE*',
      PDF_PAGE_W / 2,
      warnY + 10,
      { font: 'F2', size: 8.0, color: '#dc2626', align: 'center' }
    );

    const footY = PDF_PAGE_H - 10;
    if (isBlankSheet) {
      cv.text('BLANK AD-HOC BOUT SHEET (HAND-WRITTEN)', marginX, footY, { font: 'F2', size: 7.2, color: '#475569' });
    }
    cv.text(`Page ${pageNum}`, PDF_PAGE_W / 2, footY, { font: 'F2', size: 7.8, align: 'center' });
    cv.text('PE 315 80/20 (+/-) Gradesheet v6', PDF_PAGE_W - marginX, footY, { font: 'F3', size: 7.0, align: 'right' });

    pageStreams.push(cv.toStream());
  };

  for (let i = 0; i < matchups.length; i += 2) {
    appendBoutSheetPage(matchups[i], i, matchups[i + 1] || null, i + 1, pageStreams.length + 1, false);
  }

  for (let b = 0; b < blankPages; b++) {
    appendBoutSheetPage(null, -1, null, -1, pageStreams.length + 1, true);
  }

  // Optional Ad-Hoc Substitution Pods Landscape Page(s) for easy mat-side no-show swaps
  const adHocGroups = Array.isArray(opts.adHocGroups) ? opts.adHocGroups : [];
  const crossSectionFlags = Array.isArray(opts.crossSectionFlags) ? opts.crossSectionFlags : [];
  if (adHocGroups.length > 0) {
    drawAdHocPodsPdfPages(pageStreams, adHocGroups, crossSectionFlags, {
      course,
      grLabel,
      instructor,
      section,
      goVal,
      dateStr,
      startPageNum: pageStreams.length + 1,
    });
  }

  return assemblePdf14(pageStreams);
}

function drawAdHocPodsPdfPages(pageStreams, divisions, crossSectionFlags, opts) {
  const marginX = 18;
  const contentW = PDF_PAGE_W - marginX * 2; // 756 pt
  const colGap = 14;
  const cardW = (contentW - colGap) / 2; // 371 pt per pod card (2 columns)

  // Flatten pods with their division label so we can lay out cleanly across 2 columns & auto-paginate
  const podItems = [];
  divisions.forEach((div) => {
    (div.pods || []).forEach((pod) => {
      podItems.push({ divisionTitle: div.title, pod });
    });
  });
  if (podItems.length === 0) return;

  const newPage = (pageNum, subIndex) => {
    const cv = createPdfPageCanvas();
    cv.rect(0, 0, PDF_PAGE_W, PDF_PAGE_H, '#ffffff');
    const hdrY = 34;
    cv.text(`${opts.course} — AD-HOC SWAP PODS`, marginX, hdrY, { font: 'F2', size: 14 });
    cv.text(opts.grLabel, PDF_PAGE_W - marginX, hdrY + 1, { font: 'F2', size: 20, align: 'right' });

    const drawMeta = (label, val, x, lineLen) => {
      cv.text(label, x, hdrY - 1, { font: 'F2', size: 8 });
      const lw = pdfEstTextWidth(label, 8, true) + 3;
      cv.line(x + lw, hdrY + 1, x + lw + lineLen, hdrY + 1, '#9ca3af', 0.65);
      if (val) cv.text(val, x + lw + 2, hdrY - 1, { font: 'F2', size: 8, maxWidth: lineLen - 4 });
    };
    drawMeta('INSTRUCTOR:', opts.instructor, marginX + 230, 108);
    drawMeta('SECTION:', opts.section, marginX + 402, 54);
    drawMeta('GO:', opts.goVal, marginX + 502, 36);
    drawMeta('DATE:', opts.dateStr, marginX + 566, 78);

    cv.text(
      'Grouped by Sex, Weight & Ability for fast mat-side substitutions when a student does not show up. Strictly keep swaps within the same sex.',
      marginX,
      48,
      { font: 'F3', size: 7.8, color: '#334155', maxWidth: contentW }
    );
    cv.line(marginX, 53, PDF_PAGE_W - marginX, 53, '#0f172a', 1.0);

    const footY = PDF_PAGE_H - 12;
    cv.text(`Page ${pageNum} (Ad-Hoc Pods${subIndex > 1 ? ` #${subIndex}` : ''})`, PDF_PAGE_W / 2, footY, { font: 'F2', size: 8, align: 'center' });
    cv.text('No-Show Backup Sheet', PDF_PAGE_W - marginX, footY, { font: 'F3', size: 7.2, align: 'right', color: '#475569' });
    return cv;
  };

  let subIdx = 1;
  let pageNum = opts.startPageNum;
  let cv = newPage(pageNum, subIdx);
  let curY = 62;
  const maxY = PDF_PAGE_H - (crossSectionFlags.length > 0 ? 74 : 28);

  const calcPodHeight = (pod) => 24 + 15 + pod.fighters.length * 18 + 6;

  // Render pods in pairs (left col, right col) so heights stay balanced
  for (let i = 0; i < podItems.length; i += 2) {
    const leftItem = podItems[i];
    const rightItem = podItems[i + 1] || null;
    const rowH = Math.max(calcPodHeight(leftItem.pod), rightItem ? calcPodHeight(rightItem.pod) : 0);

    if (curY + rowH > maxY && curY > 70) {
      pageStreams.push(cv.toStream());
      pageNum += 1;
      subIdx += 1;
      cv = newPage(pageNum, subIdx);
      curY = 62;
    }

    const drawPodCard = (item, x0, y0) => {
      const pod = item.pod;
      const isMen = pod.sex === 'M';
      const hdrFill = isMen ? '#1e3a5f' : '#5b3a6e';
      const subFill = isMen ? '#e8f0fa' : '#f3eaf8';
      const h = calcPodHeight(pod);

      // Outer box
      cv.rect(x0, y0, cardW, h, '#ffffff', '#334155', 0.8);
      // Pod header banner
      cv.rect(x0, y0, cardW, 22, hdrFill, '#1e293b', 0.7);
      cv.text(`${pod.podLabel} (${pod.fighters.length})`, x0 + 6, y0 + 14.5, { font: 'F2', size: 9.2, color: '#ffffff' });
      cv.text(`${pod.weightRange}  |  ${pod.abilityRange}`, x0 + cardW - 6, y0 + 14.5, { font: 'F2', size: 8, color: '#e2e8f0', align: 'right' });

      // Table column headers
      const thY = y0 + 22;
      cv.rect(x0, thY, cardW, 15, subFill, '#94a3b8', 0.5);
      const cName = x0 + 5;
      const cWt = x0 + 148;
      const cAb = x0 + 190;
      const cFight = x0 + 224;
      const cNotes = x0 + 294;
      cv.text('Fighter', cName, thY + 10.5, { font: 'F2', size: 7.5, color: '#0f172a' });
      cv.text('Weight', cWt, thY + 10.5, { font: 'F2', size: 7.5, color: '#0f172a' });
      cv.text('Skill', cAb, thY + 10.5, { font: 'F2', size: 7.5, color: '#0f172a' });
      cv.text('Assigned Fight', cFight, thY + 10.5, { font: 'F2', size: 7.5, color: '#0f172a' });
      cv.text('No-Show / Swap', cNotes, thY + 10.5, { font: 'F2', size: 7.5, color: '#0f172a' });

      pod.fighters.forEach((f, idx) => {
        const ry = thY + 15 + idx * 18;
        const rowFill = f.needsOtherSection ? '#fef2f2' : idx % 2 === 1 ? '#f8fafc' : '#ffffff';
        cv.rect(x0, ry, cardW, 18, rowFill, '#cbd5e1', 0.45);
        const guestTag = f.isGuest ? (f.guestSection ? ` [Guest ${f.guestSection}]` : ' [Guest]') : '';
        const tag = `${f.isDouble ? ' [2x]' : ''}${guestTag}${f.needsOtherSection ? ' [Other Sec]' : ''}`;
        cv.text(`${f.name}${tag}`, cName, ry + 12, { font: f.needsOtherSection ? 'F2' : 'F1', size: 8, color: f.needsOtherSection ? '#b91c1c' : '#0f172a', maxWidth: 138 });
        const wtTxt = Number.isInteger(Number(f.weight)) ? `${f.weight} lb` : `${Number(f.weight).toFixed(1)} lb`;
        cv.text(wtTxt, cWt, ry + 12, { font: 'F1', size: 7.8, color: '#1e293b' });
        cv.text(Number(f.ability).toFixed(1), cAb + 4, ry + 12, { font: 'F2', size: 7.8, color: '#1e293b' });
        cv.text((f.boutRefs || []).join(', '), cFight, ry + 12, { font: 'F1', size: 7.4, color: '#334155', maxWidth: 66 });
        // Blank writable box for mat-side pencil notes
        cv.rect(cNotes, ry + 3, cardW - (cNotes - x0) - 5, 12, '#ffffff', '#94a3b8', 0.5);
      });
    };

    drawPodCard(leftItem, marginX, curY);
    if (rightItem) drawPodCard(rightItem, marginX + cardW + colGap, curY);
    curY += rowH + 10;
  }

  // Cross-section alert banner at bottom of last Ad-Hoc Pods page if any fighters are flagged
  if (crossSectionFlags.length > 0) {
    const boxY = Math.min(Math.max(curY + 2, PDF_PAGE_H - 68), PDF_PAGE_H - 68);
    cv.rect(marginX, boxY, contentW, 44, '#fef2f2', '#dc2626', 0.9);
    cv.text('FIND ANOTHER BOUT IN ANOTHER SECTION (No Appropriate In-Section Match):', marginX + 8, boxY + 13, { font: 'F2', size: 8, color: '#b91c1c' });
    const summaryLine = crossSectionFlags
      .map((cf) => `${cf.athlete.name} (${cf.athlete.sex}, ${cf.athlete.weight} lbs, Skill ${Number(cf.athlete.ability).toFixed(1)} - ${cf.reasons.join('/')})`)
      .join('   |   ');
    cv.text(summaryLine, marginX + 8, boxY + 27, { font: 'F1', size: 7.6, color: '#7f1d1d', maxWidth: contentW - 16 });
    cv.text('Coordinate with another section instructor or bring in a matching guest opponent.', marginX + 8, boxY + 38, { font: 'F3', size: 7.2, color: '#991b1b' });
  }

  pageStreams.push(cv.toStream());
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildPe315SheetsPdf,
  };
}
