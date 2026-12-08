// 3D previews for the Printing page, built in code with Three.js.
// Studio lighting + reflections (RoomEnvironment), soft shadow on the floor, and models
// for mugs, bottles, paper prints, stickers, banners, flags and signs.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ITEMS } from '@/lib/printItems';

// the colour of the item (or the print's background), set by buildModel
let BG = '#ffffff';
// phones get lighter settings so the 3D view stays smooth and doesn't heat up the phone
const PHONE = typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700);

const loadImg = (src) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });

// ---------- textures ----------

// draw one side's design onto a canvas covering `face` (a box in the 400 x 440 mockup units),
// placed exactly like the flat mockup. `clip` = an outline path to cut the canvas to (transparent outside).
async function faceCanvas(area, face, design, { px = 1024, bg = BG, clip, seams, inside } = {}) {
  const c = document.createElement('canvas');
  c.width = px; c.height = Math.round(px * (face.h / face.w));
  const ctx = c.getContext('2d');
  const s = c.width / face.w;
  if (clip) {
    ctx.save(); ctx.scale(s, s); ctx.translate(-face.x, -face.y);
    ctx.clip(new Path2D(clip));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
  // clothing: the inside of the neck a little darker, and seams drawn as soft lines
  if (inside || seams) {
    ctx.save(); ctx.scale(s, s); ctx.translate(-face.x, -face.y);
    if (inside) { ctx.fillStyle = shade(bg, -0.28); ctx.fill(new Path2D(inside)); }
    if (seams) {
      ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.strokeStyle = isDarkHex(bg) ? 'rgba(255,255,255,.14)' : 'rgba(0,0,0,.16)';
      seams.forEach((d) => ctx.stroke(new Path2D(d)));
    }
    ctx.restore();
  }
  if (design) {
    const img = await loadImg(design.src);
    const w = design.scale * area.w, h = w * (design.h0 / design.w0);
    const cx = area.x + design.cx * area.w, cy = area.y + design.cy * area.h;
    ctx.save();
    ctx.beginPath(); ctx.rect((area.x - face.x) * s, (area.y - face.y) * s, area.w * s, area.h * s); ctx.clip();
    ctx.drawImage(img, (cx - w / 2 - face.x) * s, (cy - h / 2 - face.y) * s, w * s, h * s);
    ctx.restore();
  }
  if (clip) ctx.restore();
  return c;
}

// a colour made lighter (amt > 0) or darker (amt < 0)
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.round(Math.min(255, Math.max(0, amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
const isDarkHex = (hex) => { const n = parseInt(hex.slice(1), 16); return (n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 120; };

// fine fabric grain, made once and shared (a bump map, so the cloth isn't flat plastic)
let grain = null;
function fabricGrain() {
  if (grain) return grain;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const x = (i / 4) % 256, y = Math.floor(i / 4 / 256);
    const v = 128 + 40 * Math.sin(x * 1.6) * Math.sin(y * 1.6) + (Math.random() - 0.5) * 60;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  grain = new THREE.CanvasTexture(c);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(10, 10);
  return grain;
}

const texture = (canvas) => {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// a design wrapped round a cylinder: the print area sits on the front
async function wrapTexture(area, design, radius, height, printH) {
  const W = PHONE ? 1024 : 2048, H = Math.round(W * (height / (2 * Math.PI * radius)));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  const ph = H * (printH / height), pw = ph * (area.w / area.h);
  const part = await faceCanvas(area, area, design, { px: Math.max(64, Math.round(pw)) });
  ctx.drawImage(part, (W - pw) / 2, (H - ph) / 2, pw, ph);
  return texture(c);
}

// one edge strip of a picture, mirrored (for canvas prints wrapped round the frame)
function edgeStrip(src, side, frac = 0.05) {
  const W = src.width, H = src.height;
  const sx = Math.max(2, Math.round(W * frac)), sy = Math.max(2, Math.round(H * frac));
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (side === 'right' || side === 'left') {
    c.width = sx; c.height = H;
    ctx.translate(sx, 0); ctx.scale(-1, 1);
    ctx.drawImage(src, side === 'right' ? W - sx : 0, 0, sx, H, 0, 0, sx, H);
  } else {
    c.width = W; c.height = sy;
    ctx.translate(0, sy); ctx.scale(1, -1);
    ctx.drawImage(src, 0, side === 'top' ? 0 : H - sy, W, sy, 0, 0, W, sy);
  }
  return texture(c);
}

// ---------- materials ----------
const paper = (opts = {}) => new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, ...opts });
const vinyl = (opts = {}) => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, ...opts });
const fabric = (opts = {}) => new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide, ...opts });
const ceramic = (opts = {}) => new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, ...opts });
const metal = (color = 0xc4c8cf, rough = 0.32) => new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: rough });

