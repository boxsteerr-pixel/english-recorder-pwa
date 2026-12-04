import hashlib, json, pathlib, zipfile

root = pathlib.Path(__file__).resolve().parents[1]
evidence = json.loads((root / 'evidence/data01-browser.json').read_text(encoding='utf-8'))
for scenario in 'DEKL':
    case = next(item for item in evidence['results'] if item['scenario'] == scenario)
    expected = {(store, row[data['keyPath']]): row for store, data in case['before']['stores'].items() for row in data['rows'] if row['date'].startswith('2026-10')}
    with zipfile.ZipFile(root / f'evidence/synthetic-{scenario}.zip') as archive:
        assert archive.testzip() is None
        manifest = json.loads(archive.read('recordings-manifest.json'))
        assert len(manifest) == len(expected)
        assert len({item['path'] for item in manifest}) == len(manifest)
        for item in manifest:
            row = expected[(item['sourceStore'], item['sourceKey'])]
            assert item['originalId'] == row.get('id')
            for left, right in [('date','date'),('seconds','seconds'),('filename','filename'),('mime','mime'),('size','blobSize'),('sha256','sha256')]:
                assert item[left] == row[right], (scenario, left)
            assert hashlib.sha256(archive.read(item['path'])).hexdigest() == item['sha256']
        assert 'record.csv' in archive.namelist() and 'record.json' in archive.namelist()
    print(f'{scenario}: {len(manifest)} recordings independently verified')
