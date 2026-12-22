// ---------------------------------------------------------------- นำเข้าข้อมูลเดิมจาก AppSheet (เฉพาะแอดมิน)
// ไฟล์ข้อมูล (legacy-data.json) สร้างด้วย tools/convert_appsheet.py — มีเคส ตัวอย่าง และรายการภาพพร้อม SHA-256
// ภาพอ่านจากไฟล์ zip ที่ดาวน์โหลดจาก Google Drive บนเครื่องผู้ใช้ และต้องมี SHA-256 ตรงกับรายการจึงนำเข้า
const IMP = { data: null, files: new Map(), running: false };
const IMPORT_BATCH_BYTES = 4.5 * 1024 * 1024;

function importSection() {
  return `<details class="card" id="import-card"><summary><h2>นำเข้าข้อมูลเดิมจาก AppSheet</h2></summary>
    <p class="small">ควรทำบนคอมพิวเตอร์ (Chrome) ที่อินเทอร์เน็ตเสถียร และเปิดหน้านี้ค้างไว้จนเสร็จ นำเข้าซ้ำได้: รายการที่มีอยู่แล้วจะถูกข้าม ไม่สร้างซ้ำและไม่เขียนทับ</p>
    <div class="imp-steps">
      <label class="btn"><input type="file" id="imp-json" accept=".json,application/json" hidden>1. เลือกไฟล์ข้อมูล (legacy-data.json)</label>
      <label class="btn"><input type="file" id="imp-zip" accept=".zip,application/zip" multiple hidden>2. เลือกไฟล์ zip ภาพจาก Google Drive</label>
    </div>
    <div id="imp-status" class="small"></div>
    <button class="btn primary" id="imp-go" disabled>3. เริ่มนำเข้า</button>
    <div class="progress" id="imp-progress" hidden><div class="progress-bar"></div></div>
    <p id="imp-log" class="small" role="status"></p>
  </details>`;
}