// ---------- shapes from the 2D mockup ----------

// size of the 2D outline (in mockup units) and how big it is in 3D (longest side = `size` units)
function bodyOf(item, side = 'front') {
  const s = item.sides[side];
  const body = s.shapes.filter((x) => !x.line).slice(-1)[0];
  const pts = (body.d.match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
  const face = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  return { d: body.d, face, area: s.area };
}

// a flat sheet cut to the item's outline, with the design printed on it.
// wave(x, y) lets fabric items ripple (x, y from 0 to 1 across the sheet).
async function cutSheet(item, design, { size = 3, side = 'front', mat = vinyl, wave, segs = 1, back = true } = {}) {
  const { d, face, area } = bodyOf(item, side);
  const k = size / Math.max(face.w, face.h);
  const w = face.w * k, h = face.h * k;
  const geo = new THREE.PlaneGeometry(w, h, wave ? 64 : segs, wave ? 64 : segs);
  if (wave) {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, wave(p.getX(i) / w + 0.5, p.getY(i) / h + 0.5) * size);
    geo.computeVertexNormals();
  }
  const map = texture(await faceCanvas(area, face, design, { clip: d }));
  const m = mat({ map, transparent: true, alphaTest: 0.5, side: back ? THREE.DoubleSide : THREE.FrontSide });
  const mesh = new THREE.Mesh(geo, m);
  mesh.castShadow = true;
  // 2D mockup point -> 3D point on this sheet (for poles, grommets, ...)
  const at = (x, y) => new THREE.Vector3((x - face.x) * k - w / 2, h / 2 - (y - face.y) * k, 0);
  return { mesh, w, h, k, at };
}

// ---------- the models ----------

async function mug(item, designs) {
  const g = new THREE.Group();
  const r = 1, H = 2.3, wall = 0.07, round = 0.12;
  const white = ceramic({ color: BG });
  const area = item.sides.front.area;
  // printed straight wall (thetaStart = PI puts the middle of the print facing you)
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, H - round * 2, 128, 1, true, Math.PI),
    ceramic({ map: await wrapTexture(area, designs.front, r, H - round * 2, (H - round * 2) * 0.86) })
  );
  // rounded bottom edge, lip and inside, as one turned (lathe) shape
  const pts = [];
  for (let i = 0; i <= 8; i++) { const a = (Math.PI / 2) * (i / 8); pts.push(new THREE.Vector2(r - round + Math.sin(a) * round, -H / 2 + round - Math.cos(a) * round)); }
  const bottom = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0, -H / 2), ...pts], 128), white);
  // outside wall up to the rim, a rounded lip, then down the inside to the floor of the mug
  const lip = [new THREE.Vector2(r, H / 2 - round), new THREE.Vector2(r, H / 2)];
  for (let i = 1; i <= 10; i++) { const a = Math.PI * (i / 10); lip.push(new THREE.Vector2(r - wall / 2 + Math.cos(a) * wall / 2, H / 2 + Math.sin(a) * wall / 2)); }
  lip.push(new THREE.Vector2(r - wall, -H / 2 + wall + 0.06), new THREE.Vector2(r - wall - 0.06, -H / 2 + wall), new THREE.Vector2(0, -H / 2 + wall));
  const top = new THREE.Mesh(new THREE.LatheGeometry(lip, 128), ceramic({ color: BG, side: THREE.DoubleSide }));
  // handle: a smooth C-shaped tube
  const curve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(r - 0.05, 0.62, 0), new THREE.Vector3(r + 0.85, 0.78, 0),
    new THREE.Vector3(r + 0.85, -0.62, 0), new THREE.Vector3(r - 0.05, -0.5, 0)
  );
  const handle = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.1, 20, false), white);
  for (const m of [body, bottom, top, handle]) { m.castShadow = true; g.add(m); }
  return g;
}

