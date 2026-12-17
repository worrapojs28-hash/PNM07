#!/usr/bin/env python3
"""
แปลงข้อมูลเดิมจาก AppSheet ให้เป็นไฟล์นำเข้าของแอป PNM07

ใช้:
    python3 tools/convert_appsheet.py Data.xlsx legacy-data.json [โฟลเดอร์ภาพ หรือ ไฟล์ zip ...]

- Data.xlsx   : ไฟล์ Excel ที่ส่งออกจาก AppSheet (ชีต Data และ Sample)
- legacy-data.json : ไฟล์ผลลัพธ์ (เคส ตัวอย่าง และรายการภาพพร้อมค่า SHA-256) — อย่า commit ขึ้น GitHub
- โฟลเดอร์ภาพ/zip : (ไม่บังคับ แต่แนะนำ) ภาพจาก Google Drive โฟลเดอร์ Data_Images และ Sample_Images
                    ใช้คำนวณค่า SHA-256 ของไฟล์ต้นฉบับ เพื่อให้แอปตรวจว่าภาพที่นำเข้าเป็นไฟล์เดียวกัน

ภาพจะไม่ถูกย่อหรือแก้ไข ค่า SHA-256 จึงตรงกับไฟล์ใน Google Drive
"""
import hashlib
import json
import os
import re
import sys
import zipfile
from datetime import datetime

import openpyxl

PCT = {'ethanol', 'methanol', 'fame'}
SAMPLE_COLS = {
    'ค่า API': ('api', 'v'), 'Pic API': ('api', 'p'),
    'ค่า RON': ('ron', 'v'), 'Pic RON': ('ron', 'p'),
    'ค่า Ethanol': ('ethanol', 'v'), 'Pic Ethanol': ('ethanol', 'p'),
    'ค่า Methanol': ('methanol', 'v'),
    'ค่าการกลั่น': ('distillation', 'v'), 'Pic การกลั่น': ('distillation', 'p'),
    'ค่าจุดวาบไฟ': ('flash', 'v'), 'Pic ค่าจุดวาบไฟ': ('flash', 'p'),
    'ค่ากำมะถัน': ('sulfur', 'v'), 'Pic ค่ากำมะถัน': ('sulfur', 'p'),
    'ค่า Methly Ester': ('fame', 'v'), 'Pic ค่า Methil Ester': ('fame', 'p'),
    'Pic สี': ('color', 'p'),
}
TEST_LABEL = {'color': 'ภาพสีน้ำมัน', 'api': 'ค่า API (ความหนาแน่น)', 'ron': 'ค่า RON', 'ethanol': 'เอทานอล',
              'distillation': 'ค่าการกลั่น', 'flash': 'จุดวาบไฟ', 'sulfur': 'กำมะถัน', 'fame': 'เมทิลเอสเตอร์ (FAME)'}
DONE = 'บันทึกผลแล้ว'
WAIT = 'รอผลการตรวจ'


def clean(v):
    if v is None:
        return None
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


def num(v):
    try:
        return None if v is None or v == '' else float(v)
    except (TypeError, ValueError):
        return None


def iso(v):
    if isinstance(v, datetime):
        y = v.year - 543 if v.year > 2400 else v.year
        return f'{y:04d}-{v.month:02d}-{v.day:02d}'
    m = re.match(r'(\d{1,2})/(\d{1,2})/(\d{4})', str(v or ''))
    if m:
        d, mo, y = map(int, m.groups())
        y = y - 543 if y > 2400 else y
        return f'{y:04d}-{mo:02d}-{d:02d}'
    return None


def seq_of(case_no):
    m = re.match(r'^[A-Za-z0-9]+-\d{2}-\d{1,2}-(\d{1,4})$', case_no or '')
    return int(m.group(1)) if m else None


def location(v):
    m = re.match(r'\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)', str(v or ''))
    return {'lat': float(m.group(1)), 'lng': float(m.group(2)), 'accuracy': None, 'source': 'appsheet'} if m else None


def station_parts(s):
    s = (s or '').strip()
    m = re.search(r'ต\.\s*(\S*)\s*อ\.\s*(\S*)\s*จ\.\s*(\S*)\s*$', s)
    if not m:
        return s or None, None, None, None
    return s[:m.start()].strip() or None, m.group(1) or None, m.group(2) or None, m.group(3) or None


def rows(ws):
    data = list(ws.iter_rows(values_only=True))
    head = [clean(h) for h in data[0]]
    for r in data[1:]:
        if r and r[0]:
            yield dict(zip(head, r))


def photo_id(path):
    return 'lg-' + hashlib.sha256(path.encode('utf-8')).hexdigest()[:24]


class ImageSource:
    """ภาพจากโฟลเดอร์หรือไฟล์ zip หลายไฟล์ ค้นหาด้วย path เช่น Data_Images/xxx.jpg"""

    def __init__(self, sources):
        self.dirs, self.zips = [], []
        for s in sources:
            if os.path.isdir(s):
                self.dirs.append(s)
            elif zipfile.is_zipfile(s):
                z = zipfile.ZipFile(s)
                self.zips.append((z, {n.split('/', 1)[-1] if n.count('/') > 1 else n: n for n in z.namelist()}))

    def read(self, rel):
        for d in self.dirs:
            p = os.path.join(d, rel)
            if os.path.isfile(p):
                with open(p, 'rb') as f:
                    return f.read()
        for z, names in self.zips:
            if rel in names:
                return z.read(names[rel])
        return None


def image_size(b):
    try:
        from PIL import Image, ImageOps
        import io
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(b)))
        return im.size
    except Exception:
        return (None, None)


