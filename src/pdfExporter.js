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

function drawPe315FighterTablePdf(cv, x0, y0, totalW, rowHeights, fighter, side, isGr2, gr1ScoreVal, doubleNote, showAbility) {
  const palette = side === 'BLUE'
    ? { hdrLbl: '#1f4e79', tint: '#d9e2f3', banner: '#5b8fd9', mid: '#9bc2e6', strip: '#d9e2f3' }
    : { hdrLbl: '#111827', tint: '#bfbfbf', banner: '#595959', mid: '#bfbfbf', strip: '#d9d9d9' };

  const colPcts = [0.175, 0.145, 0.130, 0.140, 0.145, 0.135, 0.130];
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
    cv.rect(colX[cStart], rowY[rStart], w, h, fillHex, '#000000', 0.65);
    return { x: colX[cStart], y: rowY[rStart], w, h, cx: colX[cStart] + w / 2, cy: rowY[rStart] + h / 2 };
  };

  const nameStr = fighter ? fighter.name : '';
  const wtStr = fighter ? (Number.isInteger(Number(fighter.weight)) ? String(Number(fighter.weight)) : Number(fighter.weight).toFixed(1)) : '';
  const isM = fighter && fighter.sex === 'M';
  const isF = fighter && fighter.sex === 'F';

  // Row 0: Fighter Header
  const bName = cellBox(0, 2, 0, 1);
  cv.text(`Name (${side})`, bName.x + 3, bName.y + 8.5, { font: 'F2', size: 6.8, color: palette.hdrLbl });
  if (nameStr) {
    cv.text(nameStr, bName.x + 3, bName.y + 23.5, { font: 'F2', size: 10.5, color: '#000000', maxWidth: bName.w - 6 });
  }

  const bSex = cellBox(2, 1, 0, 1);
  if (isM) cv.ellipse(bSex.cx, bSex.y + bSex.h * 0.30, 8.5, 6.2, '#000000', '#f1f5f9', 1.1);
  if (isF) cv.ellipse(bSex.cx, bSex.y + bSex.h * 0.72, 8.5, 6.2, '#000000', '#f1f5f9', 1.1);
  cv.text('M', bSex.cx, bSex.y + bSex.h * 0.30 + 3, { font: 'F2', size: 8.2, color: palette.hdrLbl, align: 'center' });
  cv.text('F', bSex.cx, bSex.y + bSex.h * 0.72 + 3, { font: 'F2', size: 8.2, color: palette.hdrLbl, align: 'center' });

  const bWt = cellBox(3, 1, 0, 1);
  cv.text('Weight', bWt.cx, bWt.y + 8.5, { font: 'F2', size: 6.8, color: palette.hdrLbl, align: 'center' });
  if (wtStr) cv.text(wtStr, bWt.cx, bWt.y + 23.5, { font: 'F2', size: 10, color: '#000000', align: 'center', maxWidth: bWt.w - 4 });

  if (isGr2) {
    const bGr1 = cellBox(4, 1, 0, 1);
    cv.text('GR 1 score', bGr1.cx, bGr1.y + 8.5, { font: 'F2', size: 6.8, color: palette.hdrLbl, align: 'center' });
    if (gr1ScoreVal !== null && gr1ScoreVal !== undefined && gr1ScoreVal !== '') {
      cv.text(String(gr1ScoreVal), bGr1.cx, bGr1.y + 23.5, { font: 'F2', size: 10.5, color: '#000000', align: 'center' });
    }
  } else {
    const bTint = cellBox(4, 1, 0, 1, palette.tint);
    if (fighter && showAbility) {
      cv.text(Number(fighter.ability).toFixed(1), bTint.cx, bTint.cy + 3.5, { font: 'F2', size: 9, color: '#000000', align: 'center' });
    }
  }

  const bTot = cellBox(5, 1, 0, 1);
  cv.text('Total', bTot.cx, bTot.y + 8.5, { font: 'F2', size: 6.8, color: palette.hdrLbl, align: 'center' });
  cv.text('Score:', bTot.cx, bTot.y + 16.5, { font: 'F2', size: 6.8, color: palette.hdrLbl, align: 'center' });

  const bGrd = cellBox(6, 1, 0, 1);
  cv.text('Grade:', bGrd.cx, bGrd.y + 8.5, { font: 'F2', size: 6.8, color: palette.hdrLbl, align: 'center' });

  // Row 1: GUARD banner
  const r1c0 = cellBox(0, 1, 1, 1);
  cv.text('GUARD', r1c0.cx, r1c0.cy + 2.8, { font: 'F2', size: 7.8, align: 'center' });
  const r1c1 = cellBox(1, 4, 1, 1, palette.banner);
  cv.text('I = 5 Points    + = 10 points', r1c1.cx, r1c1.cy + 2.8, { font: 'F2', size: 7.8, color: '#ffffff', align: 'center' });
  const r1c5 = cellBox(5, 1, 1, 1, palette.mid);
  cv.text('Sweep', r1c5.cx, r1c5.cy + 2.8, { font: 'F2', size: 7.5, align: 'center' });
  cellBox(6, 1, 1, 1);

  // Row 2: DOM. header
  const r2Labels = ['DOM.', 'Guard', 'Side Mt', 'Front Mt', 'Knee Mt', 'Pass', ''];
  r2Labels.forEach((lbl, idx) => {
    const box = cellBox(idx, 1, 2, 1, idx >= 1 && idx <= 5 ? palette.mid : null);
    if (lbl) cv.text(lbl, box.cx, box.cy + 2.6, { font: 'F2', size: 7.2, align: 'center', maxWidth: box.w - 3 });
  });

  // Rows 3..6: Submissions & Blocked Black Cells
  const gridRows = [
    { left: 'Armbar',   right: 'Side Mt',   blacks: [2],    rearMtCol: -1 },
    { left: 'Americana', right: 'Knee Mt.', blacks: [1, 4], rearMtCol: -1 },
    { left: 'Kimura',   right: 'Front Mt.', blacks: [3],    rearMtCol: 4 },
    { left: 'Choke',    right: 'Fig 4',     blacks: [],     rearMtCol: -1 },
  ];
  gridRows.forEach((gr, offset) => {
    const rIdx = 3 + offset;
    const leftBox = cellBox(0, 1, rIdx, 1, palette.mid);
    cv.text(gr.left, leftBox.cx, leftBox.cy + 2.6, { font: 'F2', size: 7.3, align: 'center', maxWidth: leftBox.w - 3 });
    for (let c = 1; c <= 4; c++) {
      if (gr.blacks.includes(c)) {
        cellBox(c, 1, rIdx, 1, '#000000');
      } else if (gr.rearMtCol === c) {
        const rmBox = cellBox(c, 1, rIdx, 1, palette.mid);
        cv.text('REAR MT.', rmBox.cx, rmBox.cy + 2.6, { font: 'F2', size: 6.9, align: 'center', underline: true, maxWidth: rmBox.w - 3 });
      } else {
        cellBox(c, 1, rIdx, 1);
      }
    }
    const rightBox = cellBox(5, 1, rIdx, 1, palette.mid);
    cv.text(gr.right, rightBox.cx, rightBox.cy + 2.6, { font: 'F2', size: 7.2, align: 'center', maxWidth: rightBox.w - 3 });
    cellBox(6, 1, rIdx, 1);
  });

  // Row 7: Grappling- MAX 80 Points
  const r7c0 = cellBox(0, 5, 7, 1, palette.banner);
  cv.text('Grappling- MAX 80 Points', r7c0.cx, r7c0.cy + 2.8, { font: 'F4', size: 7.8, color: '#ffffff', align: 'center' });
  const r7c5 = cellBox(5, 1, 7, 1, palette.mid);
  cv.text('Rear Mt.', r7c5.cx, r7c5.cy + 2.6, { font: 'F2', size: 7.2, align: 'center' });
  cellBox(6, 1, 7, 1);

  // Row 8: sustain/improve strip
  const r8 = cellBox(0, 7, 8, 1, palette.strip);
  const sustainItems = [
    { txt: 'sustain/improve:', frac: 0.02, align: 'left', underline: true },
    { txt: 'Aggression', frac: 0.36, align: 'center' },
    { txt: 'Position', frac: 0.54, align: 'center' },
    { txt: 'Transition', frac: 0.72, align: 'center' },
    { txt: 'Submission', frac: 0.90, align: 'center' },
  ];
  sustainItems.forEach((it) => {
    cv.text(it.txt, r8.x + r8.w * it.frac, r8.cy + 2.6, { font: 'F2', size: 7.1, align: it.align, underline: it.underline });
  });

  // Rows 9..10: Bottom section (GR 1 Hour of Power vs GR 2 Courage + App of Tech)
  if (isGr2) {
    const bCour = cellBox(0, 1, 9, 1, palette.banner);
    cv.text('Courage', bCour.x + bCour.w - 3, bCour.y + 8.5, { font: 'F2', size: 6.9, color: '#ffffff', align: 'right' });
    cv.text('-10 to 10', bCour.x + bCour.w - 3, bCour.y + 16.5, { font: 'F2', size: 6.9, color: '#ffffff', align: 'right' });
    cellBox(1, 1, 9, 1);

    const bApp = cellBox(0, 1, 10, 1, palette.banner);
    cv.text('App of Tech.', bApp.x + bApp.w - 3, bApp.y + 8.5, { font: 'F2', size: 6.8, color: '#ffffff', align: 'right', maxWidth: bApp.w - 4 });
    cv.text('-10 to 10', bApp.x + bApp.w - 3, bApp.y + 16.5, { font: 'F2', size: 6.9, color: '#ffffff', align: 'right' });
    cellBox(1, 1, 10, 1);

    const bMax = cellBox(2, 1, 9, 2, palette.mid);
    cv.text('Max', bMax.cx, bMax.cy - 1, { font: 'F4', size: 7.4, align: 'center' });
    cv.text('20 pts.', bMax.cx, bMax.cy + 8.5, { font: 'F4', size: 7.4, align: 'center' });

    const bCom = cellBox(3, 4, 9, 2);
    cv.text('Comments:', bCom.x + 3.5, bCom.y + 9.5, { font: 'F2', size: 7.2, underline: true });
    if (doubleNote) {
      cv.text(doubleNote, bCom.x + 3.5, bCom.y + 20.5, { font: 'F2', size: 6.6, color: '#b91c1c', maxWidth: bCom.w - 7 });
    }
  } else {
    const bHopHdr = cellBox(0, 1, 9, 1, palette.mid);
    cv.text('Hour of Power', bHopHdr.cx, bHopHdr.y + 9, { font: 'F4', size: 6.8, align: 'center', maxWidth: bHopHdr.w - 3 });
    cv.text('Max 20 Points', bHopHdr.cx, bHopHdr.y + 17.5, { font: 'F4', size: 6.8, align: 'center', maxWidth: bHopHdr.w - 3 });
    cellBox(0, 1, 10, 1);

    const bCom = cellBox(1, 6, 9, 2);
    cv.text('Comments:', bCom.x + 3.5, bCom.y + 9.5, { font: 'F2', size: 7.2, underline: true });
    if (doubleNote) {
      cv.text(doubleNote, bCom.x + 3.5, bCom.y + 20.5, { font: 'F2', size: 6.8, color: '#b91c1c', maxWidth: bCom.w - 7 });
    }
  }
}