async function bottle(item, designs) {
  const g = new THREE.Group();
  const r = 0.8, H = 2.7, round = 0.14;
  const white = new THREE.MeshPhysicalMaterial({ color: BG, roughness: 0.45, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const steel = metal();
  const area = item.sides.front.area;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, H, 128, 1, true, Math.PI),
    new THREE.MeshPhysicalMaterial({ roughness: 0.45, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.3, map: await wrapTexture(area, designs.front, r, H, H * 0.82) })
  );
  // rounded base and curved shoulder up to the neck
  const base = [new THREE.Vector2(0, -H / 2 - round)];
  for (let i = 0; i <= 8; i++) { const t = -Math.PI / 2 + (Math.PI / 2) * (i / 8); base.push(new THREE.Vector2(r - round + Math.cos(t) * round, -H / 2 + Math.sin(t) * round)); }
  const bottomPart = new THREE.Mesh(new THREE.LatheGeometry(base, 128), steel);
  const sh = [];
  for (let i = 0; i <= 16; i++) { const t = i / 16; sh.push(new THREE.Vector2(r - r * 0.5 * Math.sin((t * Math.PI) / 2), H / 2 + t * 0.55)); }
  sh.push(new THREE.Vector2(r * 0.5, H / 2 + 0.75));
  const shoulder = new THREE.Mesh(new THREE.LatheGeometry(sh, 128), white);
  // cap with grip ridges
  const capG = new THREE.CylinderGeometry(r * 0.56, r * 0.56, 0.5, 96, 1);
  const pos = capG.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), a = Math.atan2(z, x), rr = Math.hypot(x, z);
    if (rr > r * 0.5) { const f = 1 + 0.025 * Math.cos(a * 48); pos.setX(i, x * f); pos.setZ(i, z * f); }
  }
  capG.computeVertexNormals();
  const cap = new THREE.Mesh(capG, new THREE.MeshStandardMaterial({ color: 0x23252b, roughness: 0.45 }));
  cap.position.y = H / 2 + 0.75 + 0.25;
  for (const m of [body, bottomPart, shoulder, cap]) { m.castShadow = true; g.add(m); }
  return g;
}

// paper: flyers, posters, business cards, booklets (a slight natural curl, front and back)
async function sheet(itemKey, item, designs) {
  const g = new THREE.Group();
  const { face } = bodyOf(item);
  const k = 3 / Math.max(face.w, face.h);
  const w = face.w * k, h = face.h * k;
  const thick = { card: 0.03, booklet: 0.09 }[itemKey] || 0.008;
  const front = paper({ map: texture(await faceCanvas(item.sides.front.area, face, designs.front)) });
  const backMat = item.sides.back
    ? paper({ map: texture(await faceCanvas(item.sides.back.area, face, designs.back)) })
    : paper({ color: BG });
  if (itemKey === 'card' || itemKey === 'booklet') {
    const edge = paper({ color: 0xf6f6f3 });
    const geo = new RoundedBoxGeometry(w, h, thick, 2, itemKey === 'booklet' ? 0.012 : 0.004);
    const m = new THREE.Mesh(geo, [edge, edge, edge, edge, front, backMat]);
    m.castShadow = true; g.add(m);
    if (itemKey === 'booklet') {
      // spine and page edges
      const pages = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, h - 0.03, thick * 0.8), paper({ color: 0xfbfbf8 }));
      pages.position.x = 0.02; g.add(pages);
      const spine = new THREE.Mesh(new THREE.CylinderGeometry(thick / 2, thick / 2, h, 16, 1, false, Math.PI, Math.PI), front);
      spine.position.x = -w / 2; g.add(spine);
    }
    return g;
  }
  // thin sheet: bend it a little like real paper
  const geo = new THREE.PlaneGeometry(w, h, 40, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / w; p.setZ(i, -0.18 * (x * x * 4) * (w / 3)); }
  geo.computeVertexNormals();
  const f = new THREE.Mesh(geo, front);
  const b = new THREE.Mesh(geo.clone(), backMat);
  b.rotation.y = Math.PI; b.position.z = -thick;
  // the back mesh is turned round, so flip its curl to match the front
  const bp = b.geometry.attributes.position;
  for (let i = 0; i < bp.count; i++) bp.setZ(i, -bp.getZ(i));
  b.geometry.computeVertexNormals();
  f.castShadow = b.castShadow = true;
  g.add(f, b);
  return g;
}

