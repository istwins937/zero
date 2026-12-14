/* ─────────────────────────────────────────────
   방명록 서버 (Vercel이 자동으로 /api/guestbook 주소로 돌려줘요)
   방명록 글은 내 GitHub 저장소의 "guestbook-data" 브랜치에 guestbook.json으로 저장돼요.
   (이 브랜치는 vercel.json에서 배포를 꺼 둬서, 글이 올라와도 사이트가 다시 배포되지 않아요)

   Vercel → 내 프로젝트 → Settings → Environment Variables 에 넣을 것:
     GB_TOKEN  : 방명록 저장용 GitHub 토큰 (내 저장소 Contents: Read and write)
     GB_REPO   : 저장할 저장소, 예) myname/my-homepage
     GB_BRANCH : (선택) 저장할 브랜치 이름. 비우면 guestbook-data
     SITE_REPO : (선택) 방명록을 사이트와 다른 저장소에 둘 때, 사이트 저장소 이름 (주인 확인용)
   ───────────────────────────────────────────── */
const crypto = require('crypto');

const API = 'https://api.github.com';
const FILE = 'guestbook.json';
const MAX_NAME = 20, MAX_TEXT = 1000, MAX_REPLY = 1000;

function gh(path, opt = {}) {
  return fetch(API + path, Object.assign({}, opt, {
    headers: Object.assign({ Authorization: 'Bearer ' + process.env.GB_TOKEN, Accept: 'application/vnd.github+json', 'User-Agent': 'homepage-guestbook' }, opt.headers || {})
  }));
}
const repo = () => process.env.GB_REPO;
const branch = () => process.env.GB_BRANCH || 'guestbook-data';

// 저장 브랜치가 없으면 기본 브랜치에서 하나 만들어요
async function ensureBranch() {
  const r = await gh(`/repos/${repo()}/git/ref/heads/${encodeURIComponent(branch())}`);
  if (r.ok) return;
  const info = await (await gh(`/repos/${repo()}`)).json();
  const base = await (await gh(`/repos/${repo()}/git/ref/heads/${encodeURIComponent(info.default_branch || 'main')}`)).json();
  await gh(`/repos/${repo()}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + branch(), sha: base.object.sha }) });
}

async function load() {
  const r = await gh(`/repos/${repo()}/contents/${FILE}?ref=${encodeURIComponent(branch())}`, { cache: 'no-store' });
  if (r.status === 404) return { list: [], sha: null };
  if (!r.ok) throw new Error('read ' + r.status);
  const f = await r.json();
  return { list: JSON.parse(Buffer.from(f.content, 'base64').toString('utf8') || '[]'), sha: f.sha };
}

async function save(list, sha, message) {
  const body = { message, branch: branch(), content: Buffer.from(JSON.stringify(list, null, 1) + '\n').toString('base64') };
  if (sha) body.sha = sha;
  const r = await gh(`/repos/${repo()}/contents/${FILE}`, { method: 'PUT', body: JSON.stringify(body) });
  if (r.status === 409 || r.status === 422) { const e = new Error('conflict'); e.conflict = true; throw e; }
  if (!r.ok) throw new Error('write ' + r.status);
}

// 동시에 두 사람이 쓰면 다시 읽어서 한 번 더 시도해요
async function change(fn, message) {
  for (let i = 0; i < 3; i++) {
    const { list, sha } = await load();
    const out = fn(list);
    if (out && out.error) return out;
    try { await save(list, sha, message); return out || { ok: true }; }
    catch (e) { if (!e.conflict) throw e; }
  }
  throw new Error('busy');
}

function hash(pw, salt) { return crypto.scryptSync(String(pw), salt, 32).toString('hex'); }

// 관리자 확인: 사이트 관리 메뉴에 쓰는 GitHub 토큰이 이 저장소에 쓸 수 있으면 주인이에요
async function isOwner(req) {
  const t = String(req.headers['x-admin-token'] || '').trim();
  if (!t) return false;
  try {
    const r = await fetch(`${API}/repos/${process.env.SITE_REPO || repo()}`, { headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json', 'User-Agent': 'homepage-guestbook' } });
    if (!r.ok) return false;
    const d = await r.json();
    return !!(d.permissions && d.permissions.push);
  } catch (e) { return false; }
}

// 화면에 보낼 모양: 비밀번호는 절대 안 보내고, 비밀글 내용은 주인에게만 보내요
function view(e, owner) {
  const hidden = e.secret && !owner;
  return { id: e.id, name: e.name, date: e.date, secret: !!e.secret, text: hidden ? null : e.text, reply: e.reply ? { date: e.reply.date, text: hidden ? null : e.reply.text } : null };
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = []; for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.GB_TOKEN || !process.env.GB_REPO) return res.status(503).json({ error: 'setup', message: '방명록 서버 설정(GB_TOKEN, GB_REPO)이 아직 없어요.' });
  try {
    const owner = await isOwner(req);
    if (req.method === 'GET') {
      const { list } = await load();
      return res.status(200).json({ owner, entries: list.map(e => view(e, owner)) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const b = await readBody(req);

    if (b.action === 'add') {
      if (b.website) return res.status(200).json({ ok: true }); // 스팸 봇이 채우는 숨은 칸
      const name = String(b.name || '').trim().slice(0, MAX_NAME);
      const text = String(b.text || '').trim().slice(0, MAX_TEXT);
      const pw = String(b.password || '');
      if (!name || !text) return res.status(400).json({ error: 'empty', message: '이름과 내용을 적어주세요.' });
      if (pw.length < 4) return res.status(400).json({ error: 'pw', message: '비밀번호는 4글자 이상이에요.' });
      await ensureBranch();
      const salt = crypto.randomBytes(8).toString('hex');
      const entry = { id: Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), name, text, secret: !!b.secret, date: new Date().toISOString(), salt, pw: hash(pw, salt), reply: null };
      await change(list => { list.unshift(entry); }, 'Guestbook: new message');
      return res.status(200).json({ ok: true });
    }

    if (b.action === 'delete') {
      const out = await change(list => {
        const i = list.findIndex(e => e.id === b.id);
        if (i < 0) return { error: 'gone', message: '이미 지워진 글이에요.' };
        if (!owner && hash(String(b.password || ''), list[i].salt) !== list[i].pw) return { error: 'pw', message: '비밀번호가 달라요.' };
        list.splice(i, 1);
      }, 'Guestbook: delete message');
      return res.status(out.error ? 400 : 200).json(out);
    }

    if (b.action === 'reply') {
      if (!owner) return res.status(403).json({ error: 'owner', message: '주인만 답글을 달 수 있어요.' });
      const text = String(b.text || '').trim().slice(0, MAX_REPLY);
      const out = await change(list => {
        const e = list.find(x => x.id === b.id);
        if (!e) return { error: 'gone', message: '이미 지워진 글이에요.' };
        e.reply = text ? { text, date: new Date().toISOString() } : null; // 빈 답글이면 답글 지우기
      }, 'Guestbook: reply');
      return res.status(out.error ? 400 : 200).json(out);
    }

    return res.status(400).json({ error: 'action' });
  } catch (e) {
    return res.status(500).json({ error: 'server', message: '잠시 뒤에 다시 해주세요.' });
  }
};
