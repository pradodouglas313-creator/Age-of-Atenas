import os, sys, json, struct, hashlib
src, out = sys.argv[1], sys.argv[2]
BS = 4194304
files = []  # (path, size)
def integrity(data):
    blocks = [hashlib.sha256(data[i:i+BS]).hexdigest() for i in range(0, max(len(data),1), BS)] if data else [hashlib.sha256(b'').hexdigest()]
    return {"algorithm": "SHA256", "hash": hashlib.sha256(data).hexdigest(), "blockSize": BS, "blocks": blocks}
offset = 0
def walk(d):
    global offset
    node = {"files": {}}
    for name in sorted(os.listdir(d)):
        p = os.path.join(d, name)
        if os.path.isdir(p):
            node["files"][name] = walk(p)
        else:
            data = open(p, 'rb').read()
            node["files"][name] = {"size": len(data), "offset": str(offset), "integrity": integrity(data)}
            files.append(p); offset += len(data)
    return node
header = walk(src)
hj = json.dumps(header, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
pad = (4 - len(hj) % 4) % 4
hpickle = struct.pack('<II', 4 + len(hj) + pad, len(hj)) + hj + b'\0' * pad
with open(out, 'wb') as f:
    f.write(struct.pack('<II', 4, len(hpickle)))
    f.write(hpickle)
    for p in files:
        f.write(open(p, 'rb').read())
print('header sha256', hashlib.sha256(hj).hexdigest(), 'files', len(files), 'bytes', os.path.getsize(out))
