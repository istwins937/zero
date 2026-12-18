/* ZERO × DR.ROSE — 3D 바이크 (GLB 모델 · 조립 인트로 · 360° 드래그 회전) */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Object3D, Mesh, BufferGeometry, BufferAttribute,
  DirectionalLight, PMREMGenerator, InstancedMesh, CylinderGeometry, MeshStandardMaterial, ACESFilmicToneMapping, SRGBColorSpace, DoubleSide, Matrix4, Vector3, Quaternion, Euler
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

var api = window.ZR3D || {};
var $ = api._$ || function (id) { return document.getElementById(id) };
var SRC = api._src || '3d/bike.glb';

/* 모델 좌표(m): 길이 1.0 (x −0.5…0.5, 앞=+x), 바닥 y=0. 스프라이트 중심 ↔ y 0.275 */
var CY = 0.275;
var RW = { x: -0.3338, y: 0.1704, r: 0.1663 }, FW = { x: 0.3312, y: 0.1684, r: 0.1706 };
/* 부품: 분해도 위치(m), 회전축, 회전각, 조립 순서, 이름 */
var PARTS = [
  /* 0 엔진·프레임 */ { off: [0, -0.03, 0], ax: null, ang: 0, ord: 0, k: 1, nm: 'ENGINE', sd: 0 },
  /* 1 스윙암·머플러 */ { off: [-0.16, -0.10, 0.12], ax: [0, 0, 1], ang: 0.22, ord: 1, k: 1, nm: 'SWINGARM', sd: 0 },
  /* 2 뒷바퀴 */ { off: [-0.36, -0.04, 0], ax: [0, 0, 1], ang: 6.3, ord: 2, k: 1, wheel: RW, nm: 'REAR WHEEL', sd: 0 },
  /* 3 앞바퀴 */ { off: [0.36, -0.04, 0], ax: [0, 0, 1], ang: -6.3, ord: 3, k: 1, wheel: FW, nm: 'FRONT WHEEL', sd: 1 },
  /* 4 포크·핸들 */ { off: [0.2, 0.06, 0.1], ax: [0, 0, 1], ang: -0.3, ord: 4, k: 1, nm: 'FRONT FORK', sd: 1 },
  /* 5 페어링 왼쪽(−z) */ { off: [0.04, -0.02, -0.3], ax: [1, 0, 0], ang: -0.2, ord: 5, k: 1, nm: 'FAIRING L', sd: 1 },
  /* 6 페어링 오른쪽(+z) */ { off: [0.04, -0.02, 0.3], ax: [1, 0, 0], ang: 0.2, ord: 6, k: 1, nm: 'FAIRING R', sd: 1 },
  /* 7 탱크 */ { off: [0.01, 0.17, 0], ax: [0, 0, 1], ang: 0.1, ord: 7, k: 1, nm: 'FUEL TANK', sd: 0 },
  /* 8 시트·테일 */ { off: [-0.24, 0.13, 0], ax: [0, 0, 1], ang: 0.22, ord: 8, k: 1, nm: 'SEAT', sd: 0 },
  /* 9 카울·스크린 */ { off: [0.26, 0.15, 0], ax: [0, 0, 1], ang: -0.22, ord: 9, k: 1, nm: 'COWL', sd: 1 }
];
var NP = PARTS.length;
/* 시간(초): 부품 등장 → 분해도 정지 → 차례로 조립 */
var IN_GAP = .07, IN_DUR = .75, A_ST = 2.3, A_GAP = .2, A_DUR = .72, T_END = A_ST + (NP - 1) * A_GAP + A_DUR + .25;
var NBOLT = 46;

function partOf(x, y, z) {
  var az = Math.abs(z);
  var dr = Math.hypot(x - RW.x, y - RW.y), df = Math.hypot(x - FW.x, y - FW.y);
  if (dr < RW.r * 1.03 && az < 0.072) return 2;
  if (df < FW.r * 1.03 && az < 0.072) return 3;
  if (x > 0.14 && y > 0.43) return 9;
  if (az > 0.05 && x > -0.04 && y > 0.05 && y < 0.43) return z < 0 ? 5 : 6;
  if (x > 0.2 && y > 0.12) return 4;
  if (y > 0.40 && x > -0.16) return 7;
  if (x < -0.12 && y > 0.33) return 8;
  if (x < -0.08) return 1;
  return 0;
}

