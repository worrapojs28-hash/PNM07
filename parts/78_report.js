// ---------------------------------------------------------------- รายงานสถิติประจำเดือน (Excel)
// รูปแบบตามแบบรายงานของ ชป.ตส.: ชีต 1 สุ่มตรวจสถานีบริการ · ชีต 2 ตรวจร่วมกับหน่วยอื่น
const FUEL_TH = {
  'Gasohol 91': 'แก๊สโซฮอล์ 91', 'Gasohol 95': 'แก๊สโซฮอล์ 95', 'Gasohol (E20)': 'แก๊สโซฮอล์ E20', 'Gasohol (E85)': 'แก๊สโซฮอล์ E85',
  'Diesel (B7)': 'ดีเซล', 'Diesel (B20)': 'ดีเซล B20',
};
const fuelThai = n => FUEL_TH[n] || n || '—';
const REPORT_FONT = { name: 'TH SarabunPSK', size: 16 };
const THIN = { style: 'thin', color: { argb: 'FF000000' } };
const ALL_BORDERS = { top: THIN, left: THIN, bottom: THIN, right: THIN };

// คุณภาพของตัวอย่าง: 'pass' | 'fail' | 'pending' (ยังไม่มีค่าที่เทียบเกณฑ์ได้)
function sampleQuality(s) {
  const ev = sampleEval(s).filter(e => e.state !== 'none');
  if (!ev.length) return 'pending';
  return ev.some(e => e.state !== 'pass') ? 'fail' : 'pass';
}
function failText(s) {
  return sampleFails(s).map(f => `${TESTS[f.test]?.label || f.test} ${f.state === 'low' ? 'ต่ำกว่า' : 'สูงกว่า'}เกณฑ์`).join(', ');
}
function monthTitle(fromYm, toYm) {
  const [fy, fm] = fromYm.split('-').map(Number), [ty, tm] = toYm.split('-').map(Number);
  if (fromYm === toYm) return `ประจำเดือน ${TH_MONTHS_FULL[fm - 1]} พ.ศ. ${fy + 543}`;
  if (fy === ty) return `ประจำเดือน ${TH_MONTHS_FULL[fm - 1]} – ${TH_MONTHS_FULL[tm - 1]} พ.ศ. ${fy + 543}`;
  return `ประจำเดือน ${TH_MONTHS_FULL[fm - 1]} พ.ศ. ${fy + 543} – ${TH_MONTHS_FULL[tm - 1]} พ.ศ. ${ty + 543}`;
}

// รวมข้อมูลรายสถานี: 1 เคส = 1 ลำดับ, แยกแถวตามชนิดน้ำมัน
function reportGroups(fromYm, toYm, mode) {
  const cases = S.cases.filter(c => {
    const ym = (c.date || '').slice(0, 7);
    return ym >= fromYm && ym <= toYm && (c.mode === 'joint' ? 'joint' : 'random') === mode;
  }).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.caseNo || '').localeCompare(b.caseNo || ''));
  return cases.map(c => {
    const byFuel = new Map();
    for (const s of samplesOf(c.id)) {
      const k = fuelThai(s.fuel);
      if (!byFuel.has(k)) byFuel.set(k, { fuel: k, n: 0, pass: 0, fail: 0, pending: 0, notes: [] });
      const r = byFuel.get(k), q = sampleQuality(s);
      r.n++; r[q]++;
      if (q === 'fail') r.notes.push(failText(s));
    }
    const rows = [...byFuel.values()];
    const notes = [];
    for (const r of rows) {
      const pre = rows.length > 1 ? `${r.fuel}: ` : '';
      if (r.notes.length) notes.push(pre + [...new Set(r.notes)].join('; '));
      if (r.pending) notes.push(`${pre}รอผลการตรวจ ${r.pending} ตัวอย่าง`);
    }
    if (c.reportNote) notes.push(c.reportNote);
    return {
      caseNo: c.caseNo, place: [c.station || '', placeText(c)].filter(Boolean).join('\n'),
      agency: c.jointAgency || '', siteType: c.siteType || 'สถานีบริการ',
      rows: rows.length ? rows : [{ fuel: '—', n: 0, pass: 0, fail: 0, pending: 0, notes: [] }],
      note: notes.join('\n'),
    };
  });
}

