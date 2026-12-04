import hashlib, json, pathlib, zipfile
root=pathlib.Path(__file__).resolve().parents[1]
file=root/'evidence'/'large-ui-800.zip'
with zipfile.ZipFile(file) as z:
    manifest=json.loads(z.read('recordings-manifest.json'))
    assert len(manifest)==1
    item=manifest[0]; actual=hashlib.sha256(); size=0
    with z.open(item['path']) as audio:
        while block:=audio.read(1024*1024):
            actual.update(block);size+=len(block)
    expected=hashlib.sha256();block=b'a'*(1024*1024)
    for _ in range(800):expected.update(block)
    assert size==800*1024*1024 and actual.hexdigest()==item['sha256']==expected.hexdigest()
    assert json.loads(z.read('record.json'))=={}
    evidence={'audioCount':1,'bytes':size,'sha256':actual.hexdigest(),'manifestSha256':item['sha256'],'sourceStore':item['sourceStore'],'sourceKey':item['sourceKey'],'result':'pass'}
    (root/'evidence'/'large-ui-800-verification.json').write_text(json.dumps(evidence,indent=2),encoding='utf8')
    print(json.dumps(evidence))