def main(xlsx, out, *img_sources):
    wb = openpyxl.load_workbook(xlsx, data_only=True)
    imgs = ImageSource(img_sources)
    photos = {}

    def ref(path, slot, label, case_id, sample_id, case_no):
        pid = photo_id(path)
        if pid not in photos:
            photos[pid] = {'id': pid, 'legacyPath': path, 'slot': slot, 'label': label,
                           'caseId': case_id, 'sampleId': sample_id, 'caseNo': case_no}
        return {'id': pid, 'slot': slot, 'label': label, 'legacyPath': path, 'legacy': True}

    cases = {}
    for r in rows(wb['Data']):
        no = clean(r.get('CASE ID'))
        cid = f"legacy-{r['ID']}"
        status = clean(r.get('สถานะ')) or WAIT
        c = {
            'id': cid, 'legacyId': r['ID'], 'caseNo': no, 'seq': seq_of(no), 'date': iso(r.get('Date')),
            'station': clean(r.get('ชื่อปั้ม')), 'province': clean(r.get('จังหวัด')),
            'district': clean(r.get('อำเภอ')), 'subdistrict': clean(r.get('ตำบล')),
            'location': location(r.get('Location')), 'collector': None, 'note': None,
            'status': DONE if status == DONE else WAIT, 'locked': status == DONE,
            'source': 'appsheet', 'legacyIncomplete': False, 'photos': [],
        }
        for i, slot in enumerate(('Pic1', 'Pic2', 'Pic3'), 1):
            p = clean(r.get(slot))
            if p:
                c['photos'].append(ref(p, 'case', f'ภาพที่ {i} (AppSheet)', cid, None, no))
        cases[no] = c

    samples, orphan_cases = [], 0
    for r in rows(wb['Sample']):
        no = clean(r.get('CASE ID'))
        if no not in cases:
            orphan_cases += 1
            name, sub, dist, prov = station_parts(r.get('ชื่อปั้ม'))
            cid = 'legacy-case-' + re.sub(r'[^A-Za-z0-9]', '', no or 'x')
            cases[no] = {
                'id': cid, 'legacyId': None, 'caseNo': no, 'seq': seq_of(no), 'date': iso(r.get('Date')),
                'station': name, 'province': prov, 'district': dist, 'subdistrict': sub, 'location': None,
                'collector': None, 'note': 'สร้างจากตาราง Sample เพราะไม่พบเคสนี้ในตาราง Data ของ AppSheet',
                'status': WAIT, 'locked': False, 'source': 'appsheet', 'legacyIncomplete': True, 'photos': [],
            }
        c = cases[no]
        sid = f"legacy-{r['ID']}"
        results, sphotos = {}, {}
        for col, (test, kind) in SAMPLE_COLS.items():
            v = r.get(col)
            if kind == 'v':
                n = num(v)
                if n is not None:
                    results[test] = round(n * 100, 4) if test in PCT else n
            elif clean(v):
                sphotos[test] = ref(clean(v), test, TEST_LABEL[test], c['id'], sid, no)
        has = bool(results)
        samples.append({
            'id': sid, 'legacyId': r['ID'], 'caseId': c['id'], 'caseNo': no, 'caseDate': c['date'] or iso(r.get('Date')),
            'seq': int(num(r.get('ลำดับ')) or 0) or None, 'fuel': clean(r.get('Sample')), 'color': clean(r.get('สี')),
            'sealNo': None, 'results': results, 'photos': sphotos, 'note': None,
            'status': DONE if has else WAIT, 'source': 'appsheet',
        })
    for s in samples:
        s['locked'] = next(c['locked'] for c in cases.values() if c['id'] == s['caseId'])

    # ค่า SHA-256 ของไฟล์ต้นฉบับ
    missing = []
    for p in photos.values():
        b = imgs.read(p['legacyPath']) if (imgs.dirs or imgs.zips) else None
        if b is None:
            p['sha256'] = None
            missing.append(p['legacyPath'])
            continue
        p['sha256'] = hashlib.sha256(b).hexdigest()
        p['bytes'] = len(b)
        p['mime'] = 'image/png' if p['legacyPath'].lower().endswith('.png') else 'image/jpeg'
        p['width'], p['height'] = image_size(b)
    # ใส่ค่า hash ลงในตัวอ้างอิงของเคสและตัวอย่าง
    for c in cases.values():
        for r in c['photos']:
            r['sha256'] = photos[r['id']]['sha256']
    for s in samples:
        for r in s['photos'].values():
            r['sha256'] = photos[r['id']]['sha256']

    dates = sorted(c['date'] for c in cases.values() if c['date'])
    out_obj = {
        'format': 'pnm07-legacy/2', 'source': os.path.basename(xlsx), 'generatedAt': datetime.now().isoformat(timespec='seconds'),
        'range': [dates[0], dates[-1]] if dates else None,
        'counts': {'cases': len(cases), 'samples': len(samples), 'photos': len(photos), 'casesFromSampleSheet': orphan_cases and len({s['caseNo'] for s in samples if cases[s['caseNo']]['legacyIncomplete']}), 'photosMissing': len(missing)},
        'cases': sorted(cases.values(), key=lambda c: (c['date'] or '', c['caseNo'] or '')),
        'samples': samples,
        'photos': list(photos.values()),
    }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(out_obj, f, ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(out_obj['counts'], ensure_ascii=False), 'range', out_obj['range'])
    if missing:
        print('ไม่พบภาพ', len(missing), 'ไฟล์ เช่น', missing[:5])


if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    main(*sys.argv[1:])
