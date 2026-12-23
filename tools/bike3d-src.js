/* ZERO × DR.ROSE — 3D 바이크 (GLB 모델 · 조립 인트로 · 360° 드래그 회전) */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Object3D, Mesh, BufferGeometry, BufferAttribute,
  DirectionalLight, PMREMGenerator, InstancedMesh, CylinderGeometry, MeshStandardMaterial, ACESFilmicToneMapping, SRGBColorSpace, DoubleSide, Matrix4, Vector3, Quaternion, Euler
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { NT, PCLS, RLE } from './bike3d-baked.js';

var api = window.ZR3D || {};
var $ = api._$ || function (id) { return document.getElementById(id) };
var SRC = api._src || '3d/bike.glb';

/* 모델 좌표(m): 길이 1.0 (x −0.5…0.5, 앞=+x), 바닥 y=0. 스프라이트 중심 ↔ y 0.275 */
var CY = 0.275;
var RW = { x: -0.3338, y: 0.1704, r: 0.1663 }, FW = { x: 0.3312, y: 0.1684, r: 0.1706 };
/* 시간(초): 부품 등장 → 분해도 정지 → 차례로 조립 */
var IN_SPAN = .8, IN_DUR = .75, A_ST = 2.2, A_SPAN = 2.1, A_DUR = .7, T_END = A_ST + A_SPAN + A_DUR + .25;
var NBOLT = 46, MINT = 900;

function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function cl(v) { return Math.max(0, Math.min(1, v)) }
function ease3(t) { t = cl(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }
function easeOut(t) { t = cl(t); return 1 - Math.pow(1 - t, 3) }
function backOut(t) { t = cl(t); var c = 1.3; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2) }

