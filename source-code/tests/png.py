"""Minimal PNG reader / writer (Python standard library only), for the screenshot comparison.
Reads 8-bit, non-interlaced greyscale, RGB and RGBA images (what browsers produce) as RGBA rows."""
import struct
import zlib


def signature(path):
    """Header and decompressed pixel stream: equal signatures mean equal images (same encoder)."""
    data = open(path, 'rb').read()
    pos, parts, head = 8, [], b''
    while pos < len(data):
        length, kind = struct.unpack('>I4s', data[pos:pos + 8])
        if kind == b'IHDR':
            head = data[pos + 8:pos + 8 + length]
        elif kind == b'IDAT':
            parts.append(data[pos + 8:pos + 8 + length])
        pos += 12 + length
    return head + zlib.decompress(b''.join(parts))


def read(path):
    """Returns (width, height, rows) where rows is a list of RGBA `bytes`, one per line."""
    data = open(path, 'rb').read()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError(f'{path}: not a PNG file')
    pos, idat, width = 8, [], None
    while pos < len(data):
        length, kind = struct.unpack('>I4s', data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        pos += 12 + length
        if kind == b'IHDR':
            width, height, depth, colour, _, _, interlace = struct.unpack('>IIBBBBB', body)
            if depth != 8 or interlace or colour not in (0, 2, 4, 6):
                raise ValueError(f'{path}: unsupported PNG (depth {depth}, colour type {colour}, interlace {interlace})')
        elif kind == b'IDAT':
            idat.append(body)
        elif kind == b'IEND':
            break
    channels = {0: 1, 2: 3, 4: 2, 6: 4}[colour]
    raw = zlib.decompress(b''.join(idat))
    stride = width * channels
    rows, prev, i = [], bytearray(stride), 0
    for _ in range(height):
        kind, line = raw[i], bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        if kind == 1:
            for x in range(channels, stride):
                line[x] = (line[x] + line[x - channels]) & 255
        elif kind == 2:
            for x in range(stride):
                line[x] = (line[x] + prev[x]) & 255
        elif kind == 3:
            for x in range(stride):
                left = line[x - channels] if x >= channels else 0
                line[x] = (line[x] + ((left + prev[x]) >> 1)) & 255
        elif kind == 4:
            for x in range(stride):
                a = line[x - channels] if x >= channels else 0
                b = prev[x]
                c = prev[x - channels] if x >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line))
        prev = line
    if channels != 4:
        rows = [_to_rgba(r, channels) for r in rows]
    return width, height, rows


def _to_rgba(row, channels):
    out = bytearray()
    for x in range(0, len(row), channels):
        if channels == 3:
            out += row[x:x + 3] + b'\xff'
        elif channels == 1:
            out += bytes((row[x],) * 3) + b'\xff'
        else:
            out += bytes((row[x],) * 3) + bytes((row[x + 1],))
    return bytes(out)


def write(path, width, height, rows):
    """Writes RGBA rows (bytes) as a PNG file."""
    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body) & 0xFFFFFFFF)
    raw = b''.join(b'\x00' + r for r in rows)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(raw, 6)))
        f.write(chunk(b'IEND', b''))