function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function cl(v) { return Math.max(0, Math.min(1, v)) }
function ease3(t) { t = cl(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }
function easeOut(t) { t = cl(t); return 1 - Math.pow(1 - t, 3) }
function backOut(t) { t = cl(t); var c = 1.3; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2) }

/* 하나로 합쳐진 메쉬를 부품 → 덩어리로 나눈다 */
function split(gltfScene) {
  gltfScene.updateMatrixWorld(true);
  var src = null; gltfScene.traverse(function (o) { if (o.isMesh && !src) src = o });
  if (!src) throw new Error('no mesh');
  var g = src.geometry, Q = src.matrixWorld.clone(), pos = g.attributes.position, idx = g.index.array;
  var nv = pos.count, P = new Float32Array(nv * 3), v = new Vector3(), i;
  for (i = 0; i < nv; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(Q); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z }
  var nt = idx.length / 3, C = new Float32Array(nt * 3), part = new Uint8Array(nt);
  for (i = 0; i < nt; i++) {
    var a = idx[i * 3] * 3, b = idx[i * 3 + 1] * 3, c = idx[i * 3 + 2] * 3;
    var x = (P[a] + P[b] + P[c]) / 3, y = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    C[i * 3] = x; C[i * 3 + 1] = y; C[i * 3 + 2] = z; part[i] = partOf(x, y, z);
  }
  var rnd = mulberry(7), chunks = [], p, k;
  for (p = 0; p < NP; p++) {
    var K = PARTS[p].k, list = [];
    for (i = 0; i < nt; i++) if (part[i] === p) list.push(i);
    if (!list.length) continue;
    var seeds = [];
    for (k = 0; k < K; k++) { var s = list[Math.floor(rnd() * list.length)]; seeds.push([C[s * 3], C[s * 3 + 1], C[s * 3 + 2]]) }
    var buckets = []; for (k = 0; k < K; k++) buckets.push([]);
    for (var j = 0; j < list.length; j++) {
      var t = list[j], best = 0, bd = 1e9;
      for (k = 0; k < K; k++) { var dx = C[t * 3] - seeds[k][0], dy = C[t * 3 + 1] - seeds[k][1], dz = C[t * 3 + 2] - seeds[k][2], d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = k } }
      buckets[best].push(t);
    }
    for (k = 0; k < K; k++) {
      var tl = buckets[k]; if (!tl.length) continue;
      var ix = new Uint32Array(tl.length * 3), cx = 0, cy = 0, cz = 0;
      for (j = 0; j < tl.length; j++) { var tt = tl[j]; ix[j * 3] = idx[tt * 3]; ix[j * 3 + 1] = idx[tt * 3 + 1]; ix[j * 3 + 2] = idx[tt * 3 + 2]; cx += C[tt * 3]; cy += C[tt * 3 + 1]; cz += C[tt * 3 + 2] }
      chunks.push({ part: p, index: ix, cen: [cx / tl.length, cy / tl.length, cz / tl.length] });
    }
  }
  return { src: src, Q: Q, chunks: chunks };
}