/* 겉면 하나로 된 모델을 텍스처 색으로 나눈다: 민트·흰 패널 / 검정·금속 기계부 / 바퀴 / 시트 → 이어진 조각마다 하나의 부품 */
function segment(gltfScene) {
  gltfScene.updateMatrixWorld(true);
  var src = null; gltfScene.traverse(function (o) { if (o.isMesh && !src) src = o });
  if (!src) throw new Error('no mesh');
  var g = src.geometry, Q = src.matrixWorld.clone(), pos = g.attributes.position, uv = g.attributes.uv, idx = g.index.array;
  var nv = pos.count, nt = idx.length / 3, P = new Float32Array(nv * 3), v = new Vector3(), i, j, t;
  for (i = 0; i < nv; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(Q); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z }
  /* 텍스처를 작게 읽는다 */
  var TW = 256, px = null, map = src.material.map;
  try { var cv = document.createElement('canvas'); cv.width = cv.height = TW; var cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(map.image, 0, 0, TW, TW); px = cx.getImageData(0, 0, TW, TW).data } catch (_) { }
  var flip = map && map.flipY;
  function col(vi, out) {
    var u = uv.getX(vi), w = uv.getY(vi); u -= Math.floor(u); w -= Math.floor(w); if (flip) w = 1 - w;
    var o = ((Math.min(TW - 1, w * TW | 0)) * TW + Math.min(TW - 1, u * TW | 0)) * 4; out[0] += px[o]; out[1] += px[o + 1]; out[2] += px[o + 2];
  }
  /* 같은 자리 꼭짓점 합치기 */
  var key = new Map(), W = new Int32Array(nv);
  for (i = 0; i < nv; i++) { var k = Math.round((P[i * 3] + 1) * 2e4) * 1e10 + Math.round((P[i * 3 + 1] + 1) * 2e4) * 1e5 + Math.round((P[i * 3 + 2] + 1) * 2e4); var r = key.get(k); if (r === undefined) { key.set(k, i); r = i } W[i] = r }
  key = null;
  /* 삼각형 분류: 0 기계 중심 · 1 패널 · 2 뒷바퀴 · 3 앞바퀴 · 4 시트 · 5 포크 · 6 스윙암·머플러 */
  var C = new Float32Array(nt * 3), cls = new Uint8Array(nt), cc = [0, 0, 0];
  for (t = 0; t < nt; t++) {
    var a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    var x = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, z = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3, az = Math.abs(z);
    C[t * 3] = x; C[t * 3 + 1] = y; C[t * 3 + 2] = z;
    if (Math.hypot(x - RW.x, y - RW.y) < RW.r * 1.03 && az < 0.072) { cls[t] = 2; continue }
    if (Math.hypot(x - FW.x, y - FW.y) < FW.r * 1.03 && az < 0.072) { cls[t] = 3; continue }
    var body = false;
    if (px) { cc[0] = cc[1] = cc[2] = 0; col(a, cc); col(b, cc); col(c, cc); var R = cc[0] / 765, G = cc[1] / 765, B = cc[2] / 765, mx = Math.max(R, G, B), mn = Math.min(R, G, B), L = (R + G + B) / 3;
      body = (G > R + .06 && B > R + .02 && L > .38) || (L > .66 && mx - mn < .14) }
    if (x > .3 && y > .47) body = true; /* 스크린 */
    if (!body && x < -0.04 && y > 0.40 && az < 0.11) { cls[t] = 4; continue }
    cls[t] = body ? 1 : (x > 0.2 && y > 0.1 ? 5 : (x < -0.1 && y < 0.33 ? 6 : 0));
  }
  /* 이웃 삼각형 */
  var em = new Map(), NB = new Int32Array(nt * 3).fill(-1), fill = new Uint8Array(nt);
  for (t = 0; t < nt; t++) for (j = 0; j < 3; j++) {
    var p0 = W[idx[t * 3 + j]], p1 = W[idx[t * 3 + (j + 1) % 3]], ek = p0 < p1 ? p0 * nv + p1 : p1 * nv + p0, o2 = em.get(ek);
    if (o2 === undefined) em.set(ek, t); else if (o2 >= 0) { if (fill[t] < 3) NB[t * 3 + fill[t]++] = o2; if (fill[o2] < 3) NB[o2 * 3 + fill[o2]++] = t; em.set(ek, -1) }
  }
  em = null;
  /* 가는 무늬(검은 글씨·줄)는 주변 색에 맞춘다 */
  for (var it = 0; it < 4; it++) for (t = 0; t < nt; t++) {
    var me = cls[t]; if (me !== 0 && me !== 1 && me !== 5 && me !== 6) continue;
    var other = me === 1 ? 0 : 1, cnt = 0, alt = -1;
    for (j = 0; j < 3; j++) { var q = NB[t * 3 + j]; if (q < 0) continue; var cq = cls[q]; if ((other === 1 && cq === 1) || (other === 0 && (cq === 0 || cq === 5 || cq === 6))) { cnt++; alt = cq } }
    if (cnt >= 2) cls[t] = alt;
  }
  /* 패널을 자리별로 나눈다: 10 꼬리 · 11 탱크 · 12 앞카울 · 13/14 옆 패널 · 15 아래 카울 · 16 앞 펜더 */
  for (t = 0; t < nt; t++) {
    if (cls[t] !== 1) continue;
    var X = C[t * 3], Y = C[t * 3 + 1], Z = C[t * 3 + 2];
    cls[t] = X < -0.12 ? 10 : (X >= 0.22 && Y > 0.3) ? 12 : (Y > 0.4 && Math.abs(Z) < 0.12) ? 11 : (X >= 0.22) ? 16 : Y < 0.16 ? 15 : Z < 0 ? 13 : 14;
  }
  /* 이어진 조각 */
  var comp = new Int32Array(nt).fill(-1), comps = [], stack = [];
  for (t = 0; t < nt; t++) {
    if (comp[t] >= 0) continue;
    var id = comps.length, cs = { cls: cls[t], n: 0, tris: [] }; comps.push(cs); comp[t] = id; stack.push(t);
    while (stack.length) { var u2 = stack.pop(); cs.n++; cs.tris.push(u2);
      for (j = 0; j < 3; j++) { var w2 = NB[u2 * 3 + j]; if (w2 >= 0 && comp[w2] < 0 && cls[w2] === cs.cls) { comp[w2] = id; stack.push(w2) } } }
  }
  /* 작은 조각은 가장 많이 맞닿은 이웃에 붙인다 */
  var alias = comps.map(function (_, k) { return k });
  function root(k) { while (alias[k] !== k) k = alias[k] = alias[alias[k]]; return k }
  for (var pass = 0; pass < 6; pass++) {
    var order = comps.map(function (_, k) { return k }).filter(function (k) { return root(k) === k && comps[k].n < MINT }).sort(function (p, q) { return comps[p].n - comps[q].n });
    if (!order.length) break;
    order.forEach(function (k) {
      if (root(k) !== k || comps[k].n >= MINT) return;
      var tally = new Map(), best = -1, bn = 0;
      comps[k].tris.forEach(function (tt) { for (var jj = 0; jj < 3; jj++) { var nb = NB[tt * 3 + jj]; if (nb < 0) continue; var rk = root(comp[nb]); if (rk === k) continue; var nn = (tally.get(rk) || 0) + 1; tally.set(rk, nn); if (nn > bn) { bn = nn; best = rk } } });
      if (best < 0) { var cx2 = C[comps[k].tris[0] * 3], cy2 = C[comps[k].tris[0] * 3 + 1], cz2 = C[comps[k].tris[0] * 3 + 2], bd = 1e9;
        comps.forEach(function (o3, kk) { if (root(kk) !== kk || kk === k || o3.n < MINT) return; var tt = o3.tris[0], d = Math.hypot(C[tt * 3] - cx2, C[tt * 3 + 1] - cy2, C[tt * 3 + 2] - cz2); if (d < bd) { bd = d; best = kk } }) }
      if (best < 0) return;
      alias[k] = best; var tb = comps[best]; for (var m = 0; m < comps[k].tris.length; m++) tb.tris.push(comps[k].tris[m]); tb.n += comps[k].n; comps[k].tris = []; comps[k].n = 0;
    });
  }
  var pieces = [];
  if (api._wantIds) { api._ids = new Uint8Array(nt); var pid = 0; comps.forEach(function (cs, k) { if (root(k) !== k || !cs.n) return; for (var m = 0; m < cs.n; m++) api._ids[cs.tris[m]] = pid; pid++ }) }
  comps.forEach(function (cs, k) {
    if (root(k) !== k || !cs.n) return;
    var ix = new Uint32Array(cs.n * 3), sx = 0, sy = 0, sz = 0;
    for (var m = 0; m < cs.n; m++) { var tt = cs.tris[m]; ix[m * 3] = idx[tt * 3]; ix[m * 3 + 1] = idx[tt * 3 + 1]; ix[m * 3 + 2] = idx[tt * 3 + 2]; sx += C[tt * 3]; sy += C[tt * 3 + 1]; sz += C[tt * 3 + 2] }
    pieces.push({ cls: cs.cls, n: cs.n, index: ix, cen: [sx / cs.n, sy / cs.n, sz / cs.n] });
  });
  if (api._wantIds) api._pcls = pieces.map(function (p) { return p.cls });
  return { src: src, Q: Q, pieces: pieces };
}