// stickers and labels: cut to shape, a thin white backing, slight gloss
async function sticker(item, designs) {
  const g = new THREE.Group();
  const s = await cutSheet(item, designs.front, { size: 2.6, mat: (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2, ...o }), back: false });
  // plain white back, same shape
  const keep = BG; BG = '#ffffff';
  const backing = (await cutSheet(item, null, { size: 2.6, mat: paper, back: false })).mesh;
  BG = keep;
  backing.rotation.y = Math.PI;
  backing.position.z = -0.012;
  g.add(s.mesh, backing);
  return g;
}

async function banner(item, designs) {
  const g = new THREE.Group();
  const s = await cutSheet(item, designs.front, { size: 3.4, wave: (x, y) => 0.006 * Math.sin(x * 9) * (1 - y * 0.3) });
  g.add(s.mesh);
  // metal eyelets (grommets) round the edge
  const ring = new THREE.TorusGeometry(0.035, 0.012, 10, 24), steel = metal();
  const nx = 6, ny = 3;
  for (let i = 0; i <= nx; i++) for (const y of [0, 1]) {
    const e = new THREE.Mesh(ring, steel); e.position.set(-s.w / 2 + 0.08 + (s.w - 0.16) * (i / nx), s.h / 2 - 0.08 - (s.h - 0.16) * y, 0.004); g.add(e);
  }
  for (let j = 1; j < ny; j++) for (const x of [0, 1]) {
    const e = new THREE.Mesh(ring, steel); e.position.set(-s.w / 2 + 0.08 + (s.w - 0.16) * x, s.h / 2 - 0.08 - (s.h - 0.16) * (j / ny), 0.004); g.add(e);
  }
  return g;
}

async function pullup(item, designs) {
  const g = new THREE.Group();
  const s = await cutSheet(item, designs.front, { size: 3.6, back: false });
  g.add(s.mesh);
  const alu = metal(0xc9ccd2, 0.28);
  const base = new THREE.Mesh(new RoundedBoxGeometry(s.w * 1.06, 0.16, 0.34, 3, 0.05), alu);
  base.position.set(0, -s.h / 2 - 0.06, 0.02); base.castShadow = true;
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, s.w * 1.02, 16), alu);
  rail.rotation.z = Math.PI / 2; rail.position.set(0, s.h / 2, 0.01);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, s.h, 12), alu);
  pole.position.set(0, 0, -0.06);
  const feet = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.9), alu);
  feet.position.set(0, -s.h / 2 - 0.13, 0.05);
  g.add(base, rail, pole, feet);
  return g;
}

// feather and beach (teardrop) flags: printed fabric on a bent pole, on a cross base
async function flag(item, designs, kind) {
  const g = new THREE.Group();
  const s = await cutSheet(item, designs.front, {
    size: 3.8, mat: fabric,
    wave: (x, y) => 0.012 * Math.sin(x * 5 + y * 3) * x + 0.008 * Math.sin(y * 11) * x,
  });
  g.add(s.mesh);
  // the pole follows the flag's left (and top) edge
  const pts = kind === 'beach'
    ? [s.at(164, 430), s.at(164, 396), s.at(164, 200), s.at(165, 112), s.at(180, 62), s.at(214, 42), s.at(248, 40)]
    : [s.at(150, 430), s.at(150, 300), s.at(150, 160), s.at(151, 100), s.at(162, 56), s.at(194, 32), s.at(242, 25)];
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => p.setZ(-0.02)));
  const fibre = new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.35, metalness: 0.4 });
  const pole = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.025, 12, false), fibre);
  pole.castShadow = true;
  g.add(pole);
  // cross base
  const foot = s.at(kind === 'beach' ? 164 : 150, 430);
  const legGeo = new THREE.BoxGeometry(1.1, 0.04, 0.06);
  for (const a of [0, Math.PI / 2]) {
    const leg = new THREE.Mesh(legGeo, metal(0x5b6069, 0.4)); leg.rotation.y = a; leg.position.copy(foot); leg.position.z = -0.02; leg.castShadow = true; g.add(leg);
  }
  return g;
}

