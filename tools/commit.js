/* 한 번에 저장: 글 하나를 올릴 때 사진·본문·목록을 GitHub에 "저장 1번(커밋 1개)"으로 묶어 올려요.
   - 사진은 미리 올려두기만 하고(blob), 마지막에 한 번에 저장해요 → Vercel 배포도 1번.
   - 중간에 실패하면 아무것도 안 바뀌어요. 이미 올려둔 사진은 기억해 뒀다가 다시 누르면 같이 저장돼요.
   - 그사이 다른 곳에서 먼저 저장됐으면 덮어쓰지 않고 멈춰요. */
(function () {
  const G = window.SITE_CONFIG.github, REPO = 'https://api.github.com/repos/' + G.owner + '/' + G.repo, BRANCH = G.branch || 'main';
  let leftover = {}; // 실패한 저장에서 올려둔 사진 { path: blobSha }

  window.GHBatch = {
    async start(token) {
      const H = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
      const api = async (path, opt) => {
        const r = await fetch(REPO + path, Object.assign({ cache: 'no-store', headers: H }, opt || {}));
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { const e = new Error(`GitHub 저장 실패 (${r.status}): ${d.message || ''}`); e.status = r.status; throw e; }
        return d;
      };
      const head = (await api(`/git/ref/heads/${BRANCH}`)).object.sha;
      const base = (await api(`/git/commits/${head}`)).tree.sha;
      const items = new Map(Object.entries(leftover).map(([p, sha]) => [p, { path: p, mode: '100644', type: 'blob', sha }]));
      return {
        // 파일 하나 올려두기 (아직 저장 전). base64 내용
        async put(path, b64) {
          const b = await api('/git/blobs', { method: 'POST', body: JSON.stringify({ content: b64, encoding: 'base64' }) });
          items.set(path, { path, mode: '100644', type: 'blob', sha: b.sha });
          if (path.startsWith('img/')) leftover[path] = b.sha;
        },
        del(path) { items.set(path, { path, mode: '100644', type: 'blob', sha: null }); },
        // 모아둔 걸 저장 1번으로 올려요
        async commit(message) {
          if (!items.size) return;
          const tree = await api('/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: base, tree: [...items.values()] }) });
          const c = await api('/git/commits', { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [head] }) });
          try { await api(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) }); }
          catch (e) {
            if (e.status === 422 || e.status === 409) throw new Error('그사이 다른 곳에서 먼저 저장됐어요. 아무것도 안 바뀌었으니 저장 버튼을 한 번 더 눌러주세요.');
            throw e;
          }
          leftover = {};
        }
      };
    }
  };
})();