/* 미리 계산해 둔 나누기를 쓴다 (모델이 바뀌어 맞지 않으면 null) */
function fromBaked(gltfScene) {
  gltfScene.updateMatrixWorld(true);
  var src = null; gltfScene.traverse(function (o) { if (o.isMesh && !src) src = o });
  if (!src || !src.geometry.index) return null;
  var idx = src.geometry.index.array, nt = idx.length / 3;
  if (nt !== NT) return null;
  var bin = atob(RLE), ids = new Uint8Array(nt), o = 0, t = 0, np = PCLS.length;
  while (o < bin.length && t < nt) { var id = bin.charCodeAt(o++), n = 0, sh = 0, b; do { b = bin.charCodeAt(o++); n += (b & 127) * Math.pow(2, sh); sh += 7 } while (b & 128); if (id >= np) return null; ids.fill(id, t, t + n); t += n }
  if (t !== nt) return null;
  var Q = src.matrixWorld.clone(), pos = src.geometry.attributes.position, v = new Vector3(), i;
  var cnt = new Int32Array(np), S = new Float64Array(np * 3);
  for (t = 0; t < nt; t++) cnt[ids[t]]++;
  var lists = PCLS.map(function (_, k) { return new Uint32Array(cnt[k] * 3) }), fillN = new Int32Array(np);
  for (t = 0; t < nt; t++) { var k = ids[t], L = lists[k], f = fillN[k]++ * 3;
    for (i = 0; i < 3; i++) { var vi = idx[t * 3 + i]; L[f + i] = vi; v.fromBufferAttribute(pos, vi); S[k * 3] += v.x; S[k * 3 + 1] += v.y; S[k * 3 + 2] += v.z } }
  var pieces = [];
  for (k = 0; k < np; k++) { if (!cnt[k]) continue; v.set(S[k * 3], S[k * 3 + 1], S[k * 3 + 2]).multiplyScalar(1 / (cnt[k] * 3)).applyMatrix4(Q);
    pieces.push({ cls: PCLS[k], n: cnt[k], index: lists[k], cen: [v.x, v.y, v.z] }) }
  return { src: src, Q: Q, pieces: pieces };
}