function estLines(text, widthChars) {
  // ประมาณจำนวนบรรทัดของ TH SarabunPSK 16: ราว 0.85 ตัวอักษรต่อหน่วยความกว้างคอลัมน์
  return String(text || '').split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / Math.max(4, widthChars * 0.75))), 0);
}
function styleCell(cell, { h = 'center', v = 'middle', wrap = true, border = true, bold = false } = {}) {
  cell.font = { ...REPORT_FONT, bold };
  cell.alignment = { horizontal: h, vertical: v, wrapText: wrap };
  if (border) cell.border = ALL_BORDERS;
}

// สร้างหนึ่งชีตตามรูปแบบ; cols = นิยามคอลัมน์ (key, header, width, align, merge=รวมเซลล์ทุกแถวของสถานี)
function buildSheet(wb, { name, title, period, cols, groups, emptyText }) {
  const ws = wb.addWorksheet(name, {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 }, printTitlesRow: '1:3' },
  });
  const N = cols.length, last = ws.getColumn(N).letter;
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
  ws.mergeCells(`A1:${last}1`); ws.getCell('A1').value = title; styleCell(ws.getCell('A1'), { wrap: false });
  ws.mergeCells(`A2:${last}2`); ws.getCell('A2').value = period; styleCell(ws.getCell('A2'), { wrap: false });
  ws.getRow(1).height = 24; ws.getRow(2).height = 24;
  cols.forEach((c, i) => { const cell = ws.getCell(3, i + 1); cell.value = c.header; styleCell(cell); });
  ws.getRow(3).height = 66;
  let r = 4;
  const firstData = r;
  if (!groups.length) {
    ws.mergeCells(r, 1, r, N); ws.getCell(r, 1).value = emptyText; styleCell(ws.getCell(r, 1));
    for (let i = 2; i <= N; i++) ws.getCell(r, i).border = ALL_BORDERS;
    ws.getRow(r).height = 24; r++;
  }
  groups.forEach((g, gi) => {
    const k = g.rows.length, start = r;
    g.rows.forEach((row, ri) => {
      cols.forEach((c, ci) => {
        const cell = ws.getCell(r, ci + 1);
        if (!c.merge || ri === 0) cell.value = c.value(g, row, gi);
        styleCell(cell, { h: c.align || 'center', v: c.valign || 'middle' });
      });
      r++;
    });
    cols.forEach((c, ci) => { if (c.merge && k > 1) ws.mergeCells(start, ci + 1, r - 1, ci + 1); });
    // ความสูงแถวพอสำหรับข้อความที่ตัดบรรทัด
    const need = Math.max(...cols.filter(c => c.merge).map(c => estLines(c.value(g, g.rows[0], gi), c.width)), 1) * 21 + 6;
    const per = Math.max(24, Math.ceil(need / k));
    for (let i = start; i < r; i++) ws.getRow(i).height = per;
  });
  // แถวรวม
  const sumCols = cols.map((c, i) => (c.sum ? i + 1 : 0)).filter(Boolean);
  const firstSum = sumCols[0];
  ws.mergeCells(r, 1, r, firstSum - 1);
  ws.getCell(r, 1).value = 'รวม';
  for (let i = 1; i <= N; i++) styleCell(ws.getCell(r, i));
  for (const ci of sumCols) {
    const key = cols[ci - 1].sum;
    const total = groups.reduce((t, g) => t + g.rows.reduce((u, row) => u + (row[key] || 0), 0), 0);
    const L = ws.getColumn(ci).letter;
    ws.getCell(r, ci).value = r > firstData ? { formula: `SUM(${L}${firstData}:${L}${r - 1})`, result: total } : total;
  }
  ws.getRow(r).height = 24;
  r++;
  // หมายเหตุท้ายตาราง
  ws.mergeCells(r, 1, r, N); ws.getCell(r, 1).value = reportFootnote();
  styleCell(ws.getCell(r, 1), { h: 'left', border: false, wrap: true }); ws.getRow(r).height = 24;
  r += 2;
  // ผู้ตรวจรับรอง
  const sc = Math.max(2, Math.floor(N / 2)), ec = Math.min(N, sc + 2);
  const lines = ['ตรวจแล้วถูกต้อง',
    S.settings?.signerRankName || 'ลงชื่อ ..............................................',
    `(${S.settings?.signerName || '..............................................'})`,
    S.settings?.signerPosition || 'ตำแหน่ง ..............................................'];
  for (const text of lines) {
    ws.mergeCells(r, sc, r, ec); ws.getCell(r, sc).value = text;
    styleCell(ws.getCell(r, sc), { border: false, wrap: false }); ws.getRow(r).height = 24; r++;
  }
  ws.pageSetup.printArea = `A1:${last}${r - 1}`;
  return ws;
}

