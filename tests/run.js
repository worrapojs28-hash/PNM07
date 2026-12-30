// ทดสอบทั้งระบบด้วย Playwright + mock Firebase
// ใช้: node tests/run.js   (ต้องรัน python3 build.py ก่อน)
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.env.SHOTS || path.join(__dirname, 'shots');
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/PNM07\//, '/');
  if (p === '/' || p === '') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const BASE = 'http://localhost:8790/PNM07/';
const mock = n => fs.readFileSync(path.join(__dirname, 'mock', n), 'utf8');
let failures = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failures++; };

(async () => {
  await new Promise(r => server.listen(8790, r));
  // ใช้ locale UTF-8 เพื่อให้ชื่อไฟล์ภาษาไทยที่ดาวน์โหลดไม่ถูกเปลี่ยนเป็น "download"
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, geolocation: { latitude: 13.8199, longitude: 100.0621 }, permissions: ['geolocation'], serviceWorkers: 'block' });
  const errors = [];
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => {
    const name = r.request().url().split('/').pop();
    r.fulfill({ contentType: 'text/javascript', body: mock(name) });
  });
  await ctx.route('**/firebase-config.js', r => r.fulfill({ contentType: 'text/javascript', body: 'export const firebaseConfig = { apiKey: "test", projectId: "test" };' }));
  await ctx.route(/tile\.openstreetmap\.org|fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push('pageerror: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  const shot = n => p.screenshot({ path: path.join(OUT, n + '.png'), fullPage: false });
  const fillSheet = async (sel, v) => p.fill(`.sheet ${sel}`, v);
  const photo = path.join(OUT, 'photo.jpg');
  if (!fs.existsSync(photo)) {
    // JPEG เล็ก ๆ สำหรับทดสอบ
    const b64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    fs.writeFileSync(photo, Buffer.from(b64, 'base64'));
  }

  console.log('1) ผู้ดูแลคนแรก');
  await p.goto(BASE);
  await p.evaluate(() => localStorage.clear());
  await p.goto(BASE);
  await p.waitForSelector('#login');
  await p.click('#lg-toggle');
  await p.fill('[name=name]', 'ร.ต.อ. ผู้ดูแล ทดสอบ');
  await p.fill('[name=email]', 'admin@test.go.th');
  await p.fill('[name=pw]', 'secret123');
  await p.click('#lg-btn');
  await p.waitForSelector('#btn-claim');
  await shot('01-claim');
  await p.click('#btn-claim');
  await p.waitForSelector('.tabs');
  await p.waitForSelector('.count, .empty');
  ok(await p.isVisible('#fab'), 'แอดมินเห็นปุ่ม + เก็บตัวอย่างใหม่');
  ok((await p.textContent('#sync')).includes('ซิงก์แล้ว'), 'สถานะซิงก์แล้ว');

  console.log('2) ตั้งค่า: เชิญผู้ใช้ และเกณฑ์');
  await p.click('a[data-tab=settings]');
  await p.waitForSelector('#crit-list table');
  ok((await p.textContent('#crit-list')).includes('Diesel (B7)'), 'แสดงตารางเกณฑ์ตามประกาศ');
  for (const [email, role] of [['officer@test.go.th', 'officer'], ['boss@test.go.th', 'commander']]) {
    await p.fill('#invite-form [name=email]', email);
    await p.selectOption('#invite-form [name=role]', role);
    await p.click('#invite-form button[type=submit]');
    await p.waitForFunction(e => document.querySelector('#invites')?.textContent.includes(e), email);
  }
  ok(true, 'เชิญเจ้าหน้าที่และผู้บังคับบัญชาแล้ว');
  await shot('02-settings');

  console.log('3) เคสใหม่ + ตัวอย่าง (วันนี้)');
  await p.click('a[data-tab=cases]');
  await p.click('#fab');
  await p.waitForSelector('.sheet #case-form');
  await fillSheet('[name=station]', 'สถานีทดสอบ 99 ม.1');
  await p.selectOption('.sheet #sel-prov', 'นครปฐม');
  await p.selectOption('.sheet #sel-dist', { index: 1 });
  await p.selectOption('.sheet #sel-sub', { index: 1 });
  await p.click('.sheet #btn-gps');
  await p.waitForFunction(() => document.querySelector('.sheet [name=lat]').value !== '');
  await p.setInputFiles('.sheet [data-case-file][data-src=camera]', photo);
  await p.waitForSelector('.sheet #case-photos .ph img[src]');
  const photo2 = path.join(OUT, 'photo2.jpg'); fs.copyFileSync(photo, photo2);
  ok(await p.evaluate(() => { const g = document.querySelector('.sheet [data-case-file][data-src=gallery]'); return g && !g.hasAttribute('capture') && g.multiple; }), 'ปุ่มคลังภาพไม่บังคับเปิดกล้อง และเลือกได้หลายภาพ');
  await p.setInputFiles('.sheet [data-case-file][data-src=gallery]', [photo, photo2]);
  await p.waitForFunction(() => document.querySelectorAll('.sheet #case-photos .ph img[src]').length === 3);
  ok(true, 'เพิ่มภาพจากคลังภาพ 2 ภาพพร้อมกันได้ (รวม 3 ภาพ)');
  ok(await p.isVisible('.sheet .leaflet-marker-icon'), 'หมุดบนแผนที่ในฟอร์ม');
  await shot('03-case-form');
  await p.click('.sheet #case-form button[type=submit]');
  await p.waitForSelector('.sheet #sample-form');
  await p.selectOption('.sheet #sel-fuel', 'Gasohol 95');
  await fillSheet('[name=r_ron]', '93.1');
  await fillSheet('[name=r_ethanol]', '9.4');
  await fillSheet('[name=sealNo]', 'S-000123');
  await p.selectOption('.sheet [name=color]', 'ส้ม');
  await p.setInputFiles('.sheet [data-file=ron][data-src=camera]', photo);
  await p.waitForSelector('.sheet [data-pick=ron] img[src]');
  await p.setInputFiles('.sheet [data-file=color][data-src=gallery]', photo2);
  await p.waitForSelector('.sheet [data-pick=color] img[src]');
  ok((await p.textContent('.sheet [data-pick=color]')).includes('เลือกใหม่'), 'ภาพสีน้ำมันเลือกจากคลังภาพได้');
  await shot('04-sample-form');
  await p.click('.sheet #sample-form button[type=submit]');
  await p.waitForSelector('.sheet-wrap', { state: 'detached' });
  await p.click('#fab');
  await p.waitForSelector('.sheet #sample-form');
  await p.selectOption('.sheet #sel-fuel', 'Diesel (B7)');
  await fillSheet('[name=r_api]', '0.8231');
  await fillSheet('[name=r_flash]', '65.8');
  await fillSheet('[name=r_sulfur]', '5.46');
  await fillSheet('[name=r_fame]', '6.0');
  await p.click('.sheet #sample-form button[type=submit]');
  await p.waitForSelector('.sheet-wrap', { state: 'detached' });
  await p.waitForFunction(() => document.querySelectorAll('.sample').length === 2);
  const caseText = await p.textContent('#view');
  ok(caseText.includes('ไม่เป็นไปตามเกณฑ์ 1 รายการ'), 'G95 RON 93.1 ไม่เป็นไปตามเกณฑ์ (≥95)');
  ok(caseText.includes('เป็นไปตามเกณฑ์ทุกรายการที่ตรวจ (4)'), 'B7 FAME 6.0 ผ่านเกณฑ์หลัก 5–7 (วันนี้)');
  ok(caseText.includes('S-000123'), 'แสดงเลขซีล');
  ok(!/\d{2}:\d{2} น\./.test(caseText), 'ไม่มีเวลาในหน้าเคส (บันทึกเฉพาะวันที่)');
  await shot('05-case');

  console.log('4) ตรวจ Hash, ส่งมอบ, ล็อก');
  await p.click('button.linkbtn[data-photo]');
  await p.click('[data-verify]');
  await p.waitForSelector('.verify-out span');
  ok((await p.textContent('.verify-out')).includes('ตรงกับ'), 'ค่า SHA-256 ตรงกัน');
  await p.click('.modal [data-close]');
  await p.click('.sample .ph');
  await p.waitForSelector('[data-verify]');
  ok((await p.textContent('.modal')).includes('เลือกจากคลังภาพในมือถือ'), 'หน้าต่างภาพระบุว่าเลือกจากคลังภาพ');
  await p.click('.modal [data-close]');
  await p.click('#btn-custody');
  await p.waitForSelector('.sheet #cus-form');
  await fillSheet('[name=to]', 'ด.ต. ผู้รับ');
  await p.waitForTimeout(350);
  await p.locator('.sheet #sig-from').scrollIntoViewIfNeeded();
  const bb = await (await p.$('.sheet #sig-from')).boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + 40); await p.mouse.down(); await p.mouse.move(bb.x + 150, bb.y + 90, { steps: 6 }); await p.mouse.up();
  await p.click('.sheet #cus-form button[type=submit]');
  await p.waitForSelector('.timeline li');
  ok(await p.isVisible('.sigs img'), 'แสดงลายมือชื่อในการส่งมอบ');
  await p.click('#btn-lock');
  await p.click('.modal [data-ok]');
  await p.waitForFunction(() => document.querySelector('.case-head .pill')?.textContent.includes('บันทึกผลแล้ว'));
  ok(true, 'ล็อกเคสแล้ว');
  const caseHash = await p.evaluate(() => location.hash);

  console.log('5) เกณฑ์ตามช่วงวันที่ (เม.ย. 2569: FAME 6.6–7.0)');
  await p.click('a[data-tab=cases]');
  await p.click('#fab');
  await p.waitForSelector('.sheet #case-form');
  await fillSheet('[name=date]', '2026-04-01');
  await p.dispatchEvent('.sheet [name=date]', 'change');
  ok((await p.inputValue('.sheet [name=caseNo]')).startsWith('SCDC7-69-04-'), 'รันเลขเคสตามเดือนของวันที่');
  await fillSheet('[name=station]', 'สถานีทดสอบ เม.ย.');
  await fillSheet('[name=lat]', '13.6'); await fillSheet('[name=lng]', '99.8');
  await p.click('.sheet #case-form button[type=submit]');
  await p.waitForSelector('.sheet #sample-form');
  await p.selectOption('.sheet #sel-fuel', 'Diesel (B7)');
  ok((await p.textContent('.sheet [data-test=fame]')).includes('6.6–7'), 'ฟอร์มแสดงเกณฑ์ FAME 6.6–7 สำหรับวันที่ 1 เม.ย. 2569');
  await fillSheet('[name=r_fame]', '6.0');
  await p.click('.sheet #sample-form button[type=submit]');
  await p.waitForSelector('.sheet-wrap', { state: 'detached' });
  await p.waitForSelector('.sample');
  ok((await p.textContent('#view')).includes('ต่ำกว่าเกณฑ์'), 'FAME 6.0 ต่ำกว่าเกณฑ์ในช่วง 14 มี.ค.–13 ก.ย. 2569');

  console.log('6) แผนที่ สถิติ รายงาน');
  await p.click('a[data-tab=map]');
  await p.waitForSelector('#map-main .leaflet-interactive');
  ok((await p.textContent('#map-count')).includes('แสดง 2 จาก 2'), 'แผนที่แสดงหมุดครบ 2 เคส');
  await shot('06-map');
  await p.click('#map-main .leaflet-interactive >> nth=0', { force: true });
  await p.waitForSelector('.leaflet-popup-content');
  ok((await p.textContent('.leaflet-popup-content')).includes('เปิดเคส'), 'ป๊อปอัปหมุดมีลิงก์เปิดเคส');
  await p.click('a[data-tab=stats]');
  await p.waitForSelector('.kpis');
  ok((await p.textContent('.kpis')).includes('2'), 'สถิติแสดงจำนวนเคส');
  await shot('07-stats');
  await p.goto(BASE + caseHash.replace('case-', 'report-'));
  await p.waitForSelector('.report');
  await p.waitForTimeout(400);
  ok((await p.textContent('.report')).includes('เกณฑ์อ้างอิง'), 'รายงานระบุประกาศที่ใช้เทียบเกณฑ์');
  await p.screenshot({ path: path.join(OUT, '08-report.png'), fullPage: true });

  console.log('7) ผู้ดูแลแก้เกณฑ์');
  await p.goto(BASE + '#settings');
  await p.waitForSelector('#crit-list [data-crit]');
  await p.click('#crit-add');
  await p.waitForSelector('.sheet #crit-form');
  await p.selectOption('.sheet [name=fuel]', 'Diesel (B7)');
  await p.selectOption('.sheet [name=test]', 'fame');
  await fillSheet('[name=min]', '6.6'); await fillSheet('[name=max]', '7');
  await fillSheet('[name=from]', '2026-10-01');
  await fillSheet('[name=ref]', 'ทดสอบ ประกาศใหม่');
  await p.click('.sheet #crit-form button[type=submit]');
  await p.waitForFunction(() => document.querySelector('#crit-list').textContent.includes('ทดสอบ ประกาศใหม่'));
  await p.goto(BASE + caseHash);
  await p.waitForSelector('.sample');
  ok((await p.textContent('#view')).includes('ไม่เป็นไปตามเกณฑ์ 1 รายการ') && (await p.textContent('#view')).match(/ไม่เป็นไปตามเกณฑ์/g).length >= 2, 'เกณฑ์ใหม่ (ต.ค. 2569) มีผลกับเคสวันนี้: B7 FAME 6.0 ไม่ผ่าน');
  ok(await p.isVisible('#btn-unlock'), 'แอดมินเห็นปุ่มปลดล็อก');
  // แก้วันที่ของเคสที่มีภาพ แล้วต้องบันทึกได้ (เคยล้มเพราะประวัติการแก้ไขมี array ซ้อน array)
  await p.click('#btn-edit');
  await p.waitForSelector('.sheet #case-form');
  const oldDate = await p.inputValue('.sheet [name=date]');
  const newDate = oldDate.slice(0, 8) + (oldDate.slice(8) === '01' ? '02' : '01');
  await fillSheet('[name=date]', newDate);
  await p.click('.sheet #case-form button[type=submit]');
  await p.waitForSelector('.sheet-wrap', { state: 'detached', timeout: 5000 }).catch(() => {});
  ok(!(await p.isVisible('.sheet #case-form')), 'แก้วันที่เคสที่มีภาพแล้วกดบันทึกได้ (ฟอร์มปิด)');
  await p.waitForFunction(d => document.querySelector('.case-head')?.textContent.includes(String(+d.slice(8))), newDate);
  ok(await p.evaluate(id => window.__store.get('cases/' + id).photos.length === 3, caseHash.replace('#case-', '')), 'ภาพในเคสยังอยู่หลังแก้ไข');
  await p.click('#audit-box summary');
  await p.waitForFunction(() => document.querySelector('#audit-list')?.textContent.includes('แก้ไขข้อมูลเคส'));
  ok(true, 'ประวัติการแก้ไขบันทึกการแก้วันที่');

  console.log('8) เจ้าหน้าที่ (รับเชิญ)');
  await p.goto(BASE + '#settings');
  await p.waitForSelector('#btn-logout');
  await p.click('#btn-logout');
  await p.waitForSelector('#login');
  await p.click('#lg-toggle');
  await p.fill('[name=name]', 'ด.ต. เจ้าหน้าที่ ทดสอบ'); await p.fill('[name=email]', 'officer@test.go.th'); await p.fill('[name=pw]', 'secret123');
  await p.click('#lg-btn');
  await p.waitForSelector('#btn-send');
  await p.click('#btn-send');
  await p.click('#btn-done');
  await p.waitForTimeout(200);
  ok(await p.isVisible('#btn-done'), 'ยังไม่ยืนยันอีเมล: ยังเข้าไม่ได้');
  await p.evaluate(() => window.__mockVerify('officer@test.go.th'));
  await p.click('#btn-done');
  await p.waitForSelector('.tabs').catch(async e => { await shot('dbg-officer'); console.log(await p.textContent('#app')); throw e; });
  await p.waitForSelector('.case').catch(async e => { await shot('dbg-officer2'); console.log(await p.textContent('#app'), errors); throw e; });
  ok(await p.isVisible('#fab'), 'เจ้าหน้าที่เห็นปุ่ม +');
  await p.goto(BASE + caseHash); await p.waitForSelector('.case-head');
  ok(!(await p.isVisible('#btn-edit')) && !(await p.isVisible('#btn-unlock')), 'เคสล็อก: เจ้าหน้าที่แก้ไข/ปลดล็อกไม่ได้');
  await p.goto(BASE + '#settings'); await p.waitForSelector('#settings-root');
  ok(!(await p.isVisible('#invite-form')) && !(await p.isVisible('#crit-add')), 'เจ้าหน้าที่ไม่เห็นส่วนผู้ดูแลระบบ');

  console.log('9) ออฟไลน์');
  await ctx.setOffline(true);
  await p.evaluate(() => { window.__offline = true; window.dispatchEvent(new Event('offline')); });
  await p.click('a[data-tab=cases]');
  await p.click('#fab');
  await p.waitForSelector('.sheet #case-form');
  await fillSheet('[name=station]', 'สถานีออฟไลน์');
  await p.click('.sheet #case-form button[type=submit]');
  await p.waitForSelector('.sheet #sample-form');
  await p.click('.sheet [data-sheet-close]');
  await p.waitForTimeout(300);
  const syncOff = await p.textContent('#sync');
  ok(/ออฟไลน์ · รอส่ง \d/.test(syncOff), 'แถบสถานะ: ' + syncOff);
  await shot('09-offline');
  await ctx.setOffline(false);
  await p.evaluate(() => { window.__goOnline(); window.dispatchEvent(new Event('online')); });
  await p.waitForFunction(() => document.querySelector('#sync').textContent.includes('ซิงก์แล้ว'));
  ok(true, 'กลับมาออนไลน์: ซิงก์แล้ว');

  console.log('10) ผู้บังคับบัญชา (ดูอย่างเดียว)');
  await p.goto(BASE + '#settings'); await p.waitForSelector('#btn-logout');
  await p.click('#btn-logout'); await p.waitForSelector('#login');
  await p.click('#lg-toggle');
  await p.fill('[name=name]', 'พ.ต.อ. ผู้บังคับบัญชา'); await p.fill('[name=email]', 'boss@test.go.th'); await p.fill('[name=pw]', 'secret123');
  await p.click('#lg-btn');
  await p.waitForSelector('#btn-done');
  await p.evaluate(() => window.__mockVerify('boss@test.go.th'));
  await p.click('#btn-done');
  await p.waitForSelector('.case');
  ok(!(await p.isVisible('#fab')), 'ผู้บังคับบัญชาไม่เห็นปุ่ม +');
  await p.goto(BASE + caseHash); await p.waitForSelector('.case-head');
  ok(!(await p.isVisible('#btn-custody')) && !(await p.isVisible('[data-edit-sample]')), 'ผู้บังคับบัญชาไม่มีปุ่มแก้ไข/ส่งมอบ');
  ok(await p.isVisible('.sample'), 'ผู้บังคับบัญชาเห็นผลตรวจ');
  await p.click('a[data-tab=map]'); await p.waitForSelector('#map-main .leaflet-interactive');
  ok(true, 'ผู้บังคับบัญชาเห็นแผนที่');

  console.log('10b) แอดมินอัปเดตเกณฑ์ตามประกาศฉบับที่ 8');
  await p.goto(BASE + '#settings'); await p.waitForSelector('#btn-logout');
  await p.click('#btn-logout'); await p.waitForSelector('#login');
  await p.fill('[name=email]', 'admin@test.go.th'); await p.fill('[name=pw]', 'secret123');
  await p.click('#lg-btn');
  await p.waitForSelector('.tabs');
  await p.evaluate(() => {
    const s = window.__store.get('meta/settings');
    s.criteria = s.criteria.filter(r => r.id !== 'b7-fame-2569c' && r.id !== 'b20-fame-2569')
      .map(r => (r.id === 'b7-fame-2569b' ? { ...r, ref: 'มติ กบง. (เดิม)', verified: false } : r));
    delete s.specVersion;
    window.__store.set('meta/settings', s); window.__mockNotify();
  });
  await p.goto(BASE + '#cases');
  await p.waitForSelector('.notice-link');
  ok(true, 'แอดมินเห็นแจ้งเตือนเกณฑ์ใหม่ในหน้ารายการ');
  await p.click('.notice-link');
  await p.waitForSelector('#spec-apply');
  await p.click('#spec-apply');
  await p.waitForFunction(() => !document.querySelector('#spec-apply') && document.querySelector('#crit-list')?.textContent.includes('19–20'));
  const crit = await p.textContent('#crit-list');
  ok(crit.includes('(ฉบับที่ 8) พ.ศ. 2569') && !crit.includes('มติ กบง. (เดิม)'), 'อัปเดตแถว FAME เป็นประกาศฉบับที่ 8 แล้ว');
  ok(crit.includes('ทดสอบ ประกาศใหม่'), 'เกณฑ์ที่แอดมินเพิ่มเองยังอยู่');
  ok(await p.evaluate(() => window.__store.get('meta/settings').specVersion === 1), 'บันทึกเลขชุดเกณฑ์แล้ว');

  console.log('10c) นำเข้าข้อมูลเดิม (ข้อมูลจำลอง)');
  const fx = path.join(OUT, 'legacy-fixture');
  fs.mkdirSync(fx, { recursive: true });
  require('child_process').execFileSync('python3', ['-I', '-c', `
import json, zipfile, hashlib, io, sys
from PIL import Image
out = sys.argv[1]
def jpg(color):
    b = io.BytesIO(); Image.new('RGB', (80, 60), color).save(b, 'JPEG', quality=80); return b.getvalue()
imgs = {'Data_Images/T-1.Pic1.jpg': jpg((200, 40, 40)), 'Sample_Images/s1.Pic RON.jpg': jpg((40, 200, 40)), 'Sample_Images/s1.Pic สี.jpg': jpg((240, 140, 20))}
with zipfile.ZipFile(out + '/photos.zip', 'w') as z:
    for k, v in imgs.items(): z.writestr('โฟลเดอร์ AppSheet/' + k, v)
    z.writestr('โฟลเดอร์ AppSheet/Data_Images/T-2.Pic1.jpg', jpg((10, 10, 10)))
def ph(pid, path, slot, label, cid, sid, sha=None):
    b = imgs.get(path, b'')
    return {'id': pid, 'legacyPath': path, 'slot': slot, 'label': label, 'caseId': cid, 'sampleId': sid, 'caseNo': 'SCDC7-68-07-001',
            'sha256': sha or hashlib.sha256(b).hexdigest(), 'bytes': len(b), 'mime': 'image/jpeg', 'width': 80, 'height': 60}
photos = [ph('lg-a1', 'Data_Images/T-1.Pic1.jpg', 'case', 'ภาพที่ 1 (AppSheet)', 'legacy-c1', None),
          ph('lg-a2', 'Sample_Images/s1.Pic RON.jpg', 'ron', 'ค่า RON', 'legacy-c1', 'legacy-s1'),
          ph('lg-a3', 'Sample_Images/s1.Pic สี.jpg', 'color', 'ภาพสีน้ำมัน', 'legacy-c1', 'legacy-s1'),
          ph('lg-a4', 'Data_Images/T-2.Pic1.jpg', 'case', 'ภาพที่ 1 (AppSheet)', 'legacy-c2', None, sha='0' * 64),
          ph('lg-a5', 'Data_Images/ไม่มีไฟล์.jpg', 'case', 'ภาพที่ 2 (AppSheet)', 'legacy-c2', None)]
ref = lambda p: {k: p[k] for k in ('id', 'slot', 'label', 'legacyPath', 'sha256')} | {'legacy': True}
cases = [{'id': 'legacy-c1', 'caseNo': 'SCDC7-68-07-001', 'seq': 1, 'date': '2025-07-02', 'station': 'สถานีจำลอง ก.', 'province': 'ราชบุรี', 'district': 'โพธาราม', 'subdistrict': 'โพธาราม',
          'location': {'lat': 13.69, 'lng': 99.85, 'accuracy': None, 'source': 'appsheet'}, 'collector': None, 'note': None, 'status': 'บันทึกผลแล้ว', 'locked': True, 'source': 'appsheet', 'legacyIncomplete': False, 'photos': [ref(photos[0])]},
         {'id': 'legacy-c2', 'caseNo': 'SCDC7-68-07-002', 'seq': 2, 'date': '2025-07-03', 'station': 'สถานีจำลอง ข.', 'province': None, 'district': None, 'subdistrict': None,
          'location': None, 'collector': None, 'note': 'สร้างจากตาราง Sample', 'status': 'รอผลการตรวจ', 'locked': False, 'source': 'appsheet', 'legacyIncomplete': True, 'photos': [ref(photos[3]), ref(photos[4])]}]
samples = [{'id': 'legacy-s1', 'caseId': 'legacy-c1', 'caseNo': 'SCDC7-68-07-001', 'caseDate': '2025-07-02', 'seq': 1, 'fuel': 'Gasohol 95', 'color': 'ส้ม', 'sealNo': None,
            'results': {'ron': 94.2, 'ethanol': 9.3}, 'photos': {'ron': ref(photos[1]), 'color': ref(photos[2])}, 'note': None, 'status': 'บันทึกผลแล้ว', 'locked': True, 'source': 'appsheet'}]
json.dump({'format': 'pnm07-legacy/2', 'source': 'fixture', 'range': ['2025-07-02', '2025-07-03'], 'counts': {}, 'cases': cases, 'samples': samples, 'photos': photos},
          open(out + '/legacy-data.json', 'w', encoding='utf-8'), ensure_ascii=False)
`, fx]);
  await p.goto(BASE + '#settings'); await p.waitForSelector('#import-card');
  await p.click('#import-card summary');
  await p.setInputFiles('#imp-json', path.join(fx, 'legacy-data.json'));
  await p.waitForFunction(() => document.querySelector('#imp-status').textContent.includes('2 เคส'));
  await p.setInputFiles('#imp-zip', path.join(fx, 'photos.zip'));
  await p.waitForFunction(() => document.querySelector('#imp-status').textContent.includes('พบภาพในไฟล์ zip 4 จาก 5'));
  ok(true, 'อ่าน zip ที่มีโฟลเดอร์ครอบได้: พบภาพ 4 จาก 5');
  await p.click('#imp-go'); await p.click('.modal [data-ok]');
  await p.waitForFunction(() => document.querySelector('#imp-log').textContent.includes('นำเข้าเสร็จ'), null, { timeout: 30000 });
  const impLog = await p.textContent('#imp-log');
  ok(impLog.includes('เคสใหม่ 2') && impLog.includes('ตัวอย่างใหม่ 1') && impLog.includes('ภาพ 3'), 'นำเข้า 2 เคส 1 ตัวอย่าง 3 ภาพ: ' + impLog);
  ok(impLog.includes('ไม่พบภาพใน zip 1') && impLog.includes('ไม่ตรงกับรายการ 1'), 'รายงานภาพที่ขาดและภาพที่ hash ไม่ตรง');
  await p.click('#imp-go'); await p.click('.modal [data-ok]');
  await p.waitForFunction(() => /นำเข้าเสร็จ.*ข้ามภาพที่มีอยู่แล้ว 3/.test(document.querySelector('#imp-log').textContent), null, { timeout: 30000 });
  ok((await p.textContent('#imp-log')).includes('เคสใหม่ 0'), 'นำเข้าซ้ำ: ไม่สร้างซ้ำ');
  await p.goto(BASE + '#cases'); await p.waitForSelector('#year');
  await p.selectOption('#year', '2025');
  await p.waitForFunction(() => document.querySelectorAll('.case').length === 2);
  ok((await p.textContent('#results')).includes('AppSheet'), 'ปี 2568 แสดงเคสเดิมพร้อมป้าย AppSheet');
  await p.click('.case >> text=สถานีจำลอง ก.');
  await p.waitForSelector('.case-head');
  ok((await p.textContent('#view')).includes('ไม่เป็นไปตามเกณฑ์ 1 รายการ'), 'ข้อมูลเดิมเทียบเกณฑ์ตามวันที่ (RON 94.2 < 95)');
  await p.waitForSelector('.ph img[src]');
  await p.click('.ph.is-legacy');
  await p.waitForSelector('[data-verify]');
  ok((await p.textContent('.modal')).includes('ภาพเดิมจาก AppSheet'), 'หน้าต่างภาพระบุว่าเป็นภาพเดิม');
  await p.click('[data-verify]'); await p.waitForSelector('.verify-out span');
  ok((await p.textContent('.verify-out')).includes('ตรงกับ'), 'SHA-256 ภาพเดิมตรงกับไฟล์ใน Drive');
  await p.click('.modal [data-close]');
  await shot('11-legacy-case');
  await p.goto(BASE + '#settings'); await p.waitForSelector('#legacy-status-check');
  await p.click('#legacy-status-check');
  await p.waitForSelector('#legacy-status-go');
  ok((await p.textContent('#legacy-status-out')).includes('ยังรอผลหรือยังไม่ล็อก 1 เคส'), 'นับเคสเดิมที่ยังรอผลได้ 1 เคส');
  await p.click('#legacy-status-go'); await p.click('.modal [data-ok]');
  await p.waitForFunction(() => document.querySelector('#legacy-status-out').textContent.includes('ทั้ง 2 เคสเป็น'));
  ok(await p.evaluate(() => { const c = window.__store.get('cases/legacy-c2'); return c.status === 'บันทึกผลแล้ว' && c.locked === true; }), 'เคสเดิมที่รอผลเปลี่ยนเป็นบันทึกผลแล้วและล็อก');
  ok(await p.evaluate(() => [...window.__store.values()].some(v => v.summary && v.summary.includes('ปิดเคสเดิมจาก AppSheet SCDC7-68-07-002'))), 'มีประวัติการแก้ไขของเคสที่ปิด');

  console.log('10d) รายงานสถิติประจำเดือน (Excel)');
  await p.goto(BASE + '#settings'); await p.waitForSelector('#unit-form');
  await p.fill('#unit-form [name=reportTeam]', 'ชป.ตส.ที่ 7');
  await p.fill('#unit-form [name=signerRankName]', 'พ.ต.อ. ผู้ตรวจ ทดสอบ');
  await p.fill('#unit-form [name=signerName]', 'ผู้ตรวจ ทดสอบ');
  await p.fill('#unit-form [name=signerPosition]', 'หน.ชป.ตส.ที่ 7');
  await p.click('#unit-form button[type=submit]');
  await p.waitForFunction(() => window.__store.get('meta/settings')?.reportTeam === 'ชป.ตส.ที่ 7');
  // ทำให้เคสหนึ่งเป็นการตรวจร่วมกับหน่วยอื่น
  await p.evaluate(() => {
    const k = [...window.__store.keys()].find(k => k.startsWith('cases/') && window.__store.get(k).station === 'สถานีทดสอบ เม.ย.');
    const c = window.__store.get(k); Object.assign(c, { mode: 'joint', jointAgency: 'สำนักงานสรรพสามิตภาคที่ 7', siteType: 'รถบรรทุกขนส่งน้ำมัน', reportNote: 'สรรพสามิตดำเนินการแล้ว' });
    window.__store.set(k, c); window.__mockNotify();
  });
  await p.goto(BASE + '#stats'); await p.waitForSelector('#year');
  await p.selectOption('#year', '2026'); await p.waitForSelector('#report-card');
  await p.selectOption('#rep-from', '2026-04'); await p.selectOption('#rep-to', '2026-12');
  ok((await p.textContent('#rep-preview')).includes('ตรวจร่วม 1 แห่ง'), 'ตัวอย่างก่อนส่งออก: ' + await p.textContent('#rep-preview'));
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.click('#rep-go')]);
  const xlsxPath = path.join(OUT, 'monthly-report.xlsx');
  await dl.saveAs(xlsxPath);
  ok(dl.suggestedFilename().endsWith('.xlsx'), 'ดาวน์โหลดไฟล์ ' + dl.suggestedFilename());
  const check = require('child_process').execFileSync('python3', ['-I', '-c', `
import openpyxl, sys, json
wb = openpyxl.load_workbook(sys.argv[1])
a, b = wb['สุ่มตรวจสถานีบริการ'], wb['ตรวจร่วมกับหน่วยอื่น']
cells = lambda ws: [str(c.value) for r in ws.iter_rows() for c in r if c.value is not None]
print(json.dumps({'sheets': wb.sheetnames, 'a': cells(a), 'b': cells(b), 'font': a['B4'].font.name, 'landscape': a.page_setup.orientation, 'merged': len(a.merged_cells.ranges)}, ensure_ascii=False))
`, xlsxPath]).toString();
  const X = JSON.parse(check);
  const A = X.a.join('|'), Bj = X.b.join('|');
  ok(A.includes('ชป.ตส.ที่ 7') && A.includes('ประจำเดือน เมษายน – ธันวาคม พ.ศ. 2569'), 'หัวรายงานมีชื่อชุดปฏิบัติการและช่วงเดือน');
  ok(A.includes('แก๊สโซฮอล์ 95') && A.includes('ดีเซล') && A.includes('ค่า RON ต่ำกว่าเกณฑ์'), 'ชีตสุ่มตรวจ: ชนิดน้ำมันภาษาไทยและเหตุที่ไม่ได้คุณภาพ');
  ok(A.includes('รวม') && A.includes('ตรวจแล้วถูกต้อง') && A.includes('(ผู้ตรวจ ทดสอบ)'), 'มีแถวรวมและผู้ตรวจรับรอง');
  ok(Bj.includes('สำนักงานสรรพสามิตภาคที่ 7') && Bj.includes('รถบรรทุกขนส่งน้ำมัน') && Bj.includes('สรรพสามิตดำเนินการแล้ว'), 'ชีตตรวจร่วม: หน่วยงานร่วม ประเภท และหมายเหตุ');
  ok(X.font === 'TH SarabunPSK' && X.landscape === 'landscape', 'ฟอนต์ TH SarabunPSK และกระดาษแนวนอน');

  console.log('11) ตรวจรวม');
  const denied = await p.evaluate(() => window.__denied);
  ok(denied.length === 0, 'ไม่มีการเขียนที่กฎความปลอดภัยปฏิเสธ ' + JSON.stringify(denied));
  const ow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  ok(ow <= 0, 'ไม่มีการเลื่อนแนวนอน');
  await p.emulateMedia({ colorScheme: 'dark' });
  await p.goto(BASE + '#cases'); await p.waitForSelector('.case');
  await shot('10-dark');
  ok(errors.length === 0, 'ไม่มีข้อผิดพลาด JavaScript ' + errors.join(' | '));

  await browser.close(); server.close();
  console.log(failures ? `\n${failures} รายการไม่ผ่าน` : '\nผ่านทั้งหมด');
  process.exit(failures ? 1 : 0);
})().catch(async e => { console.error(e); server.close(); process.exit(1); });