/* 조각마다 분해 위치·회전·조립 순서 */
function plan(pieces) {
  var rnd = mulberry(5), RANK = { 0: 0, 6: 1, 2: 2, 3: 3, 5: 4, 15: 5, 16: 6, 13: 7, 14: 7.5, 11: 8, 10: 9, 4: 10, 12: 11, 1: 8 };
  pieces.forEach(function (p) {
    var c = p.cen, o;
    if (p.cls === 2) { p.wheel = RW; p.cen = [RW.x, RW.y, 0]; o = [-0.36, -0.04, 0]; p.ax = [0, 0, 1]; p.ang = 6.3 }
    else if (p.cls === 3) { p.wheel = FW; p.cen = [FW.x, FW.y, 0]; o = [0.36, -0.04, 0]; p.ax = [0, 0, 1]; p.ang = -6.3 }
    else if (p.cls === 0 && p.n > 20000) { o = [0, -0.03, 0]; p.ax = null; p.ang = 0 }
    else if (p.cls === 5) { o = [0.2, 0.06, 0.02 + c[2] * .6] }
    else if (p.cls === 6) { o = [-0.16, -0.1, 0.06 + c[2] * 1.2] }
    else if (p.cls === 4) { o = [-0.12, 0.2, 0] }
    else {
      var D0 = { 10: [-0.22, 0.13, 0], 11: [0, 0.18, 0], 12: [0.26, 0.1, 0], 13: [0.06, 0.04, -0.3], 14: [0.15, -0.1, 0.26], 15: [-0.03, -0.17, 0.05], 16: [0.17, -0.07, 0] }[p.cls] || [0, 0.15, 0];
      var j1 = rnd() - .5, j2 = rnd() - .5;
      o = [D0[0] + (c[0] - 0.02) * .25 + j1 * .03, D0[1] + (c[1] - 0.3) * .25 + j2 * .03, D0[2] + c[2] * .5];
    }
    p.off = o;
    if (p.ax === undefined) { p.ax = [rnd() - .5, rnd() - .5, rnd() - .5]; var al = Math.hypot(p.ax[0], p.ax[1], p.ax[2]) || 1; p.ax = [p.ax[0] / al, p.ax[1] / al, p.ax[2] / al]; p.ang = (rnd() - .5) * .7 }
    p.rk = (RANK[p.cls] || 0) * 10 + c[1] * 2;
  });
  var srt = pieces.slice().sort(function (a, b) { return a.rk - b.rk });
  srt.forEach(function (p, k) { p.ord = k / Math.max(1, srt.length - 1) });
  return pieces;
}