async function corflute(item, designs) {
  const g = new THREE.Group();
  const s = await cutSheet(item, designs.front, { size: 3, back: false, mat: (o) => new THREE.MeshStandardMaterial({ roughness: 0.5, ...o }) });
  const board = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, 0.05), new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 }));
  board.position.z = -0.026; board.castShadow = true;
  g.add(board, s.mesh);
  // H-shaped wire stake
  const wire = metal(0x8a8f99, 0.45);
  for (const x of [-0.22, 0.22]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.7, 10), wire);
    leg.position.set(x, -s.h / 2 - 0.6, -0.026); leg.castShadow = true; g.add(leg);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.44, 10), wire);
  bar.rotation.z = Math.PI / 2; bar.position.set(0, -s.h / 2 - 0.12, -0.026); g.add(bar);
  return g;
}

// canvas print: the picture wraps round the wooden frame (mirrored edges), linen texture feel
async function canvasPrint(item, designs) {
  const g = new THREE.Group();
  const { face, area } = bodyOf(item);
  const k = 3 / Math.max(face.w, face.h);
  const w = face.w * k, h = face.h * k, d = 0.16;
  const pic = await faceCanvas(area, face, designs.front);
  const m = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  const back = new THREE.MeshStandardMaterial({ color: 0xd9c7a3, roughness: 0.95 });
  // box faces: right, left, top, bottom, front, back
  const box = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.01), [
    m(edgeStrip(pic, 'right')), m(edgeStrip(pic, 'left')), m(edgeStrip(pic, 'top')), m(edgeStrip(pic, 'bottom')), m(texture(pic)), back,
  ]);
  box.castShadow = true;
  g.add(box);
  return g;
}

// ---------- clothing ----------

// points round an SVG outline (in mockup units)
function outline(d, step = 3) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('d', d);
  const len = el.getTotalLength(), pts = [];
  for (let l = 0; l < len; l += step) { const p = el.getPointAtLength(l); pts.push([p.x, p.y]); }
  return pts;
}

// how far a point is inside an outline (0 on the edge or outside)
function inset(pts, x, y) {
  let inside = false, best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    const dx = xj - xi, dy = yj - yi, t = Math.max(0, Math.min(1, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - xi - t * dx, y - yi - t * dy));
  }
  return inside ? best : 0;
}

