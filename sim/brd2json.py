"""Extract the SEN-12642 board geometry from the Eagle .brd into public/board.json (mm, Eagle coordinates)."""

import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'board.json'

DIMENSION = '20'
COPPER = ('1', '16')
SILK = ('21', '22')
# a mirrored element sits on the bottom side, so its layers swap
MIRRORED_LAYER = {
    '1': '16', '16': '1', '21': '22', '22': '21', '25': '26', '26': '25', '27': '28', '28': '27',
    '29': '30', '30': '29', '31': '32', '32': '31', '35': '36', '36': '35', '39': '40', '40': '39',
    '51': '52', '52': '51',
}
ROT_RE = re.compile(r'^(S?)(M?)R(-?\d+(?:\.\d+)?)$')
ON_POINT_MM = 0.01

EXPECTED_OUTLINE = (43.18, 22.86)
EXPECTED_PARTS = {
    'IC1': ('SO014', 19.05, 11.43),
    'MIC1': ('MIC-9.7MM', 5.08, 11.43),
    'JP1': ('1X05', 41.91, 5.08),
}


def num(el: ET.Element, attr: str, default: float = 0.0) -> float:
    value = el.get(attr)
    return default if value is None else float(value)


def mm(v: float) -> float:
    return round(v, 4)


def parse_rot(rot: str | None) -> tuple[float, bool]:
    if not rot:
        return 0.0, False
    m = ROT_RE.match(rot)
    if not m:
        raise ValueError(f'unexpected rotation {rot!r}')
    return float(m.group(3)) % 360, bool(m.group(2))


class Transform:
    """Package to board: mirror x for bottom-side parts, rotate, then translate."""

    def __init__(self, x: float = 0.0, y: float = 0.0, rot: str | None = None):
        self.x, self.y = x, y
        self.angle, self.mirror = parse_rot(rot)
        a = math.radians(self.angle)
        self.cos, self.sin = math.cos(a), math.sin(a)

    def point(self, x: float, y: float) -> tuple[float, float]:
        if self.mirror:
            x = -x
        return mm(self.x + x * self.cos - y * self.sin), mm(self.y + x * self.sin + y * self.cos)

    def layer(self, layer: str) -> str:
        return MIRRORED_LAYER.get(layer, layer) if self.mirror else layer

    def rotation(self, local_rot: str | None) -> float:
        angle, _ = parse_rot(local_rot)
        return mm((self.angle + (-angle if self.mirror else angle)) % 360)

    def curve(self, curve: float) -> float:
        return -curve if self.mirror else curve


BOARD = Transform()


def wire(el: ET.Element, t: Transform) -> dict:
    x1, y1 = t.point(num(el, 'x1'), num(el, 'y1'))
    x2, y2 = t.point(num(el, 'x2'), num(el, 'y2'))
    return {'x1': x1, 'y1': y1, 'x2': x2, 'y2': y2, 'width': mm(num(el, 'width')), 'curve': mm(t.curve(num(el, 'curve')))}


def vertices(el: ET.Element, t: Transform) -> list[dict]:
    out = []
    for v in el.findall('vertex'):
        x, y = t.point(num(v, 'x'), num(v, 'y'))
        out.append({'x': x, 'y': y, 'curve': mm(t.curve(num(v, 'curve')))})
    return out


def rectangle_polygon(el: ET.Element, t: Transform) -> list[dict]:
    x1, y1, x2, y2 = num(el, 'x1'), num(el, 'y1'), num(el, 'x2'), num(el, 'y2')
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    a = math.radians(parse_rot(el.get('rot'))[0])
    corners = []
    for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2)):
        dx, dy = x - cx, y - cy
        px, py = t.point(cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a))
        corners.append({'x': px, 'y': py, 'curve': 0.0})
    return corners


def silk_shapes(container: ET.Element, t: Transform) -> list[dict]:
    shapes = []
    for el in container:
        layer = el.get('layer')
        if layer is None or t.layer(layer) not in SILK:
            continue
        layer = t.layer(layer)
        if el.tag == 'wire':
            shapes.append({'type': 'wire', 'layer': layer, **wire(el, t)})
        elif el.tag == 'circle':
            x, y = t.point(num(el, 'x'), num(el, 'y'))
            shapes.append({'type': 'circle', 'layer': layer, 'x': x, 'y': y,
                           'radius': mm(num(el, 'radius')), 'width': mm(num(el, 'width'))})
        elif el.tag == 'rectangle':
            shapes.append({'type': 'polygon', 'layer': layer, 'width': 0.0, 'vertices': rectangle_polygon(el, t)})
        elif el.tag == 'polygon':
            shapes.append({'type': 'polygon', 'layer': layer, 'width': mm(num(el, 'width')), 'vertices': vertices(el, t)})
    return shapes