function start(bike, img) {
  var wrap = document.createElement('div'); wrap.className = 'bk3d';
  var renderer;
  try { renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }) } catch (e) { return }
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = SRGBColorSpace;
  var cv = renderer.domElement; wrap.appendChild(cv);

  var scene = new Scene();
  var pm = new PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  var cam = new PerspectiveCamera(16, 1, 1, 10);
  var key = new DirectionalLight(0xffffff, 1.4); key.position.set(-0.5, 1, 0.8); scene.add(key);

  var root = new Object3D(), scaler = new Object3D(), model = new Object3D();
  root.add(scaler); scaler.add(model); model.position.y = -CY; scene.add(root);

  var loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(SRC, function (gltf) {
    var S;
    try { S = split(gltf.scene) } catch (e) { try { console.warn('3D bike:', e.message) } catch (_) { } return }
    var mat = S.src.material; mat.side = DoubleSide;
    var pivots = [], rnd = mulberry(11), p;
    for (p = 0; p < NP; p++) {
      var pp = new Object3D(), pr = PARTS[p];
      var pc = pr.wheel ? [pr.wheel.x, pr.wheel.y, 0] : null;
      pivots.push({ o: pp, cen: pc, sum: [0, 0, 0], n: 0 });
      model.add(pp);
    }
    S.chunks.forEach(function (c) { var pv = pivots[c.part]; var n = c.index.length; pv.sum[0] += c.cen[0] * n; pv.sum[1] += c.cen[1] * n; pv.sum[2] += c.cen[2] * n; pv.n += n });
    pivots.forEach(function (pv) { if (!pv.cen) pv.cen = pv.n ? [pv.sum[0] / pv.n, pv.sum[1] / pv.n, pv.sum[2] / pv.n] : [0, 0, 0]; pv.o.position.set(pv.cen[0], pv.cen[1], pv.cen[2]) });
    var chunkObjs = S.chunks.map(function (c) {
      var geo = new BufferGeometry();
      for (var name in S.src.geometry.attributes) geo.setAttribute(name, S.src.geometry.attributes[name]);
      geo.setIndex(new BufferAttribute(c.index, 1));
      var pv = pivots[c.part];
      var holder = new Object3D(); holder.position.set(c.cen[0] - pv.cen[0], c.cen[1] - pv.cen[1], c.cen[2] - pv.cen[2]);
      var mesh = new Mesh(geo, mat); mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(new Matrix4().makeTranslation(-c.cen[0], -c.cen[1], -c.cen[2]).multiply(S.Q));
      mesh.frustumCulled = false;
      holder.add(mesh); pv.o.add(holder);
      var dir = new Vector3(rnd() - .5, rnd() - .3, rnd() - .5).normalize();
      if (PARTS[c.part].k === 1) dir.multiplyScalar(0);
      return { o: holder, base: holder.position.clone(), dir: dir.multiplyScalar(0.12 + rnd() * 0.18),
        ax: new Vector3(rnd() - .5, rnd() - .5, rnd() - .5).normalize(), ang: (rnd() - .5) * 2.4, dl: rnd() * .5, single: PARTS[c.part].k === 1 };
    });
    /* 볼트·너트: 분해도 사이에 떠 있다가 부품과 함께 들어간다 */
    var bm = new MeshStandardMaterial({ color: 0x3b4446, metalness: .85, roughness: .32 });
    var gN = new CylinderGeometry(.0095, .0095, .007, 6), gS = new CylinderGeometry(.0035, .0035, .034, 8);
    var half = Math.ceil(NBOLT / 2), iN = new InstancedMesh(gN, bm, half), iS = new InstancedMesh(gS, bm, NBOLT - half);
    iN.frustumCulled = iS.frustumCulled = false; model.add(iN); model.add(iS);
    var br = mulberry(23), bolts = [];
    for (var b = 0; b < NBOLT; b++) {
      var bp = 1 + (b % (NP - 1)), pr2 = PARTS[bp], pc2 = pivots[bp].cen, f = .3 + br() * .45;
      var ex = new Vector3(pc2[0] + pr2.off[0] * f + (br() - .5) * .09, pc2[1] + pr2.off[1] * f + (br() - .5) * .07, pc2[2] + pr2.off[2] * f + (br() - .5) * .09);
      var as = new Vector3(pc2[0] + (br() - .5) * .03, pc2[1] + (br() - .5) * .03, pc2[2] + (br() - .5) * .03);
      bolts.push({ m: b < half ? iN : iS, i: b < half ? b : b - half, p: bp, ex: ex, as: as,
        q: new Quaternion().setFromEuler(new Euler(br() * 6.3, br() * 6.3, br() * 6.3)), ax: new Vector3(br() - .5, br() - .5, br() - .5).normalize(), sp: 1 + br() * 2.5, dl: .2 + br() * .5, ph: br() * 6.3 });
    }
    var ov = document.createElement('canvas'); ov.className = 'bk3d-lb'; wrap.appendChild(ov);
    gltf.scene.clear && gltf.scene.clear();
    run(bike, wrap, renderer, scene, cam, root, scaler, pivots, chunkObjs, bolts, [iN, iS], ov);
  }, undefined, function (e) { try { console.warn('3D bike: load failed', e && e.message) } catch (_) { } });
}