async function exportMonthlyExcel(fromYm, toYm) {
  await loadScriptOnce('vendor/exceljs/exceljs.min.js');
  const team = S.settings?.reportTeam ? ' ' + S.settings.reportTeam : '';
  const period = monthTitle(fromYm, toYm);
  const wb = new window.ExcelJS.Workbook();
  wb.creator = S.member.name; wb.created = new Date();
  const qty = [
    { header: 'จำนวนตัวอย่าง\nที่ตรวจสอบ', width: 13.6, value: (g, r) => r.n, sum: 'n' },
    { header: 'จำนวนตัวอย่าง\nที่ได้คุณภาพ', width: 13.3, value: (g, r) => r.pass, sum: 'pass' },
    { header: 'จำนวนตัวอย่าง\nที่ไม่ได้คุณภาพ', width: 15.1, value: (g, r) => r.fail, sum: 'fail' },
  ];
  const random = reportGroups(fromYm, toYm, 'random'), joint = reportGroups(fromYm, toYm, 'joint');
  buildSheet(wb, {
    name: 'สุ่มตรวจสถานีบริการ', period, groups: random, emptyText: 'ไม่มีการออกสุ่มตรวจในช่วงเวลานี้',
    title: `แบบรายงานผลการปฏิบัติกรณีออกสุ่มตรวจสอบสถานีบริการหรือสถานที่เก็บน้ำมันเชื้อเพลิง${team}`,
    cols: [
      { header: 'ลำดับ', width: 6, merge: true, value: (g, r, i) => i + 1 },
      { header: 'ที่ตั้งสถานีบริการ', width: 57.4, merge: true, align: 'left', value: g => g.place },
      { header: 'ชนิดน้ำมันที่\nตรวจสอบ', width: 18, align: 'left', value: (g, r) => r.fuel },
      ...qty,
      { header: 'ผลการตรวจสอบ\nและหมายเหตุ', width: 33.9, merge: true, value: g => g.note },
    ],
  });
  buildSheet(wb, {
    name: 'ตรวจร่วมกับหน่วยอื่น', period, groups: joint, emptyText: 'ไม่มีการตรวจร่วมกับหน่วยอื่นในช่วงเวลานี้',
    title: `แบบรายงานผลการปฏิบัติการตรวจสอบคุณภาพน้ำมัน${team} กรณีปฏิบัติงานร่วมกับชุดปฏิบัติการของหน่วยอื่น`,
    cols: [
      { header: 'ลำดับ', width: 7, merge: true, value: (g, r, i) => i + 1 },
      { header: 'หน่วยงานร่วมปฏิบัติ\n(ถ้ามี)', width: 18.3, merge: true, align: 'left', valign: 'top', value: g => g.agency },
      { header: 'ประเภทที่ตรวจสอบ', width: 11.6, merge: true, align: 'left', valign: 'top', value: g => g.siteType },
      { header: 'ที่ตั้งสถานีบริการ', width: 60.3, merge: true, align: 'left', valign: 'top', value: g => g.place },
      { header: 'ชนิดน้ำมันที่ตรวจสอบ', width: 20.1, align: 'left', value: (g, r) => r.fuel },
      ...qty,
      { header: 'หมายเหตุ', width: 27.3, merge: true, value: g => g.note },
    ],
  });
  const buf = await wb.xlsx.writeBuffer();
  const [fy, fm] = fromYm.split('-').map(Number), [ty, tm] = toYm.split('-').map(Number);
  const short = `${TH_MONTHS[fm - 1]}${fromYm === toYm ? '' : '-' + TH_MONTHS[tm - 1]}${String((ty + 543) % 100)}`.replace(/\./g, '');
  const fname = `รายงานสถิติประจำเดือน${S.settings?.reportTeam ? '_' + S.settings.reportTeam : ''}_${short}.xlsx`.replace(/\s+/g, '');
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fname;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return { fname, random: random.length, joint: joint.length };
}