function drawGradeScalePdf(cv, x, y, w, rowH, hdrH) {
  const rows = [
    ['90-100', 'A'], ['80-89', 'A-'], ['70-79', 'B+'], ['60-69', 'B'], ['40-59', 'B-'],
    ['30-39', 'C+'], ['20-29', 'C'], ['10-19', 'C-'], ['1-9', 'D'], ['0', 'F'],
  ];
  const totalH = hdrH + rows.length * rowH;
  cv.rect(x, y, w, totalH, '#c5be97', '#000000', 1.1);
  cv.line(x, y + hdrH, x + w, y + hdrH, '#000000', 1.1);
  cv.text('Grade Scale:', x + w / 2, y + hdrH * 0.68, { font: 'F2', size: 7.4, align: 'center' });

  const splitX = x + w * 0.63;
  rows.forEach(([range, grade], i) => {
    const ry = y + hdrH + i * rowH;
    if (i > 0) cv.line(x, ry, x + w, ry, '#000000', 0.65);
    cv.line(splitX, ry, splitX, ry + rowH, '#000000', 0.65);
    cv.text(range, splitX - 2.5, ry + rowH * 0.72, { font: 'F1', size: 7.2, align: 'right' });
    cv.text(grade, splitX + 2.5, ry + rowH * 0.72, { font: 'F2', size: 7.3, align: 'left' });
  });
}

