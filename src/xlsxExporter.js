/**
 * Zero-dependency pure-JavaScript OOXML (.xlsx) generator for the
 * Official PE 315 Final Grade Calculation Worksheet (10-40-50).
 *
 * Produces a valid, styled Excel workbook with live formulas AND cached values
 * matching PE_315_Final_Grade_Calc_10-40-50_BLANK_CAO_5_Mar_2024.xlsx.
 */

// --- Pure JS CRC32 + Uncompressed ZIP writer (zero dependencies) ---
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  return Buffer.from(str, 'utf8');
}

function buildZip(entries) {
  // entries: [{ name: string, data: Uint8Array }]
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Bytes(entry.name);
    const data = entry.data instanceof Uint8Array ? entry.data : utf8Bytes(String(entry.data));
    const crc = crc32(data);
    const size = data.length;

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lh.buffer);
    ldv.setUint32(0, 0x04034b50, true); // signature
    ldv.setUint16(4, 20, true); // version needed
    ldv.setUint16(6, 0x0800, true); // UTF-8 flag
    ldv.setUint16(8, 0, true); // method: STORE
    ldv.setUint16(10, 0, true); // mod time
    ldv.setUint16(12, 0x5865, true); // mod date
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, size, true);
    ldv.setUint32(22, size, true);
    ldv.setUint16(26, nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, data);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(ch.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x5865, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, size, true);
    cdv.setUint32(24, size, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);

    centralParts.push(ch);
    offset += lh.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, offset, true);
  edv.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) { out.set(p, pos); pos += p.length; }
  for (const p of centralParts) { out.set(p, pos); pos += p.length; }
  out.set(eocd, pos);
  return out;
}

function xmlEsc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pe315CurveExcelFormula(colRef) {
  return (
    `IF(${colRef}="","",` +
    `IF(${colRef}=100,"100","")&` +
    `IF(AND(${colRef}<100,${colRef}>=99),"99","")&` +
    `IF(AND(${colRef}<99,${colRef}>=98),"98","")&` +
    `IF(AND(${colRef}<98,${colRef}>=97),"97","")&` +
    `IF(AND(${colRef}<97,${colRef}>=96),"96","")&` +
    `IF(AND(${colRef}<96,${colRef}>=94),"95","")&` +
    `IF(AND(${colRef}<94,${colRef}>=92),"94","")&` +
    `IF(AND(${colRef}<92,${colRef}>=90),"93","")&` +
    `IF(AND(${colRef}<90,${colRef}>=87),"92","")&` +
    `IF(AND(${colRef}<87,${colRef}>=84),"91","")&` +
    `IF(AND(${colRef}<84,${colRef}>=80),"90","")&` +
    `IF(AND(${colRef}<80,${colRef}>=77),"89","")&` +
    `IF(AND(${colRef}<77,${colRef}>=74),"88","")&` +
    `IF(AND(${colRef}<74,${colRef}>=70),"87","")&` +
    `IF(AND(${colRef}<70,${colRef}>=67),"86","")&` +
    `IF(AND(${colRef}<67,${colRef}>=64),"85","")&` +
    `IF(AND(${colRef}<64,${colRef}>=60),"84","")&` +
    `IF(AND(${colRef}<60,${colRef}>=55),"83","")&` +
    `IF(AND(${colRef}<55,${colRef}>=50),"82","")&` +
    `IF(AND(${colRef}<50,${colRef}>=45),"81","")&` +
    `IF(AND(${colRef}<45,${colRef}>=40),"80","")&` +
    `IF(AND(${colRef}<40,${colRef}>=37),"79","")&` +
    `IF(AND(${colRef}<37,${colRef}>=34),"78","")&` +
    `IF(AND(${colRef}<34,${colRef}>=30),"77","")&` +
    `IF(AND(${colRef}<30,${colRef}>=25),"76","")&` +
    `IF(AND(${colRef}<25,${colRef}>=20),"75","")&` +
    `IF(AND(${colRef}<20,${colRef}>=18),"74","")&` +
    `IF(AND(${colRef}<18,${colRef}>=16),"73","")&` +
    `IF(AND(${colRef}<16,${colRef}>=14),"72","")&` +
    `IF(AND(${colRef}<14,${colRef}>=12),"71","")&` +
    `IF(AND(${colRef}<12,${colRef}>=10),"70","")&` +
    `IF(AND(${colRef}<10,${colRef}>=9),"68","")&` +
    `IF(AND(${colRef}<9,${colRef}>=8),"67","")&` +
    `IF(AND(${colRef}<8,${colRef}>=7),"66","")&` +
    `IF(AND(${colRef}<7,${colRef}>=6),"65","")&` +
    `IF(AND(${colRef}<6,${colRef}>=5),"64","")&` +
    `IF(AND(${colRef}<5,${colRef}>=4),"63","")&` +
    `IF(AND(${colRef}<4,${colRef}>=3),"62","")&` +
    `IF(AND(${colRef}<3,${colRef}>=2),"61","")&` +
    `IF(AND(${colRef}<2,${colRef}>=1),"60","")&` +
    `IF(${colRef}=0,"0",""))`
  );
}