function start(bike, img) {
  var wrap = document.createElement('div'); wrap.className = 'bk3d';
  /* 대기 중 살짝 떨리는 느낌 (처음 픽셀 오토바이와 같은 움직임) */
  try {
    var css = document.createElement('style');
    css.textContent = '.bike.idle .bk3d canvas{animation:zrIdle3d .14s steps(2) infinite}@keyframes zrIdle3d{50%{transform:translateY(1px)}}';
    var rn = bike.getRootNode ? bike.getRootNode() : document;
    (rn && rn.host ? rn : (document.head || document.documentElement)).appendChild(css);
  } catch (_) { }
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
    var S, t0s = performance.now();
    try { S = (!api._wantIds && fromBaked(gltf.scene)) || segment(gltf.scene) } catch (e) { try { console.warn('3D bike:', e.message) } catch (_) { } return }
    api._segMs = Math.round(performance.now() - t0s); api._pieces = S.pieces.length;
    var mat = S.src.material; mat.side = DoubleSide;
    var pivots = plan(S.pieces).map(function (p) {
      var geo = new BufferGeometry();
      for (var name in S.src.geometry.attributes) geo.setAttribute(name, S.src.geometry.attributes[name]);
      geo.setIndex(new BufferAttribute(p.index, 1));
      var pp = new Object3D(); pp.position.set(p.cen[0], p.cen[1], p.cen[2]); model.add(pp);
      var mesh = new Mesh(geo, mat); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
      mesh.matrix.copy(new Matrix4().makeTranslation(-p.cen[0], -p.cen[1], -p.cen[2]).multiply(S.Q));
      pp.add(mesh);
      return { o: pp, cen: p.cen, P: p };
    });
    var NP = pivots.length;
    /* 볼트·너트: 분해도 사이에 떠 있다가 부품과 함께 들어간다 */
    var bm = new MeshStandardMaterial({ color: 0x3b4446, metalness: .85, roughness: .32 });
    var gN = new CylinderGeometry(.0095, .0095, .007, 6), gS = new CylinderGeometry(.0035, .0035, .034, 8);
    var half = Math.ceil(NBOLT / 2), iN = new InstancedMesh(gN, bm, half), iS = new InstancedMesh(gS, bm, NBOLT - half);
    iN.frustumCulled = iS.frustumCulled = false; model.add(iN); model.add(iS);
    var br = mulberry(23), bolts = [];
    for (var b = 0; b < NBOLT; b++) {
      var bp = Math.floor(br() * NP), pr2 = pivots[bp].P, pc2 = pivots[bp].cen, f = .3 + br() * .45;
      var ex = new Vector3(pc2[0] + pr2.off[0] * f + (br() - .5) * .09, pc2[1] + pr2.off[1] * f + (br() - .5) * .07, pc2[2] + pr2.off[2] * f + (br() - .5) * .09);
      var as = new Vector3(pc2[0] + (br() - .5) * .03, pc2[1] + (br() - .5) * .03, pc2[2] + (br() - .5) * .03);
      bolts.push({ m: b < half ? iN : iS, i: b < half ? b : b - half, p: bp, ex: ex, as: as,
        q: new Quaternion().setFromEuler(new Euler(br() * 6.3, br() * 6.3, br() * 6.3)), ax: new Vector3(br() - .5, br() - .5, br() - .5).normalize(), sp: 1 + br() * 2.5, dl: .2 + br() * .5, ph: br() * 6.3 });
    }
    gltf.scene.clear && gltf.scene.clear();
    run(bike, wrap, renderer, scene, cam, root, scaler, pivots, bolts, [iN, iS]);
  }, undefined, function (e) { try { console.warn('3D bike: load failed', e && e.message) } catch (_) { } });
}