function loadScriptOnce(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[data-src="${src}"]`)) return res();
    const s = document.createElement('script');
    s.src = src; s.dataset.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลดตัวอ่านไฟล์ zip ไม่ได้ ลองใหม่ขณะออนไลน์'));
    document.head.appendChild(s);
  });
}
// path ใน zip อาจมีโฟลเดอร์ครอบ: ตัดให้เริ่มที่ Data_Images/ หรือ Sample_Images/
const legacyKey = name => { const m = /(Data_Images|Sample_Images)\/[^/]+$/.exec(name); return m ? m[0] : null; };
function u8ToBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

function drawImportStatus() {
  const el = $('#imp-status'); if (!el) return;
  const d = IMP.data, lines = [];
  if (d) {
    lines.push(`ข้อมูล: <b>${d.cases.length}</b> เคส · <b>${d.samples.length}</b> ตัวอย่าง · ภาพ <b>${d.photos.length}</b> ภาพ (${thDate(d.range?.[0])} – ${thDate(d.range?.[1])})`);
    if (IMP.files.size) {
      const found = d.photos.filter(p => IMP.files.has(p.legacyPath)).length;
      lines.push(`พบภาพในไฟล์ zip <b>${found}</b> จาก ${d.photos.length} ภาพ${found < d.photos.length ? ` <span class="warn-text">(ขาด ${d.photos.length - found} ภาพ จะนำเข้าเฉพาะข้อมูลของภาพที่ขาด ภายหลังเลือก zip ที่เหลือแล้วนำเข้าซ้ำได้)</span>` : ' ✓'}`);
    } else lines.push('<span class="muted">ยังไม่ได้เลือกไฟล์ zip ภาพ (นำเข้าเฉพาะข้อมูลได้ แล้วค่อยนำเข้าภาพภายหลัง)</span>');
  }
  el.innerHTML = lines.map(l => `<p>${l}</p>`).join('');
  $('#imp-go').disabled = !d || IMP.running;
}

function bindImport() {
  const card = $('#import-card'); if (!card) return;
  drawImportStatus();
  $('#imp-json').addEventListener('change', async e => {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.format !== 'pnm07-legacy/2' || !Array.isArray(d.cases)) throw new Error('ไม่ใช่ไฟล์นำเข้าของแอปนี้');
      IMP.data = d; drawImportStatus();
    } catch (err) { toast('อ่านไฟล์ข้อมูลไม่ได้: ' + err.message, 'error', 7000); }
  });
  $('#imp-zip').addEventListener('change', async e => {
    const files = [...(e.target.files || [])]; if (!files.length) return;
    $('#imp-log').textContent = 'กำลังเปิดไฟล์ zip…';
    try {
      await loadScriptOnce('vendor/jszip/jszip.min.js');
      for (const f of files) {
        const z = await window.JSZip.loadAsync(f);
        z.forEach((name, entry) => { const k = legacyKey(name); if (k && !entry.dir) IMP.files.set(k, entry); });
      }
      $('#imp-log').textContent = `เปิดไฟล์ zip แล้ว ${files.length} ไฟล์ (${IMP.files.size} ภาพ)`;
    } catch (err) { $('#imp-log').textContent = ''; toast('เปิดไฟล์ zip ไม่ได้: ' + err.message, 'error', 7000); }
    drawImportStatus();
  });
  $('#imp-go').addEventListener('click', runImport);
}

async function runImport() {
  const d = IMP.data; if (!d || IMP.running) return;
  if (!navigator.onLine) { toast('ต้องออนไลน์ระหว่างนำเข้า', 'error'); return; }
  if (!await confirmBox('เริ่มนำเข้าข้อมูลเดิม', `นำเข้า ${d.cases.length} เคส ${d.samples.length} ตัวอย่าง${IMP.files.size ? ` และภาพที่พบในไฟล์ zip` : ''} ระหว่างนี้อย่าปิดหรือเปลี่ยนหน้า`, 'เริ่มนำเข้า')) return;
  IMP.running = true; drawImportStatus();
  const log = $('#imp-log'), prog = $('#imp-progress'), bar = prog.querySelector('.progress-bar');
  prog.hidden = false;
  const setProg = (done, total, msg) => { bar.style.width = `${total ? Math.round(done / total * 100) : 0}%`; log.textContent = msg; };
  const guard = e => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', guard);
  let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { /* ไม่เป็นไร */ }
  const now = Date.now();
  const res = { cases: 0, samples: 0, photos: 0, skipped: 0, missing: 0, mismatch: 0 };
  try {
    // 1) เคสและตัวอย่าง (ข้ามรายการที่มีอยู่แล้ว)
    setProg(0, 1, 'กำลังตรวจรายการที่มีอยู่แล้ว…');
    const have = async col => new Set((await getDocs(query(collection(db, col), where('source', '==', 'appsheet')))).docs.map(x => x.id));
    const haveCases = await have('cases'), haveSamples = await have('samples');
    const meta = { importedAt: now, importedBy: S.member.uid, importedByName: S.member.name, createdAt: now, createdBy: S.member.uid, createdByName: 'ข้อมูลเดิม AppSheet' };
    const ops = [];
    for (const c of d.cases) if (!haveCases.has(c.id)) { const x = { ...c }; delete x.id; ops.push({ col: 'cases', id: c.id, data: stamp({ ...x, ...meta }) }); res.cases++; }
    for (const s of d.samples) if (!haveSamples.has(s.id)) { const x = { ...s }; delete x.id; ops.push({ col: 'samples', id: s.id, data: stamp({ ...x, ...meta }) }); res.samples++; }
    for (let i = 0; i < ops.length; i += 400) {
      setProg(i, ops.length, `บันทึกเคสและตัวอย่าง ${Math.min(i + 400, ops.length)}/${ops.length}`);
      await commit(ops.slice(i, i + 400));
    }
    // 2) ภาพ: ตรวจ SHA-256 กับรายการ แล้วเขียนเป็นชุดตามขนาด
    const list = d.photos;
    let batch = [], size = 0;
    const flush = async () => { if (batch.length) { await commit(batch); batch = []; size = 0; } };
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (i % 5 === 0) setProg(i, list.length, `ภาพ ${i + 1}/${list.length} · นำเข้าแล้ว ${res.photos} · ข้าม ${res.skipped}`);
      const entry = IMP.files.get(p.legacyPath);
      if (!entry) { res.missing++; continue; }
      const snap = await getDoc(doc(db, 'photos', p.id)).catch(() => null);
      if (snap && snap.exists()) { res.skipped++; continue; }
      const bytes = await entry.async('uint8array');
      const h = await sha256Hex(bytes);
      if (p.sha256 && h !== p.sha256) { res.mismatch++; continue; }
      const data = `data:${p.mime || 'image/jpeg'};base64,${u8ToBase64(bytes)}`;
      batch.push({ col: 'photos', id: p.id, data: {
        data, sha256: h, bytes: bytes.length, width: p.width || null, height: p.height || null, mime: p.mime || 'image/jpeg',
        legacy: true, legacyPath: p.legacyPath, originalName: p.legacyPath.split('/').pop(), originalBytes: bytes.length,
        caseId: p.caseId, sampleId: p.sampleId || null, slot: p.slot, label: p.label || null, takenAt: null,
        createdAt: now, createdBy: S.member.uid, createdByName: S.member.name, importedAt: now,
      } });
      size += data.length; res.photos++;
      if (size >= IMPORT_BATCH_BYTES || batch.length >= 400) await flush();
    }
    await flush();
    await commit([auditOp({ action: 'import', col: 'cases', docId: '-', summary: `นำเข้าข้อมูลเดิมจาก AppSheet: เคส ${res.cases} · ตัวอย่าง ${res.samples} · ภาพ ${res.photos}${res.skipped ? ` · ข้ามภาพที่มีแล้ว ${res.skipped}` : ''}${res.missing ? ` · ไม่พบภาพ ${res.missing}` : ''}${res.mismatch ? ` · ภาพ hash ไม่ตรง ${res.mismatch}` : ''}` })]);
    setProg(1, 1, '');
    log.innerHTML = `<span class="ok-text">✓ นำเข้าเสร็จ</span> เคสใหม่ ${res.cases} · ตัวอย่างใหม่ ${res.samples} · ภาพ ${res.photos}`
      + (res.skipped ? ` · ข้ามภาพที่มีอยู่แล้ว ${res.skipped}` : '')
      + (res.missing ? ` · <span class="warn-text">ไม่พบภาพใน zip ${res.missing}</span>` : '')
      + (res.mismatch ? ` · <span class="bad-text">ภาพ SHA-256 ไม่ตรงกับรายการ ${res.mismatch} (ไม่ได้นำเข้า)</span>` : '');
    if (d.range?.[0]) toast(`ข้อมูลเดิมอยู่ในปี พ.ศ. ${beYear(+d.range[0].slice(0, 4))}–${beYear(+d.range[1].slice(0, 4))} เลือกปีในหน้ารายการเพื่อดู`, 'info', 7000);
  } catch (err) {
    log.innerHTML = `<span class="bad-text">นำเข้าไม่สำเร็จ: ${esc(errText(err))}</span> — กดเริ่มนำเข้าอีกครั้งเพื่อทำต่อ (รายการที่เสร็จแล้วจะถูกข้าม)`;
  } finally {
    IMP.running = false; drawImportStatus();
    window.removeEventListener('beforeunload', guard);
    try { await lock?.release(); } catch { /* ไม่เป็นไร */ }
  }
}

// ---------- ปิดเคสเดิมจาก AppSheet ที่ยังรอผล (แอดมิน) ----------
function legacyStatusSection() {
  return `<section class="card" id="legacy-status-card"><h2>เคสเดิมจาก AppSheet</h2>
    <p class="small muted">เปลี่ยนเคสเดิมที่ยังเป็น "รอผลการตรวจ" ทั้งหมดเป็น "บันทึกผลแล้ว" และล็อกเคส ทุกเคสที่เปลี่ยนจะถูกบันทึกในประวัติการแก้ไข</p>
    <div id="legacy-status-out" class="small"><button class="btn sm" id="legacy-status-check">ตรวจนับเคสที่ยังรอผล</button></div>
  </section>`;
}
function bindLegacyStatus() {
  const box = $('#legacy-status-out'); if (!box) return;
  const check = async () => {
    box.innerHTML = '<span class="muted">กำลังตรวจนับ…</span>';
    try {
      const [cs, ss] = await Promise.all([
        getDocs(query(collection(db, 'cases'), where('source', '==', 'appsheet'))),
        getDocs(query(collection(db, 'samples'), where('source', '==', 'appsheet'))),
      ]);
      const cases = cs.docs.map(withId), samples = ss.docs.map(withId);
      const wait = cases.filter(c => (c.status || STATUS.WAIT) !== STATUS.DONE || !c.locked);
      if (!cases.length) { box.innerHTML = 'ยังไม่มีเคสเดิมในระบบ (นำเข้าข้อมูลเดิมก่อน)'; return; }
      if (!wait.length) { box.innerHTML = `<span class="ok-text">✓ เคสเดิมทั้ง ${cases.length} เคสเป็น "บันทึกผลแล้ว" และล็อกแล้ว</span>`; return; }
      const noResult = samples.filter(s => wait.some(c => c.id === s.caseId) && !sampleHasResults(s)).length;
      box.innerHTML = `<p>เคสเดิมทั้งหมด ${cases.length} เคส · ยังรอผลหรือยังไม่ล็อก <b>${wait.length}</b> เคส${noResult ? ` (ในจำนวนนี้มี ${noResult} ตัวอย่างที่ไม่มีค่าผลตรวจ)` : ''}</p>
        <button class="btn primary" id="legacy-status-go">เปลี่ยน ${wait.length} เคสเป็น "บันทึกผลแล้ว"</button>`;
      $('#legacy-status-go').addEventListener('click', async ev => {
        if (!await confirmBox('ปิดเคสเดิม', `เปลี่ยนสถานะ ${wait.length} เคสเดิมจาก AppSheet เป็น "บันทึกผลแล้ว" และล็อกเคส${noResult ? `<br>มี ${noResult} ตัวอย่างที่ไม่มีค่าผลตรวจ จะถูกปิดไปด้วย` : ''}`, 'เปลี่ยนสถานะ')) return;
        ev.target.disabled = true;
        const ops = [];
        for (const c of wait) {
          const after = stamp({ ...c, status: STATUS.DONE, locked: true }); delete after.id; delete after.serverAt;
          ops.push({ col: 'cases', id: c.id, data: after });
          ops.push(auditOp({ action: 'lock', col: 'cases', docId: c.id, caseId: c.id, summary: `ปิดเคสเดิมจาก AppSheet ${c.caseNo}: เปลี่ยนเป็นบันทึกผลแล้วและล็อก (สั่งโดยแอดมิน)`, changes: diff(c, after) }));
          for (const s of samples.filter(x => x.caseId === c.id)) {
            const sa = stamp({ ...s, status: STATUS.DONE, locked: true }); delete sa.id; delete sa.serverAt;
            ops.push({ col: 'samples', id: s.id, data: sa });
          }
        }
        try {
          for (let i = 0; i < ops.length; i += 400) {
            box.querySelector('p').textContent = `กำลังบันทึก ${Math.min(i + 400, ops.length)}/${ops.length} รายการ…`;
            await commit(ops.slice(i, i + 400));
          }
          toast(`เปลี่ยน ${wait.length} เคสเป็นบันทึกผลแล้ว`);
          check();
        } catch (err) { box.innerHTML = `<span class="bad-text">ไม่สำเร็จ: ${esc(errText(err))}</span>`; }
      });
    } catch (err) { box.innerHTML = `<span class="bad-text">${esc(errText(err))}</span>`; }
  };
  $('#legacy-status-check').addEventListener('click', check);
}