function pe315LetterExcelFormula(mRef) {
  return (
    `IF(${mRef}="","",` +
    `IF(${mRef}>=93,"A","")&` +
    `IF(AND(${mRef}<93,${mRef}>=90),"A-","")&` +
    `IF(AND(${mRef}<90,${mRef}>=87),"B+","")&` +
    `IF(AND(${mRef}<87,${mRef}>=84),"B","")&` +
    `IF(AND(${mRef}<84,${mRef}>=80),"B-","")&` +
    `IF(AND(${mRef}<80,${mRef}>=77),"C+","")&` +
    `IF(AND(${mRef}<77,${mRef}>=75),"C","")&` +
    `IF(AND(${mRef}<75,${mRef}>=70),"C-","")&` +
    `IF(AND(${mRef}<70,${mRef}>=60),"D","")&` +
    `IF(${mRef}<60,"F",""))`
  );
}

/**
 * Generate the official PE 315 Final Grade Calc (10-40-50) .xlsx Uint8Array.
 *
 * rows: Array of {
 *   name, quizPts, quizGrade,
 *   gr1Hop, gr1Grap, gr1Total, gr1Grade40,
 *   gr2Outcomes, gr2Grap, gr2Total, gr2Grade50,
 *   finalExact, finalRounded, finalLetter
 * }
 * meta: { courseTitle, instructor, goSection }
 */