// one side of a garment: the flat outline puffed out like a shirt on an invisible model,
// with soft folds. Returns the mesh plus a helper to find the surface height at a mockup point.
async function puffed(item, side, design, { size = 3.4, depth = 0.34, fall = 70, folds = 1, seams, inside } = {}) {
  const { d, face, area } = bodyOf(item, side);
  const k = size / Math.max(face.w, face.h);
  const w = face.w * k, h = face.h * k;
  const pts = outline(d);
  const height = (mx, my) => {
    const t = Math.min(inset(pts, mx, my) / fall, 1);
    if (!t) return 0;
    const round = Math.sqrt(1 - (1 - t) * (1 - t)); // rounded edge, flat-ish middle
    const fold = folds * t * (0.05 * Math.sin(mx * 0.045 + my * 0.02) + 0.035 * Math.sin(my * 0.07 - mx * 0.01));
    return depth * round + fold * depth;
  };
  const n = PHONE ? 90 : 140;
  const nx = n, ny = Math.round(n * (h / w));
  const geo = new THREE.PlaneGeometry(w, h, nx, ny);
  const p = geo.attributes.position;
  // height of every point, then smoothed a few times so the cloth has no sharp creases
  const zs = new Float32Array(p.count), inner = new Uint8Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const mx = face.x + (p.getX(i) + w / 2) / k, my = face.y + (h / 2 - p.getY(i)) / k;
    zs[i] = height(mx, my); inner[i] = zs[i] > 0 ? 1 : 0;
  }
  const cols = nx + 1;
  for (let pass = 0; pass < (PHONE ? 6 : 10); pass++) {
    const prev = zs.slice();
    for (let i = 0; i < p.count; i++) {
      if (!inner[i]) continue;
      const x = i % cols, y = (i / cols) | 0;
      let sum = prev[i] * 2, cnt = 2;
      if (x > 0) { sum += prev[i - 1]; cnt++; } if (x < nx) { sum += prev[i + 1]; cnt++; }
      if (y > 0) { sum += prev[i - cols]; cnt++; } if (y < ny) { sum += prev[i + cols]; cnt++; }
      zs[i] = sum / cnt;
    }
  }
  // soft shadow where the cloth curves away at the edges (cheap "ambient occlusion")
  const colour = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    p.setZ(i, zs[i]);
    const v = 0.72 + 0.28 * Math.min(1, zs[i] / (depth * 0.8));
    colour[i * 3] = colour[i * 3 + 1] = colour[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  geo.computeVertexNormals();
  const map = texture(await faceCanvas(area, face, design, { clip: d, seams, inside }));
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.93, metalness: 0, transparent: true, alphaTest: 0.5, bumpMap: fabricGrain(), bumpScale: 0.6, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  const at = (mx, my, lift = 0) => new THREE.Vector3((mx - face.x) * k - w / 2, h / 2 - (my - face.y) * k, height(mx, my) + lift);
  return { mesh, w, h, k, at };
}

// lines drawn on a side (neck, pocket, hood) become seams on the fabric
const seamsOf = (item, side) => item.sides[side].shapes.filter((x) => x.line && !x.thick).map((x) => x.d);

// T-shirts and hoodies: front and back sides joined at the edges
async function garment(itemKey, item, designs) {
  const g = new THREE.Group();
  const hoodie = itemKey === 'hoodie';
  // the inside of the neck shows darker on the front
  const neck = hoodie ? 'M160 34 Q200 112 240 34 Z' : 'M162 28 Q200 66 238 28 Z';
  const opts = { depth: hoodie ? 0.4 : 0.32, fall: hoodie ? 80 : 70 };
  const front = await puffed(item, 'front', designs.front, { ...opts, seams: seamsOf(item, 'front'), inside: neck });
  const back = await puffed(item, 'back', designs.back, { ...opts, folds: 0.6, seams: seamsOf(item, 'back') });
  back.mesh.rotation.y = Math.PI; // faces the other way, so it puffs out behind
  g.add(front.mesh, back.mesh);
  if (hoodie) {
    // drawstrings hanging from the neck
    const cord = new THREE.MeshStandardMaterial({ color: shade(BG, isDarkHex(BG) ? 0.25 : -0.12), roughness: 0.8 });
    for (const [x0, x1] of [[190, 186], [210, 214]]) {
      const curve = new THREE.CatmullRomCurve3([front.at(x0, 74, 0.02), front.at((x0 + x1) / 2, 96, 0.025), front.at(x1, 118, 0.02)]);
      const c = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.018, 8, false), cord);
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 10), metal(0xb8bcc4, 0.3));
      tip.position.copy(front.at(x1, 122, 0.02));
      c.castShadow = true; g.add(c, tip);
    }
    // the hood, folded down behind the neck
    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: BG, roughness: 0.93, bumpMap: fabricGrain(), bumpScale: 0.6, side: THREE.DoubleSide })
    );
    hood.scale.set(1.05, 0.5, 0.55);
    hood.rotation.x = -Math.PI / 2.6;
    const top = front.at(200, 40);
    hood.position.set(top.x, top.y - 0.12, -opts.depth * 0.9);
    hood.castShadow = true;
    g.add(hood);
  }
  return g;
}