function run(bike, wrap, renderer, scene, cam, root, scaler, pivots, chunkObjs, bolts, bms, ov) {
  var DEG = Math.PI / 180, FOV = 16;
  var qU = new Quaternion(), qB = new Quaternion(), qT = new Quaternion(), eul = new Euler(), AX = new Vector3(1, 0, 0), AY = new Vector3(0, 1, 0);
  var t0 = 0, raf = 0, lay = null, vx = 0, vy = 0, homeA = null, started = false, building = false;
  /* 화면 기준으로 돌린다: 좌우 드래그 = 세로축, 상하 드래그 = 가로축 (제한 없이 360°) */
  function spin(dx, dy) { if (dx) qU.premultiply(qT.setFromAxisAngle(AY, dx * DEG)); if (dy) qU.premultiply(qT.setFromAxisAngle(AX, dy * DEG)); qU.normalize() }
  var reduce = false; try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (_) { }
  var q = new Quaternion(), axv = new Vector3(), bv = new Vector3(), bq = new Quaternion(), bs = new Vector3(), bM = new Matrix4(), sE = .8, G = 1, dpr = 1;
  var octx = ov.getContext('2d');

  bike.appendChild(wrap);
  function layout() {
    var hero = bike.parentNode, hw = hero.clientWidth, hh = hero.clientHeight, bl = bike.offsetLeft, bt = bike.offsetTop, bw = bike.offsetWidth, bh = bike.offsetHeight;
    if (!bw) return;
    var top = -hh * .28, bot = hh * 1.12, ch = bot - top;
    wrap.style.left = (-bl) + 'px'; wrap.style.top = (top - bt) + 'px'; wrap.style.width = hw + 'px'; wrap.style.height = ch + 'px';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(hw, ch, false);
    lay = { cw: hw, ch: ch, s: bw, cx: bl + bw / 2, cy: bt + bh / 2 - top };
    lay.D = ch / (2 * Math.tan(FOV * DEG / 2));
    cam.fov = FOV; cam.aspect = hw / ch; cam.near = Math.max(1, lay.D - bw * 1.2); cam.far = lay.D + bw * 1.2;
    cam.position.set(0, 0, lay.D); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    var e = cam.projectionMatrix.elements; e[8] -= lay.cx / hw * 2 - 1; e[9] -= 1 - lay.cy / ch * 2;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    ov.width = Math.round(hw * dpr); ov.height = Math.round(ch * dpr);
    sE = hw < 560 ? .5 : Math.max(.5, Math.min(.7, Math.min(lay.cx, hw - lay.cx) / bw / 1.15));
    scaler.scale.setScalar(bw * G);
    frame();
  }
  function clock() { if (typeof api._ft === 'number') return api._ft; return started ? (reduce ? 99 : (performance.now() - t0) / 1000) : -1 }
  api._frame = function () { frame() };
  function pose(t) {
    var tt = t < 0 ? 0 : t, i;
    G = sE + (1 - sE) * ease3((tt - A_ST) / (T_END - .25 - A_ST));
    if (lay) scaler.scale.setScalar(lay.s * G);
    for (i = 0; i < NP; i++) {
      var P = PARTS[i], tin = P.ord * IN_GAP, ein = easeOut((tt - tin) / IN_DUR), st = A_ST + P.ord * A_GAP, b = backOut((tt - st) / A_DUR), k = 1 - b, pv = pivots[i];
      var far = k + .9 * (1 - ein), bob = Math.sin(tt * 2.2 + i * 1.7) * .006 * k * ein;
      pv.o.visible = tt > tin;
      pv.o.position.set(pv.cen[0] + P.off[0] * far, pv.cen[1] + P.off[1] * far + bob, pv.cen[2] + P.off[2] * far);
      if (P.ax) { pv.o.quaternion.setFromAxisAngle(axv.set(P.ax[0], P.ax[1], P.ax[2]), P.ang * (k + .6 * (1 - ein))) } else pv.o.quaternion.identity();
      pv.o.scale.setScalar(.55 + .45 * ein);
    }
    for (i = 0; i < bolts.length; i++) {
      var B = bolts[i], P2 = PARTS[B.p], bin = P2.ord * IN_GAP + B.dl, e1 = easeOut((tt - bin) / .6);
      var st2 = A_ST + P2.ord * A_GAP - .08, e2 = ease3((tt - st2) / (A_DUR * .8)), sc = e1 * (1 - e2);
      bv.copy(B.ex).lerp(B.as, e2); bv.y += Math.sin(tt * 2.6 + B.ph) * .008 * (1 - e2) + (1 - e1) * .12;
      bq.setFromAxisAngle(B.ax, tt * B.sp * (1 - e2)).multiply(B.q);
      bM.compose(bv, bq, bs.set(sc, sc, sc)); B.m.setMatrixAt(B.i, bM);
    }
    bms[0].instanceMatrix.needsUpdate = bms[1].instanceMatrix.needsUpdate = true;
  }
  var LB = [];
  function labels(t) {
    var W = ov.width, H = ov.height; octx.clearRect(0, 0, W, H);
    if (t < 0 || t >= T_END || !lay) return;
    var small = lay.cw < 560, fs = small ? 7 : 9.5, gap = fs + (small ? 5 : 8), hh = lay.ch / 1.4;
    octx.save(); octx.scale(dpr, dpr);
    octx.font = '600 ' + fs + 'px "JetBrains Mono", ui-monospace, monospace';
    try { octx.letterSpacing = (small ? .4 : 1.1) + 'px' } catch (_) { }
    octx.textBaseline = 'middle'; octx.lineWidth = 1;
    var top = hh * .28 + (small ? 4 : 44), bot = hh * 1.28 - 4, half = .9 * sE * lay.s * .92, i, j;
    var cols = [[], []], tw = [0, 0];
    for (i = 0; i < NP; i++) {
      var P = PARTS[i], st = A_ST + P.ord * A_GAP;
      var a = cl((t - .75 - P.ord * .07) / .3) * (1 - cl((t - st + .1) / .25));
      bv.setFromMatrixPosition(pivots[i].o.matrixWorld).project(cam);
      var it = LB[i] || (LB[i] = {}); it.a = a; it.ax = (bv.x + 1) / 2 * lay.cw; it.ay = (1 - bv.y) / 2 * lay.ch;
      it.txt = (small ? '' : (i < 9 ? '0' : '') + (i + 1) + ' ') + P.nm; it.w = octx.measureText(it.txt).width;
      cols[P.sd].push(it); tw[P.sd] = Math.max(tw[P.sd], it.w);
    }
    for (var c = 0; c < 2; c++) {
      var L = cols[c].sort(function (p, q) { return p.ay - q.ay });
      for (j = 0; j < L.length; j++) L[j].y = Math.max(top, Math.min(bot, L[j].ay), j ? L[j - 1].y + gap : top);
      for (j = L.length - 1; j >= 0; j--) L[j].y = Math.min(L[j].y, j < L.length - 1 ? L[j + 1].y - gap : bot);
      var x = c ? Math.min(lay.cw - tw[1] - 8, lay.cx + half + 6) : Math.max(tw[0] + 8, lay.cx - half - 6);
      octx.textAlign = c ? 'left' : 'right';
      for (j = 0; j < L.length; j++) {
        var it2 = L[j]; if (it2.a <= 0) continue;
        var ex = c ? x - 10 : x + 10;
        octx.globalAlpha = it2.a;
        octx.strokeStyle = 'rgba(21,48,44,.38)';
        octx.beginPath(); octx.moveTo(it2.ax, it2.ay); octx.lineTo(ex, it2.y); octx.lineTo(c ? x - 3 : x + 3, it2.y); octx.stroke();
        octx.fillStyle = '#8FD3C6'; octx.beginPath(); octx.arc(it2.ax, it2.ay, 3, 0, 6.3); octx.fill();
        octx.fillStyle = '#15302C'; octx.beginPath(); octx.arc(it2.ax, it2.ay, 1.3, 0, 6.3); octx.fill();
        octx.fillStyle = 'rgba(21,48,44,.86)'; octx.fillText(it2.txt, x, it2.y);
      }
    }
    octx.restore();
  }
  function camIntro(t) {
    if (t < 0 || t >= T_END) return [0, 0];
    if (t < A_ST) { var e = ease3(t / A_ST); return [-40 + 14 * e, 22 - 3 * e] }
    var e2 = ease3((t - A_ST) / (T_END - A_ST)); return [-26 * (1 - e2), 19 * (1 - e2)];
  }
  var hintEl = $('zr-hint'), hintOrig = hintEl ? hintEl.innerHTML : '';
  function setHint(s) { if (!hintEl) return; if (s === null) { hintEl.innerHTML = hintOrig; return } if (hintEl.textContent !== s) hintEl.textContent = s }
  function frame() {
    raf = 0; if (!lay) return;
    var t = clock(), ci = camIntro(t);
    qB.setFromEuler(eul.set((ci[1] + 4) * DEG, ci[0] * DEG, 0)); root.quaternion.multiplyQuaternions(qU, qB);
    pose(t);
    renderer.render(scene, cam);
    labels(t);
    if (building) {
      var n = 0; for (var j = 0; j < NP; j++) if (t >= A_ST + PARTS[j].ord * A_GAP + A_DUR * .6) n++;
      setHint(t < 1 ? '◇ PARTS INBOUND' : t < A_ST ? '◇ EXPLODED VIEW · ' + NP + ' PARTS' : '◆ ASSEMBLING · ' + (n < 10 ? '0' : '') + n + '/' + NP);
    }
    if (building && t >= T_END) {
      building = false; setHint(null);
      var sd = $('zr-shadow'); if (sd) sd.style.opacity = 1;
      var st2 = $('zr-stage'); if (st2) { st2.classList.remove('flash'); void st2.offsetWidth; st2.classList.add('flash') }
    }
    if ((started && t < T_END) || down || Math.abs(vx) + Math.abs(vy) > .02 || homeA) req();
  }
  function req() { if (!raf) raf = requestAnimationFrame(tick) }
  var lastFrame = 0;
  function tick(now) {
    raf = 0; var dt = lastFrame ? Math.min((now - lastFrame) / 1000, .05) : .016; lastFrame = now;
    if (homeA) { var r = Math.min((now - homeA.s) / homeA.d, 1), e = ease3(r); qU.slerpQuaternions(homeA.q0, qT.identity(), e); if (r >= 1) { homeA = null; qU.identity() } }
    else if (!down && Math.abs(vx) + Math.abs(vy) > .02) { spin(vx * dt, vy * dt); var k = Math.pow(.04, dt); vx *= k; vy *= k } else if (!down) { vx = 0; vy = 0 }
    frame(); if (!raf) lastFrame = 0;
  }
  function intro(delay) {
    if (started) return;
    setTimeout(function () {
      if (started) return;
      started = true;
      if (reduce) { frame(); return }
      building = true;
      var sd = $('zr-shadow'); if (sd) sd.style.opacity = 0;
      t0 = performance.now(); req();
    }, delay || 0);
  }
  api.busy = function () { return building };
  api.intro = intro;
  api.home = function () {
    vx = vy = 0;
    if (Math.abs(qU.w) > .99996) { qU.identity(); frame(); return }
    if (qU.w < 0) { qU.x = -qU.x; qU.y = -qU.y; qU.z = -qU.z; qU.w = -qU.w }
    homeA = { s: performance.now(), d: 420, q0: qU.clone() }; req();
  };

  /* 드래그 회전 */
  var down = false, moved = false, sx = 0, sy = 0, lx = 0, ly = 0, lt = 0;
  bike.addEventListener('pointerdown', function (e) {
    if (building || bike.classList.contains('dash') || bike.classList.contains('ign') || bike.classList.contains('ret')) return;
    down = true; moved = false; sx = lx = e.clientX; sy = ly = e.clientY; lt = performance.now(); vx = vy = 0; homeA = null;
  });
  window.addEventListener('pointermove', function (e) {
    if (!down) return;
    if (!moved) { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) < 7) return; moved = true; bike.classList.add('grab'); try { bike.setPointerCapture(e.pointerId) } catch (_) { } }
    var now = performance.now(), dx = e.clientX - lx, dy = e.clientY - ly, dt = Math.max((now - lt) / 1000, .001);
    spin(dx * .5, dy * .5);
    vx = vx * .6 + (dx * .5 / dt) * .4; vy = vy * .6 + (dy * .5 / dt) * .4; lx = e.clientX; ly = e.clientY; lt = now; req();
  });
  function up() {
    if (!down) return; down = false; bike.classList.remove('grab');
    if (moved) { api._dragUntil = Date.now() + 350; if (performance.now() - lt > 90) vx = vy = 0; vx = Math.max(-900, Math.min(900, vx)); vy = Math.max(-900, Math.min(900, vy)); req() }
  }
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', function () { if (down) { down = false; bike.classList.remove('grab'); if (moved) api._dragUntil = Date.now() + 350 } });

  if (window.ResizeObserver) new ResizeObserver(function () { layout() }).observe(bike.parentNode);
  window.addEventListener('resize', layout);
  layout();
  bike.classList.add('v3d');
  if (api._pending !== null && api._pending !== undefined) intro(api._pending);
  setTimeout(function () { if (!started) intro(0) }, 7000);
}

(function boot() {
  var bike = $('zr-bike'); if (!bike) { setTimeout(boot, 60); return }
  var img = bike.querySelector('img');
  try { var c = document.createElement('canvas'); if (!(c.getContext('webgl2') || c.getContext('webgl'))) return } catch (_) { return }
  start(bike, img);
})();