function buildPe315GradebookXlsx(rows, meta = {}) {
  const totalSlots = Math.max(36, rows.length);
  const lastRow = 3 + totalSlots; // row 4..lastRow
  const courseTitle = meta.courseTitle || 'AY 2026-2027 PE 315 Grade Calculations';
  const instructorLine = meta.instructor ? `Instructor: ${meta.instructor}` : 'Instructor';
  const goSectionLine = meta.goSection ? `Go & Section: ${meta.goSection}` : 'Go & Section';

  // Helper cell builders (styles defined in styles.xml below)
  // s0: default
  // s1: header bold wrap centered light-blue fill + thin border
  // s2: header bold wrap centered tan/beige fill + thin border (GR grades & Final Grade)
  // s3: data centered thin border
  // s4: data left thin border (Name)
  // s5: data centered thin border light-blue fill (calculated % / grade columns)
  // s6: data centered bold thin border light-tan fill (FINAL GRADE rounded & letter)
  // s7: data centered 1-decimal thin border light-blue fill (Quiz %)
  // s8: right-aligned bold summary label
  // s9: centered bold summary value with border
  // s10: italic muted footer
  const cellStr = (ref, val, style = 3) =>
    `<c r="${ref}" t="inlineStr" s="${style}"><is><t>${xmlEsc(val)}</t></is></c>`;
  const cellNum = (ref, val, style = 3) =>
    val === null || val === undefined || val === '' || !Number.isFinite(Number(val))
      ? `<c r="${ref}" s="${style}"/>`
      : `<c r="${ref}" s="${style}"><v>${Number(val)}</v></c>`;
  const cellFormulaNum = (ref, formula, cachedVal, style = 5) =>
    `<c r="${ref}" s="${style}"><f>${xmlEsc(formula)}</f>${
      cachedVal !== null && cachedVal !== undefined && Number.isFinite(Number(cachedVal))
        ? `<v>${Number(cachedVal)}</v>`
        : ''
    }</c>`;
  const cellFormulaStr = (ref, formula, cachedVal, style = 5) =>
    `<c r="${ref}" t="str" s="${style}"><f>${xmlEsc(formula)}</f>${
      cachedVal !== null && cachedVal !== undefined && cachedVal !== ''
        ? `<v>${xmlEsc(String(cachedVal))}</v>`
        : '<v/>'
    }</c>`;

  // Precompute class stats for cached values
  const finalNums = rows.map((r) => r.finalRounded).filter((v) => v !== null && v !== undefined && Number.isFinite(Number(v)));
  const sumFinal = finalNums.length ? finalNums.reduce((a, b) => a + b, 0) : null;
  const meanFinal = finalNums.length ? Math.round((sumFinal / finalNums.length) * 100) / 100 : null;
  const minFinal = finalNums.length ? Math.min(...finalNums) : null;
  const maxFinal = finalNums.length ? Math.max(...finalNums) : null;

  const sheetRows = [];
  // Row 2 (merged A2:A3..M2:M3, O2:O3, R2:U2)
  sheetRows.push(
    `<row r="2" ht="28" customHeight="1">` +
      cellStr('A2', '#', 1) +
      cellStr('B2', courseTitle, 1) +
      cellStr('C2', 'Quiz Points (out of 15)', 1) +
      cellStr('D2', 'Quiz Grade 10%', 2) +
      cellStr('E2', 'Hour of Power (0, 10, 20)', 1) +
      cellStr('F2', 'Ground GR 1 Grappling Points (max 80)', 1) +
      cellStr('G2', 'Ground GR 1 Total Points', 1) +
      cellStr('H2', 'Ground GR 1 Grade 40%', 2) +
      cellStr('I2', 'Ground GR 2 Outcomes Points (max 20)', 1) +
      cellStr('J2', 'Ground GR 2 Grappling Points (max 80)', 1) +
      cellStr('K2', 'Ground GR 2 Total Points', 1) +
      cellStr('L2', 'Ground GR 2 Grade 50%', 2) +
      cellStr('M2', 'FINAL GRADE', 2) +
      cellStr('O2', 'FINAL GRADE', 2) +
      cellStr('R2', instructorLine, 9) +
      `<c r="S2" s="9"/><c r="T2" s="9"/><c r="U2" s="9"/>` +
      `</row>`
  );

  // Row 3 (bottom half of merged headers + N3 + R3:U3)
  sheetRows.push(
    `<row r="3" ht="24" customHeight="1">` +
      `<c r="A3" s="1"/><c r="B3" s="1"/><c r="C3" s="1"/><c r="D3" s="2"/><c r="E3" s="1"/><c r="F3" s="1"/><c r="G3" s="1"/><c r="H3" s="2"/><c r="I3" s="1"/><c r="J3" s="1"/><c r="K3" s="1"/><c r="L3" s="2"/><c r="M3" s="2"/>` +
      cellStr('N3', 'FINAL GRADE', 2) +
      `<c r="O3" s="2"/>` +
      cellStr('R3', goSectionLine, 9) +
      `<c r="S3" s="9"/><c r="T3" s="9"/><c r="U3" s="9"/>` +
      `</row>`
  );

  for (let i = 0; i < totalSlots; i++) {
    const r = 4 + i;
    const item = rows[i] || null;
    const hasName = item && item.name;

    let rowXml = `<row r="${r}" ht="18" customHeight="1">`;
    rowXml += cellNum(`A${r}`, i + 1, 3);
    rowXml += hasName ? cellStr(`B${r}`, item.name, 4) : `<c r="B${r}" s="4"/>`;
    rowXml += cellNum(`C${r}`, hasName ? item.quizPts : null, 3);
    rowXml += cellFormulaNum(`D${r}`, `IF(C${r}="","",((C${r}/15)*100))`, hasName ? item.quizGrade : null, 7);
    rowXml += cellNum(`E${r}`, hasName ? item.gr1Hop : null, 3);
    rowXml += cellNum(`F${r}`, hasName ? item.gr1Grap : null, 3);
    rowXml += cellFormulaNum(`G${r}`, `IF(B${r}="","",IF(F${r}>80,80,F${r})+E${r})`, hasName ? item.gr1Total : null, 5);
    rowXml += cellFormulaStr(`H${r}`, pe315CurveExcelFormula(`G${r}`), hasName && item.gr1Grade40 !== null ? String(item.gr1Grade40) : null, 5);
    rowXml += cellNum(`I${r}`, hasName ? item.gr2Outcomes : null, 3);
    rowXml += cellNum(`J${r}`, hasName ? item.gr2Grap : null, 3);
    rowXml += cellFormulaNum(`K${r}`, `IF(B${r}="","",IF(J${r}>80,80,J${r})+I${r})`, hasName ? item.gr2Total : null, 5);
    rowXml += cellFormulaStr(`L${r}`, pe315CurveExcelFormula(`K${r}`), hasName && item.gr2Grade50 !== null ? String(item.gr2Grade50) : null, 5);
    rowXml += cellFormulaNum(`M${r}`, `IF(B${r}="","",ROUND(N${r},0))`, hasName ? item.finalRounded : null, 6);
    rowXml += cellFormulaNum(`N${r}`, `IF(B${r}="","",((D${r}*0.1)+(H${r}*0.4)+(L${r}*0.5)))`, hasName ? item.finalExact : null, 3);
    rowXml += cellFormulaStr(`O${r}`, pe315LetterExcelFormula(`M${r}`), hasName ? item.finalLetter : null, 6);

    // Summary stats on rows 4, 5, 6 in cols R..U
    if (r === 4) {
      rowXml += cellStr('R4', 'Total Points:', 8);
      rowXml += cellFormulaNum('S4', `SUM(M4:M${lastRow})`, sumFinal, 9);
    } else if (r === 5) {
      rowXml += cellStr('R5', 'MEAN:', 8);
      rowXml += cellFormulaNum('S5', `AVERAGE(M4:M${lastRow})`, meanFinal, 7);
    } else if (r === 6) {
      rowXml += cellStr('R6', 'RANGE:', 8);
      rowXml += cellFormulaNum('S6', `MIN(M4:M${lastRow})`, minFinal, 9);
      rowXml += cellStr('T6', '-', 3);
      rowXml += cellFormulaNum('U6', `MAX(M4:M${lastRow})`, maxFinal, 9);
    }

    rowXml += cellFormulaNum(`V${r}`, `IF(N${r}="","",VALUE(N${r}))`, hasName ? item.finalExact : null, 0);
    rowXml += `</row>`;
    sheetRows.push(rowXml);
  }

  // Footer row (matches Row 41 L41:O41)
  const footerRow = lastRow + 2;
  sheetRows.push(
    `<row r="${footerRow}">${cellStr(`L${footerRow}`, 'PE 315 Final Grade Calc (10-40-50)', 10)}</row>`
  );

  const merges = [
    'A2:A3', 'B2:B3', 'C2:C3', 'D2:D3', 'E2:E3', 'F2:F3', 'G2:G3', 'H2:H3',
    'I2:I3', 'J2:J3', 'K2:K3', 'L2:L3', 'M2:M3', 'O2:O3', 'R2:U2', 'R3:U3',
    `L${footerRow}:O${footerRow}`,
  ];

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>
    <col min="1" max="1" width="4.5" customWidth="1"/>
    <col min="2" max="2" width="30" customWidth="1"/>
    <col min="3" max="12" width="11.5" customWidth="1"/>
    <col min="13" max="13" width="10.5" customWidth="1"/>
    <col min="14" max="14" width="0.5" hidden="1" customWidth="1"/>
    <col min="15" max="15" width="10.5" customWidth="1"/>
    <col min="16" max="17" width="2.5" customWidth="1"/>
    <col min="18" max="18" width="14" customWidth="1"/>
    <col min="19" max="19" width="8.5" customWidth="1"/>
    <col min="20" max="20" width="3.5" customWidth="1"/>
    <col min="21" max="21" width="8.5" customWidth="1"/>
    <col min="22" max="22" width="0.5" hidden="1" customWidth="1"/>
  </cols>
  <sheetData>${sheetRows.join('')}</sheetData>
  <mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="1"/>
</worksheet>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="0.0"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
    <font><i/><sz val="9"/><color rgb="FF555555"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD9E2F3"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFC5BE97"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEDF2F7"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF000000"/></left>
      <right style="thin"><color rgb="FF000000"/></right>
      <top style="thin"><color rgb="FF000000"/></top>
      <bottom style="thin"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="11">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="315 GRADE CALC WKSHT" sheetId="1" r:id="rId1"/></sheets>
  <calcPr fullCalcOnLoad="1"/>
</workbook>`;

  const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  return buildZip([
    { name: '[Content_Types].xml', data: utf8Bytes(contentTypesXml) },
    { name: '_rels/.rels', data: utf8Bytes(rootRelsXml) },
    { name: 'xl/workbook.xml', data: utf8Bytes(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(wbRelsXml) },
    { name: 'xl/styles.xml', data: utf8Bytes(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(sheetXml) },
  ]);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPe315GradebookXlsx };
}
