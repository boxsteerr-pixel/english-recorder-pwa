import calendar, hashlib, json, pathlib, zipfile
root=pathlib.Path(__file__).resolve().parents[1]/'evidence'/'segments'
for month,days in [('2025-02',28),('2024-02',29),('2026-04',30),('2026-10',31)]:
    seen=[]
    for segment in range(0,(days+6)//7+1):
        with zipfile.ZipFile(root/f'{month}-{segment}.zip') as z:
            assert z.testzip() is None
            manifest=json.loads(z.read('recordings-manifest.json'))
            a,b=(1,days) if not segment else ((segment-1)*7+1,min(segment*7,days))
            expected={f'{month}-{d:02}' for d in range(a,b+1)}
            assert set(json.loads(z.read('record.json')))==expected
            csv=z.read('record.csv').decode('utf-8-sig')
            assert all(day in csv for day in expected)
            keys=[]
            for item in manifest:
                assert item['date'] in expected
                payload=z.read(item['path']);assert hashlib.sha256(payload).hexdigest()==item['sha256']
                kind='old' if item['sourceStore']=='recordings' else 'new'
                assert payload==f"{kind}-{item['date']}".encode()
                keys.append((item['sourceStore'],item['sourceKey']))
            assert len(keys)==len(set(keys))==len(expected)+(1 if 1 in range(a,b+1) else 0)
            if segment:seen.extend(keys)
    assert len(seen)==len(set(seen))==days+1
    print(f'{month}: {days} days and {len(seen)} source records verified')