function reportCard() {
  const months = [];
  for (let m = 1; m <= 12; m++) months.push(`${S.year}-${String(m).padStart(2, '0')}`);
  const withData = [...new Set(S.cases.map(c => (c.date || '').slice(0, 7)))].filter(Boolean).sort();
  const now = todayISO().slice(0, 7);
  const def = withData.includes(now) ? now : (withData[withData.length - 1] || (now.startsWith(String(S.year)) ? now : months[0]));
  const opt = sel => months.map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${thMonth(m)}${withData.includes(m) ? '' : ' (ไม่มีเคส)'}</option>`).join('');
  return `<section class="card" id="report-card">
    <h2>รายงานสถิติประจำเดือน (Excel)</h2>
    <p class="small muted">ตามแบบรายงาน ชป.ตส.: ชีตสุ่มตรวจสถานีบริการ และชีตตรวจร่วมกับหน่วยอื่น นับ "ได้คุณภาพ/ไม่ได้คุณภาพ" จากการเทียบเกณฑ์ตามประกาศ ธพ.</p>
    <div class="grid2">
      <label class="field"><span>ตั้งแต่เดือน</span><select id="rep-from">${opt(def)}</select></label>
      <label class="field"><span>ถึงเดือน</span><select id="rep-to">${opt(def)}</select></label>
    </div>
    <p class="small" id="rep-preview"></p>
    <button class="btn primary" id="rep-go">ส่งออกไฟล์ Excel</button>
    ${isAdmin() && !S.settings?.reportTeam ? '<p class="small warn-text">ยังไม่ได้ตั้งชื่อชุดปฏิบัติการและผู้ตรวจรับรอง (ตั้งค่า › หน่วยงาน)</p>' : ''}
  </section>`;
}
function bindReportCard() {
  const from = $('#rep-from'), to = $('#rep-to'); if (!from) return;
  const preview = () => {
    if (to.value < from.value) to.value = from.value;
    const r = reportGroups(from.value, to.value, 'random'), j = reportGroups(from.value, to.value, 'joint');
    const n = [...r, ...j].reduce((t, g) => t + g.rows.reduce((u, x) => u + x.n, 0), 0);
    $('#rep-preview').textContent = `${monthTitle(from.value, to.value)}: สุ่มตรวจ ${r.length} แห่ง · ตรวจร่วม ${j.length} แห่ง · ${n} ตัวอย่าง`;
  };
  from.addEventListener('change', preview); to.addEventListener('change', preview); preview();
  $('#rep-go').addEventListener('click', async ev => {
    const b = ev.currentTarget; b.disabled = true; b.textContent = 'กำลังสร้างไฟล์…';
    try { const res = await exportMonthlyExcel(from.value, to.value); toast(`ส่งออก ${res.fname} แล้ว`); }
    catch (e) { toast('สร้างไฟล์ไม่สำเร็จ: ' + errText(e), 'error', 8000); }
    finally { b.disabled = false; b.textContent = 'ส่งออกไฟล์ Excel'; }
  });
}