function drawBoutBlockPdf(cv, x, y, totalW, matchup, grLabel, isGr2, gr1Scores, showAbility) {
  const railW = 30;
  const gap = 5.5;
  const scaleW = 54;
  const vsW = 17;
  const mainW = totalW - railW - gap - scaleW - gap;
  const sideW = (mainW - vsW) / 2;

  const rowHeights = isGr2
    ? [38, 15.5, 15, 15, 15, 15, 15, 15.5, 15.5, 25, 25] // sum = 204.5 pt
    : [40, 16, 16, 16, 16, 16, 16, 16, 16, 26, 26]; // sum = 220 pt
  const blockH = rowHeights.reduce((a, b) => a + b, 0);

  // Left rail: FIGHT # box + vertical rotated GR label
  const fightBoxH = 48;
  cv.rect(x, y, railW, fightBoxH, '#ffffff', '#000000', 1.1);
  cv.text('FIGHT', x + railW / 2, y + 11, { font: 'F2', size: 7.4, align: 'center' });
  cv.text('#', x + railW / 2, y + 19.5, { font: 'F2', size: 7.4, align: 'center' });
  if (matchup && matchup.matchNumber !== undefined) {
    cv.text(String(matchup.matchNumber), x + railW / 2, y + 38.5, { font: 'F2', size: 15, align: 'center' });
  }
  cv.rotatedText90CCW(grLabel, x + railW / 2, y + fightBoxH + (blockH - fightBoxH) / 2, { font: 'F2', size: 20 });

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

  drawPe315FighterTablePdf(cv, gridX, y, sideW, rowHeights, fighterA, 'BLUE', isGr2, scA, noteA, showAbility);

  // Center black VS bar
  const vsX = gridX + sideW;
  cv.rect(vsX, y, vsW, blockH, '#000000', '#000000', 0.8);
  cv.text('VS', vsX + vsW / 2, y + 25, { font: 'F2', size: 11, color: '#ffffff', align: 'center' });

  drawPe315FighterTablePdf(cv, vsX + vsW, y, sideW, rowHeights, fighterB, 'GRAY', isGr2, scB, noteB, showAbility);

  // Outer heavy border on main grid
  cv.rect(gridX, y, mainW, blockH, null, '#000000', 1.25);

  // Right-hand khaki Grade Scale table
  const scaleX = gridX + mainW + gap;
  drawGradeScalePdf(cv, scaleX, y, scaleW, isGr2 ? 15.0 : 15.8, 18);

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

  // Objects layout:
  // 1: Catalog
  // 2: Pages
  // 3..6: Base-14 Fonts (F1 Helvetica, F2 Helvetica-Bold, F3 Helvetica-Oblique, F4 Helvetica-BoldOblique)
  // For each page i (0..N-1):
  //   pageObj = 7 + i*2
  //   streamObj = 8 + i*2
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
 * Generates a vector US Letter Landscape PDF containing official PE 315 GR 1 or GR 2 sheets
 * (2 bouts / 4 people per page).
 *
 * @param {Array} matchups Approved matchup objects
 * @param {Object} opts { isGr2, course, grLabel, instructor, section, goVal, dateStr, gr1Scores, showAbility }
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
  const blankPages = opts.blankPages !== undefined ? Math.max(0, Number(opts.blankPages) || 0) : 2;

  const marginX = 18;
  const contentW = PDF_PAGE_W - marginX * 2; // 756 pt (10.5 in)
  const pageStreams = [];

  const appendBoutSheetPage = (bout1, bout2, pageNum, isBlankSheet = false) => {
    const cv = createPdfPageCanvas();
    cv.rect(0, 0, PDF_PAGE_W, PDF_PAGE_H, '#ffffff');

    const hdrY = 36;
    cv.text(course, marginX, hdrY, { font: 'F2', size: 17 });
    cv.text(grLabel, PDF_PAGE_W - marginX, hdrY + 2, { font: 'F2', size: 23, align: 'right' });

    const drawMetaField = (label, val, x, lineLen) => {
      cv.text(label, x, hdrY - 1, { font: 'F2', size: 8.5 });
      const lw = pdfEstTextWidth(label, 8.5, true) + 3;
      const lineX = x + lw;
      cv.line(lineX, hdrY + 1, lineX + lineLen, hdrY + 1, '#9ca3af', 0.7);
      if (val) cv.text(val, lineX + 3, hdrY - 1, { font: 'F2', size: 8.5, maxWidth: lineLen - 4 });
    };
    drawMetaField('INSTRUCTOR:', instructor, marginX + 95, 118);
    drawMetaField('SECTION:', section, marginX + 286, 62);
    drawMetaField('GO:', goVal, marginX + 402, 46);
    drawMetaField('DATE:', dateStr, marginX + 478, 92);

    let curY = 46;
    const h1 = drawBoutBlockPdf(cv, marginX, curY, contentW, bout1, grLabel, isGr2, gr1Scores, showAbility);
    curY += h1 + (isGr2 ? 14 : 24);
    const h2 = drawBoutBlockPdf(cv, marginX, curY, contentW, bout2, grLabel, isGr2, gr1Scores, showAbility);
    curY += h2 + (isGr2 ? 10 : 18);

    if (isGr2) {
      cv.text('Courage:', marginX, curY + 8, { font: 'F2', size: 7.4, underline: true });
      cv.text(
        'Actively works to improve position whether DP/NDP, attacks and defends submissions, refuses to yield despite position, discomfort or fear of failure.',
        marginX + 40,
        curY + 8,
        { font: 'F1', size: 7.4, maxWidth: contentW - 40 }
      );
      cv.text('NOTE: Taps when appropriate/necessary for safety.', marginX, curY + 19, { font: 'F3', size: 7.4 });
      cv.text('App of Tech:', marginX, curY + 30, { font: 'F2', size: 7.4, underline: true });
      cv.text(
        'Demonstrates sound understanding of fundamental concepts as taught in class by attempting/executing movements and submissions in the proper situation/context with correct form and procedures.',
        marginX + 53,
        curY + 30,
        { font: 'F1', size: 7.4, maxWidth: contentW - 53 }
      );
      curY += 40;
    }

    const warnY = Math.min(curY + 12, PDF_PAGE_H - 36);
    cv.text(
      '*FAILURE TO MEET THE INTENT OF THE GR, COMPLY W/ ROEs, COMPLY W/ INSTRUCTOR DIRECTIONS, &/OR LOSS OF BEARING MAY',
      PDF_PAGE_W / 2,
      warnY,
      { font: 'F2', size: 8.6, color: '#dc2626', align: 'center' }
    );
    cv.text(
      'RESULT IN A GRADE DEDUCTION &/OR FAILING GRADE FOR THE GR &/OR COURSE*',
      PDF_PAGE_W / 2,
      warnY + 11.5,
      { font: 'F2', size: 8.6, color: '#dc2626', align: 'center' }
    );

    const footY = PDF_PAGE_H - 12;
    if (isBlankSheet) {
      cv.text('BLANK AD-HOC BOUT SHEET (HAND-WRITTEN)', marginX, footY, { font: 'F2', size: 7.4, color: '#475569' });
    }
    cv.text(`Page ${pageNum}`, PDF_PAGE_W / 2, footY, { font: 'F2', size: 8, align: 'center' });
    cv.text(isGr2 ? 'last updated 5 Dec 2024' : 'Last update 5 Dec 2024', PDF_PAGE_W - marginX, footY, { font: 'F3', size: 7.2, align: 'right' });

    pageStreams.push(cv.toStream());
  };

  for (let i = 0; i < matchups.length; i += 2) {
    appendBoutSheetPage(matchups[i], matchups[i + 1] || null, pageStreams.length + 1, false);
  }

  for (let b = 0; b < blankPages; b++) {
    appendBoutSheetPage(null, null, pageStreams.length + 1, true);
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