// tote bag: two lightly filled panels and cotton handles
async function tote(item, designs) {
  const g = new THREE.Group();
  const front = await puffed(item, 'front', designs.front, { depth: 0.14, fall: 120, folds: 1.6 });
  const back = await puffed(item, 'front', null, { depth: 0.14, fall: 120, folds: 1.2 });
  back.mesh.rotation.y = Math.PI;
  g.add(front.mesh, back.mesh);
  const strap = new THREE.MeshStandardMaterial({ color: BG, roughness: 0.95, bumpMap: fabricGrain(), bumpScale: 0.6 });
  for (const z of [0.03, -0.03]) {
    const a = front.at(150, 134), m = front.at(200, 40), b = front.at(250, 134);
    const path = new THREE.CurvePath();
    path.add(new THREE.QuadraticBezierCurve3(a, front.at(150, 40), m));
    path.add(new THREE.QuadraticBezierCurve3(m, front.at(250, 40), b));
    const pts = path.getPoints(48).map((p) => p.setZ(z));
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 0.035, 10, false), strap);
    tube.scale.z = 0.45;
    tube.castShadow = true;
    g.add(tube);
  }
  return g;
}

// cap: six-panel crown with the design on the front, curved brim and a button on top
async function cap(item, designs) {
  const g = new THREE.Group();
  const r = 1.3;
  const area = item.sides.front.area;
  // the crown's cloth, flattened out: 360 degrees across, top to the band down
  const W = PHONE ? 1024 : 2048, H = W / 4;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = isDarkHex(BG) ? 'rgba(255,255,255,.16)' : 'rgba(0,0,0,.18)'; ctx.lineWidth = 3;
  for (const deg of [30, 150, 210, 270, 330]) { ctx.beginPath(); ctx.moveTo((deg / 360) * W, 0); ctx.lineTo((deg / 360) * W, H); ctx.stroke(); }
  // stitched rows near the band
  ctx.setLineDash([8, 6]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, H * 0.93); ctx.lineTo(W, H * 0.93); ctx.stroke();
  ctx.setLineDash([]);
  if (designs.front) {
    const pw = W * (95 / 360), ph = pw * (area.h / area.w);
    const part = await faceCanvas(area, area, designs.front, { px: Math.round(pw) });
    ctx.drawImage(part, W * 0.25 - pw / 2, H * 0.62 - ph / 2, pw, ph);
  }
  const map = texture(c);
  const cloth = (o) => new THREE.MeshStandardMaterial({ roughness: 0.92, bumpMap: fabricGrain(), bumpScale: 0.5, side: THREE.DoubleSide, ...o });
  const crown = new THREE.Mesh(new THREE.SphereGeometry(r, PHONE ? 64 : 96, 32, 0, Math.PI * 2, 0, Math.PI / 2), cloth({ map }));
  crown.scale.set(1, 0.78, 1.08);
  crown.castShadow = true;
  // brim: a curved peak coming out of the front
  const shape = new THREE.Shape();
  const ri = r * 0.98, ro = r * 1.7;
  shape.absarc(0, 0, ri, Math.PI * 0.16, Math.PI * 0.84, false);
  shape.absellipse(0, 0, ri * 0.86, ro, Math.PI * 0.84, Math.PI * 0.16, true);
  const brimGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 3, curveSegments: 48 });
  brimGeo.rotateX(Math.PI / 2);
  const bp = brimGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), z = bp.getZ(i);
    // curve down at the sides and tilt slightly down towards the front
    bp.setY(i, bp.getY(i) - 0.32 * (x / r) ** 2 - 0.1 * Math.max(0, (z - ri) / (ro - ri)));
  }
  brimGeo.computeVertexNormals();
  const brim = new THREE.Mesh(brimGeo, cloth({ color: BG }));
  brim.scale.z = 1.08;
  brim.position.y = 0.1;
  brim.castShadow = true;
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 12), cloth({ color: BG }));
  button.scale.y = 0.5;
  button.position.y = r * 0.78;
  g.add(crown, brim, button);
  return g;
}