function run(bike, wrap, renderer, scene, cam, root, scaler, pivots, bolts, bms) {
  var NP = pivots.length;
  var DEG = Math.PI / 180, FOV = 16;
  var qU = new Quaternion(), qB = new Quaternion(), qT = new Quaternion(), eul = new Euler(), AX = new Vector3(1, 0, 0), AY = new Vector3(0, 1, 0);
  var t0 = 0, raf = 0, lay = null, vx = 0, vy = 0, homeA = null, started = false, building = false;
  /* 화면 기준으로 돌린다: 좌우 드래그 = 세로축, 상하 드래그 = 가로축 (제한 없이 360°) */
  function spin(dx, dy) { if (dx) qU.premultiply(qT.setFromAxisAngle(AY, dx * DEG)); if (dy) qU.premultiply(qT.setFromAxisAngle(AX, dy * DEG)); qU.normalize() }
  var reduce = false; try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch (_) { }
  var q = new Quaternion(), axv = new Vector3(), bv = new Vector3(), bq = new Quaternion(), bs = new Vector3(), bM = new Matrix4(), sE = .8, G = 1, dpr = 1;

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
    sE = Math.max(.5, Math.min(.72, Math.min(lay.cx, hw - lay.cx) / bw / .95));
    scaler.scale.setScalar(bw * G);
    frame();
  }
  function clock() { if (typeof api._ft === 'number') return api._ft; return 99 } /* 조립 연출 없음: 처음부터 완성된 오토바이 */
  api._frame = function () { frame() };
  function tA(P) { return A_ST + P.ord * A_SPAN }
  function pose(t) {
    var tt = t < 0 ? 0 : t, i;
    G = sE + (1 - sE) * ease3((tt - A_ST) / (T_END - .25 - A_ST));
    if (lay) scaler.scale.setScalar(lay.s * G);
    for (i = 0; i < NP; i++) {
      var pv = pivots[i], P = pv.P, tin = P.ord * IN_SPAN, ein = easeOut((tt - tin) / IN_DUR), b = backOut((tt - tA(P)) / A_DUR), k = 1 - b;
      var far = k + .9 * (1 - ein), bob = Math.sin(tt * 2.2 + i * 1.7) * .006 * k * ein;
      pv.o.visible = tt > tin;
      pv.o.position.set(pv.cen[0] + P.off[0] * far, pv.cen[1] + P.off[1] * far + bob, pv.cen[2] + P.off[2] * far);
      if (P.ax) { pv.o.quaternion.setFromAxisAngle(axv.set(P.ax[0], P.ax[1], P.ax[2]), P.ang * (k + .6 * (1 - ein))) } else pv.o.quaternion.identity();
      pv.o.scale.setScalar(.55 + .45 * ein);
    }
    for (i = 0; i < bolts.length; i++) {
      var B = bolts[i], P2 = pivots[B.p].P, bin = P2.ord * IN_SPAN + B.dl, e1 = easeOut((tt - bin) / .6);
      var e2 = ease3((tt - tA(P2) + .08) / (A_DUR * .8)), sc = e1 * (1 - e2);
      bv.copy(B.ex).lerp(B.as, e2); bv.y += Math.sin(tt * 2.6 + B.ph) * .008 * (1 - e2) + (1 - e1) * .12;
      bq.setFromAxisAngle(B.ax, tt * B.sp * (1 - e2)).multiply(B.q);
      bM.compose(bv, bq, bs.set(sc, sc, sc)); B.m.setMatrixAt(B.i, bM);
    }
    bms[0].instanceMatrix.needsUpdate = bms[1].instanceMatrix.needsUpdate = true;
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
    if (building) {
      var n = 0; for (var j = 0; j < NP; j++) if (t >= tA(pivots[j].P) + A_DUR * .6) n++;
      setHint(t < A_ST ? '◇ PARTS INBOUND' : '◆ ASSEMBLING · ' + (n < 10 ? '0' : '') + n + '/' + NP);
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
      frame();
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
