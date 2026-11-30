"""
Compares two visual captures (see visual_capture.py) pixel by pixel.
Usage: python tests/visual_diff.py <baseline dir> <candidate dir> <diff output dir> [threshold %] [channel tolerance]

A pixel differs when one of its colour channels differs by more than the channel tolerance (default 0,
i.e. any change; 0-255). A screen fails when more than the threshold
(default 0: every pixel must match) of its pixels differ, or when its size changed; a diff image (changed
pixels in red over a faded copy of the candidate) is then written. Exits with 1 when a screen fails.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import png  # noqa: E402


def compare(a_path, b_path, diff_path, tolerance=0):
    if png.signature(a_path) == png.signature(b_path):
        return 0, 1
    aw, ah, a = png.read(a_path)
    bw, bh, b = png.read(b_path)
    if (aw, ah) != (bw, bh):
        return None, f'{aw}x{ah} -> {bw}x{bh}'
    changed, out = 0, []
    for ra, rb in zip(a, b):
        if ra == rb:
            out.append(None)
            continue
        line = bytearray(len(rb))
        for x in range(0, len(rb), 4):
            if ra[x:x + 4] != rb[x:x + 4] and max(abs(ra[x + i] - rb[x + i]) for i in range(4)) > tolerance:
                changed += 1
                line[x:x + 4] = b'\xff\x00\x00\xff'
            else:
                g = (rb[x] + rb[x + 1] + rb[x + 2]) // 3
                line[x:x + 4] = bytes((g, g, g, 60))
        out.append(bytes(line))
    if changed:
        faded = lambda row: bytes(v if i % 4 != 3 else 60 for i, v in enumerate(row))
        png.write(diff_path, bw, bh, [o if o is not None else faded(rb) for o, rb in zip(out, b)])
    return changed, aw * ah


def main(base_dir, cand_dir, out_dir, threshold='0', tolerance='0'):
    os.makedirs(out_dir, exist_ok=True)
    failed = 0
    for name in sorted(f for f in os.listdir(base_dir) if f.endswith('.png')):
        cand = os.path.join(cand_dir, name)
        if not os.path.exists(cand):
            print(f'MISSING {name}')
            failed += 1
            continue
        changed, total = compare(os.path.join(base_dir, name), cand, os.path.join(out_dir, name), int(tolerance))
        if changed is None:
            print(f'SIZE    {name}: {total}')
            failed += 1
            continue
        pct = 100 * changed / total
        bad = pct > float(threshold)
        failed += bad
        print(f'{"DIFF   " if bad else "same   "} {name}' + (f'  {changed} px ({pct:.3f}%)' if changed else ''))
    print(f'{failed} screen(s) differ' if failed else 'all screens identical')
    return 1 if failed else 0


if __name__ == '__main__':
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    sys.exit(main(*sys.argv[1:6]))