def text(el: ET.Element, t: Transform, content: str) -> dict:
    x, y = t.point(num(el, 'x'), num(el, 'y'))
    _, own_mirror = parse_rot(el.get('rot'))
    return {
        'text': content,
        'layer': t.layer(el.get('layer', '')),
        'x': x,
        'y': y,
        'size': mm(num(el, 'size')),
        'ratio': mm(num(el, 'ratio', 8.0)),
        'rot': t.rotation(el.get('rot')),
        'mirror': own_mirror != t.mirror,
        'align': el.get('align', 'bottom-left'),
    }


def find_package(board: ET.Element, library: str, package: str) -> ET.Element:
    pkg = board.find(f"libraries/library[@name='{library}']/packages/package[@name='{package}']")
    if pkg is None:
        raise KeyError(f'package {library}/{package} not found')
    return pkg


def pads_of(pkg: ET.Element, t: Transform, element: str, pad_signal: dict) -> list[dict]:
    pads = []
    for el in pkg:
        if el.tag not in ('smd', 'pad'):
            continue
        x, y = t.point(num(el, 'x'), num(el, 'y'))
        signal = pad_signal.get((element, el.get('name')))
        if el.tag == 'smd':
            pads.append({'name': el.get('name'), 'kind': 'smd', 'x': x, 'y': y, 'dx': mm(num(el, 'dx')),
                         'dy': mm(num(el, 'dy')), 'rot': t.rotation(el.get('rot')),
                         'roundness': mm(num(el, 'roundness')), 'layer': t.layer(el.get('layer', '1')),
                         'signal': signal})
        else:
            drill = num(el, 'drill')
            pads.append({'name': el.get('name'), 'kind': 'pad', 'x': x, 'y': y, 'drill': mm(drill),
                         'diameter': mm(num(el, 'diameter', 1.6 * drill)), 'shape': el.get('shape', 'round'),
                         'rot': t.rotation(el.get('rot')), 'signal': signal})
    return pads


def extract(brd: Path) -> dict:
    board = ET.parse(brd).getroot().find('drawing/board')
    if board is None:
        raise ValueError(f'{brd}: no <board> in drawing')

    pad_signal: dict[tuple[str, str], str] = {}
    signals, tracks, vias, pours = [], [], [], []
    for sig in board.findall('signals/signal'):
        name = sig.get('name', '')
        contacts = [{'element': c.get('element'), 'pad': c.get('pad')} for c in sig.findall('contactref')]
        for c in contacts:
            pad_signal[(c['element'], c['pad'])] = name
        signals.append({'name': name, 'contacts': contacts})
        for el in sig:
            if el.tag == 'wire' and el.get('layer') in COPPER:
                tracks.append({**wire(el, BOARD), 'layer': el.get('layer'), 'signal': name})
            elif el.tag == 'via':
                x, y = BOARD.point(num(el, 'x'), num(el, 'y'))
                drill = num(el, 'drill')
                vias.append({'x': x, 'y': y, 'drill': mm(drill), 'diameter': mm(num(el, 'diameter', 2 * drill)),
                             'signal': name})
            elif el.tag == 'polygon' and el.get('layer') in COPPER:
                pours.append({'signal': name, 'layer': el.get('layer'), 'width': mm(num(el, 'width')),
                              'isolate': mm(num(el, 'isolate')), 'vertices': vertices(el, BOARD)})

    plain = board.find('plain')
    outline = [wire(el, BOARD) for el in plain if el.tag == 'wire' and el.get('layer') == DIMENSION]
    silk = silk_shapes(plain, BOARD)
    texts = [text(el, BOARD, el.text or '') for el in plain if el.tag == 'text' and el.get('layer') in SILK]
    holes = [{'x': mm(num(el, 'x')), 'y': mm(num(el, 'y')), 'drill': mm(num(el, 'drill'))}
             for el in plain if el.tag == 'hole']

    parts, graphics = [], []
    for el in board.findall('elements/element'):
        name, value = el.get('name', ''), el.get('value', '')
        pkg = find_package(board, el.get('library', ''), el.get('package', ''))
        t = Transform(num(el, 'x'), num(el, 'y'), el.get('rot'))
        smashed = el.get('smashed') == 'yes'

        outline += [wire(w, t) for w in pkg.findall('wire') if w.get('layer') == DIMENSION]
        silk += silk_shapes(pkg, t)
        for h in pkg.findall('hole'):
            x, y = t.point(num(h, 'x'), num(h, 'y'))
            holes.append({'x': x, 'y': y, 'drill': mm(num(h, 'drill'))})
        for tx in pkg.findall('text'):
            if t.layer(tx.get('layer', '')) not in SILK:
                continue
            content = tx.text or ''
            key = content.upper()
            if key in ('>NAME', '>VALUE'):
                if smashed:
                    continue
                content = name if key == '>NAME' else value
            texts.append(text(tx, t, content))
        for attr in el.findall('attribute'):
            if attr.get('layer') in SILK and attr.get('display') != 'off' and attr.get('name') in ('NAME', 'VALUE'):
                texts.append(text(attr, BOARD, name if attr.get('name') == 'NAME' else value))

        pads = pads_of(pkg, t, name, pad_signal)
        if not pads:
            graphics.append(name)
            continue
        parts.append({'name': name, 'value': value, 'package': el.get('package'), 'library': el.get('library'),
                      'x': mm(num(el, 'x')), 'y': mm(num(el, 'y')), 'rot': t.angle, 'mirror': t.mirror,
                      'pads': pads})

    return {
        'units': 'mm',
        'source': brd.name,
        'outline': outline,
        'parts': parts,
        'tracks': tracks,
        'vias': vias,
        'holes': holes,
        'pours': pours,
        'silk': silk,
        'texts': texts,
        'signals': signals,
        '_graphics': graphics,
    }