export async function buildModel(itemKey, designs, colour = '#ffffff') {
  const item = ITEMS[itemKey];
  BG = /^#[0-9a-f]{6}$/i.test(colour) ? colour : '#ffffff';
  switch (itemKey) {
    case 'tee': case 'hoodie': return garment(itemKey, item, designs);
    case 'tote': return tote(item, designs);
    case 'cap': return cap(item, designs);
    case 'mug': return mug(item, designs);
    case 'bottle': return bottle(item, designs);
    case 'flyer': case 'poster': case 'card': case 'booklet': return sheet(itemKey, item, designs);
    case 'sticker': case 'label': return sticker(item, designs);
    case 'banner': return banner(item, designs);
    case 'pullup': return pullup(item, designs);
    case 'flag': return flag(item, designs, 'feather');
    case 'beachflag': return flag(item, designs, 'beach');
    case 'corflute': return corflute(item, designs);
    case 'canvas': return canvasPrint(item, designs);
    default: return new THREE.Group();
  }
}

// ---------- the scene ----------

export function createScene(el) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: PHONE ? 'low-power' : 'default' });
  // phones: fewer pixels to draw (still sharp), so it stays smooth and doesn't drain the battery
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PHONE ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // soft studio reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0.6, 8);
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(3, 6, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(PHONE ? 1024 : 2048, PHONE ? 1024 : 2048);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 20 });
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0xc9ced8, 0.35));

  // floor that only shows the shadow
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.16 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 3;
  controls.maxDistance = 14;
  controls.maxPolarAngle = Math.PI * 0.55; // don't go under the floor
  // a slow turn to show it off (not for people who turn motion off), stops when they touch it
  controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed = 1.4;
  const stopSpin = () => { controls.autoRotate = false; wake(); };
  renderer.domElement.addEventListener('pointerdown', stopSpin);
  controls.addEventListener('start', () => wake());
  controls.addEventListener('change', () => { dirty = true; wake(); });

  const size = () => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    dirty = true; wake();
  };
  // only draw when something changed, and stop completely when it's still, off screen or the tab is hidden
  let raf = 0, model = null, dirty = true, still = 0, onScreen = true;
  const loop = () => {
    raf = -1; // busy: a wake() from inside update() doesn't start a second loop
    if (!onScreen || document.hidden) { raf = 0; return; }
    const moved = controls.update();
    if (moved || dirty) { renderer.render(scene, camera); dirty = false; still = 0; } else still++;
    raf = still < 30 ? requestAnimationFrame(loop) : 0; // settled for half a second: sleep until touched
  };
  function wake() { still = 0; if (!raf) raf = requestAnimationFrame(loop); }
  const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) { dirty = true; wake(); } });
  io.observe(el);
  const onVis = () => { if (!document.hidden) { dirty = true; wake(); } };
  document.addEventListener('visibilitychange', onVis);
  const ro = new ResizeObserver(size);
  ro.observe(el); size();
  wake();

  // stand the model on the floor, centred, and frame it
  function setModel(next) {
    if (model) { scene.remove(model); dispose(model); }
    model = next;
    if (!model) return;
    const box = new THREE.Box3().setFromObject(model);
    const c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    model.position.x -= c.x; model.position.z -= c.z; model.position.y -= box.min.y;
    scene.add(model);
    const tall = sz.y, big = Math.max(sz.x, sz.y, sz.z);
    controls.target.set(0, tall / 2, 0);
    const dist = Math.max(5, big * 2.9);
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.05) dir.y = 0.12;
    camera.position.copy(controls.target).add(dir.normalize().multiplyScalar(dist));
    key.position.set(3, tall + 4, 4);
    key.target = model;
    // fade in once it's ready
    renderer.domElement.style.opacity = '1';
    dirty = true; wake();
  }

  function destroy() {
    if (raf > 0) cancelAnimationFrame(raf); raf = -1; ro.disconnect(); io.disconnect();
    document.removeEventListener('visibilitychange', onVis);
    renderer.domElement.removeEventListener('pointerdown', stopSpin);
    if (model) dispose(model);
    envTex.dispose(); pmrem.dispose();
    controls.dispose(); renderer.dispose();
    el.removeChild(renderer.domElement);
  }
  return { setModel, destroy, renderer, scene, camera };
}

export function dispose(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    ms.forEach((m) => { if (m.map) m.map.dispose(); if (m.alphaMap && m.alphaMap !== m.map) m.alphaMap.dispose(); m.dispose(); });
  });
}