def touches_pad(x: float, y: float, pad: dict) -> bool:
    dx, dy = x - pad['x'], y - pad['y']
    if pad['kind'] == 'pad':
        return math.hypot(dx, dy) <= pad['diameter'] / 2 + ON_POINT_MM
    a = math.radians(-pad['rot'])
    lx, ly = dx * math.cos(a) - dy * math.sin(a), dx * math.sin(a) + dy * math.cos(a)
    return abs(lx) <= pad['dx'] / 2 + ON_POINT_MM and abs(ly) <= pad['dy'] / 2 + ON_POINT_MM


def on_segment(x: float, y: float, w: dict) -> bool:
    ax, ay, bx, by = w['x1'], w['y1'], w['x2'], w['y2']
    vx, vy = bx - ax, by - ay
    length2 = vx * vx + vy * vy
    u = 0.0 if length2 == 0 else max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / length2))
    return math.hypot(ax + u * vx - x, ay + u * vy - y) <= ON_POINT_MM


def dangling_ends(data: dict) -> list[tuple[str, float, float]]:
    """Track ends that touch no pad, via or other track of their net: a wrong transform shows up here."""
    pads = defaultdict(list)
    for part in data['parts']:
        for pad in part['pads']:
            if pad['signal']:
                pads[pad['signal']].append(pad)
    vias = defaultdict(list)
    for v in data['vias']:
        vias[v['signal']].append(v)
    by_net = defaultdict(list)
    for tr in data['tracks']:
        by_net[tr['signal']].append(tr)

    loose = []
    for net, tracks in by_net.items():
        for i, tr in enumerate(tracks):
            for x, y in ((tr['x1'], tr['y1']), (tr['x2'], tr['y2'])):
                if any(touches_pad(x, y, p) for p in pads[net]):
                    continue
                if any(math.hypot(x - v['x'], y - v['y']) <= v['diameter'] / 2 for v in vias[net]):
                    continue
                if any(on_segment(x, y, other) for j, other in enumerate(tracks) if j != i and other['layer'] == tr['layer']):
                    continue
                loose.append((net, x, y))
    return loose


def main() -> int:
    if len(sys.argv) != 2:
        print('usage: python3 sim/brd2json.py <path to sound-detector.brd>')
        return 2
    data = extract(Path(sys.argv[1]).expanduser())
    graphics = data.pop('_graphics')

    xs = [v for w in data['outline'] for v in (w['x1'], w['x2'])]
    ys = [v for w in data['outline'] for v in (w['y1'], w['y2'])]
    width, height = max(xs) - min(xs), max(ys) - min(ys)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, separators=(',', ':')) + '\n')

    print(f'{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1024:.0f} kB')
    print(f'outline {width:.2f} x {height:.2f} mm')
    print(f'{len(data["parts"])} parts, {len(data["tracks"])} tracks, {len(data["vias"])} vias, '
          f'{len(data["holes"])} holes, {len(data["pours"])} pours, {len(data["silk"])} silk shapes, '
          f'{len(data["texts"])} texts')
    print('graphics only (no pads, not in parts):', ', '.join(graphics))
    packages = Counter(p['package'] for p in data['parts'])
    print('packages:', ', '.join(f'{k} x{v}' for k, v in sorted(packages.items())))
    print('signals:')
    for s in data['signals']:
        print(f'  {s["name"]:9s}', ' '.join(f'{c["element"]}.{c["pad"]}' for c in s['contacts']))

    failures = []
    if abs(width - EXPECTED_OUTLINE[0]) > 0.01 or abs(height - EXPECTED_OUTLINE[1]) > 0.01:
        failures.append(f'outline {width:.2f} x {height:.2f}, expected {EXPECTED_OUTLINE[0]} x {EXPECTED_OUTLINE[1]}')
    by_name = {p['name']: p for p in data['parts']}
    for name, (package, x, y) in EXPECTED_PARTS.items():
        p = by_name.get(name)
        if not p or p['package'] != package or abs(p['x'] - x) > 0.01 or abs(p['y'] - y) > 0.01:
            failures.append(f'{name}: expected {package} at ({x}, {y}), got {p and (p["package"], p["x"], p["y"])}')
    loose = dangling_ends(data)
    print(f'track ends touching nothing on their net: {len(loose)}')
    for net, x, y in loose[:10]:
        print(f'  {net} ({x}, {y})')

    print('acceptance:', 'ok' if not failures else 'FAIL')
    for f in failures:
        print(' ', f)
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
