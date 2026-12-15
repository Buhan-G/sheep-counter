// 小羊计数 — row counter for knitting & crochet. Works offline; data stays on this device.
(function () {
  const app = document.getElementById('app');
  const sheetRoot = document.getElementById('sheet-root');
  document.getElementById('art-defs').innerHTML = ART_DEFS;

  const S = Store.load();
  const ui = { status: 'active', craft: 'all', editing: null };
  const CRAFT = { knit: '棒针', crochet: '钩针' };
  const STATUS = [['planned', '计划中'], ['active', '进行中'], ['done', '已完成']];
  const urlCache = {};

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function project(id) { return S.projects.find(function (p) { return p.id === id; }); }
  function icon(kind, size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 16 16" aria-hidden="true">' + (kind === 'crochet' ? ART_HOOK : ART_KNIT) + '</svg>';
  }
  const ICON_BACK = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 3 L5 9 L11 15" stroke="#4A3A2C" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_MORE = '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="4" cy="10" r="1.8" fill="#4A3A2C"/><circle cx="10" cy="10" r="1.8" fill="#4A3A2C"/><circle cx="16" cy="10" r="1.8" fill="#4A3A2C"/></svg>';
  const ICON_PLUS = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 3 V15 M3 9 H15" stroke="#4A3A2C" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_ZOOM = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.2" stroke="#4A3A2C" stroke-width="1.6" fill="none"/><path d="M9.2 9.2 L12.5 12.5 M6 4 V8 M4 6 H8" stroke="#4A3A2C" stroke-width="1.6" stroke-linecap="round"/></svg>';

  function relDay(ts) {
    if (!ts) return '还没开始';
    const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const d1 = new Date(ts); d1.setHours(0, 0, 0, 0);
    const days = Math.round((d0 - d1) / 86400000);
    if (days <= 0) return '今天';
    if (days === 1) return '昨天';
    if (days < 30) return days + '天前';
    const d = new Date(ts);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  // A self-made project has no pattern file: it just counts rows (optionally up to a total).
  function patternFor(p) {
    if (p.patternId) return Store.getPattern(p.patternId);
    const total = parseInt(p.totalRows, 10) || 0;
    const rows = [];
    for (let i = 0; i < total; i++) rows.push({ text: '', before: 0, after: 0 });
    return { simple: true, unit: p.unit || '行', rows: total ? rows : null };
  }
  function progressOf(p) {
    const pat = patternFor(p);
    const total = pat && pat.rows ? pat.rows.length : 0;
    const done = p.finished ? total : Math.max(0, (p.row || 1) - 1);
    return { total: total, done: done, pct: total ? Math.round(done / total * 100) : 0, pattern: pat, unit: (pat && pat.unit) || '行' };
  }
  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 1800);
  }
  function loadImages(root) {
    root.querySelectorAll('[data-img]').forEach(function (el) {
      const key = el.getAttribute('data-img');
      function show(url) { el.innerHTML = '<img alt="" src="' + url + '">'; }
      if (urlCache[key]) return show(urlCache[key]);
      Store.getImage(key).then(function (blob) {
        if (!blob) return;
        urlCache[key] = URL.createObjectURL(blob);
        show(urlCache[key]);
      }).catch(function () {});
    });
  }
  function forgetImage(key) { if (urlCache[key]) { URL.revokeObjectURL(urlCache[key]); delete urlCache[key]; } }

  function shrinkImage(file, maxSide) {
    return new Promise(function (resolve) {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = function () {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', 0.88);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  // ---------- sound & screen ----------
  let audio = null;
  function chime() {
    if (!S.settings.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [659, 880].forEach(function (f, i) {
        const o = audio.createOscillator(), g = audio.createGain();
        const t = audio.currentTime + i * 0.13;
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
        o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.4);
      });
    } catch (e) {}
  }
  let wakeLock = null;
  function keepAwake(on) {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (wakeLock) return;
      navigator.wakeLock.request('screen').then(function (l) {
        wakeLock = l; l.addEventListener('release', function () { wakeLock = null; });
      }).catch(function () {});
    } else if (!on && wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
  }
  document.addEventListener('visibilitychange', function () { if (location.hash.indexOf('/count') > -1) keepAwake(true); });

  // ---------- routing ----------
  function go(hash) { if (location.hash === hash) render(); else location.hash = hash; }
  function render() {
    closeSheet();
    const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
    keepAwake(false);
    if (parts[0] === 'new') return renderNew();
    if (parts[0] === 'p' && project(parts[1])) {
      const p = project(parts[1]);
      if (parts[2] === 'count') { keepAwake(true); return renderCounter(p); }
      if (parts[2] === 'plan') return renderPlan(p);
      return renderProject(p);
    }
    ui.editing = null;
    renderList();
  }
  window.addEventListener('hashchange', render);

  // ---------- list ----------
  function renderList() {
    const counts = { planned: 0, active: 0, done: 0 };
    S.projects.forEach(function (p) { counts[p.status] = (counts[p.status] || 0) + 1; });
    const list = S.projects.filter(function (p) {
      return p.status === ui.status && (ui.craft === 'all' || p.craft === ui.craft);
    }).sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });

    let h = '<div class="screen">';
    h += '<div class="list-head"><div style="display:flex;flex-direction:column;gap:4px"><div class="muted" style="font-size:13px">今天也慢慢织</div><h1>我的羊群</h1></div>';
    h += '<svg width="120" height="52" viewBox="0 0 120 52" aria-hidden="true">' + ART_FLOCK + '</svg></div>';
    h += '<div style="display:flex;flex-direction:column;gap:10px"><div class="chips">';
    STATUS.forEach(function (s) {
      h += '<button class="chip' + (ui.status === s[0] ? ' on' : '') + '" data-status="' + s[0] + '">' + s[1] + ' ' + (counts[s[0]] || 0) + '</button>';
    });
    h += '</div><div class="chips">';
    h += '<button class="chip small' + (ui.craft === 'all' ? ' on' : '') + '" data-craft="all">全部</button>';
    ['knit', 'crochet'].forEach(function (c) {
      h += '<button class="chip small' + (ui.craft === c ? ' on' : '') + '" data-craft="' + c + '">' + icon(c, 16) + CRAFT[c] + '</button>';
    });
    h += '</div></div>';

    if (!list.length) h += '<div class="empty">这里还没有项目</div>';
    list.forEach(function (p) {
      const pr = progressOf(p);
      h += '<a class="card project-card" href="#/p/' + p.id + '">';
      h += '<div class="thumb" ' + (p.cover ? 'data-img="' + p.id + ':cover"' : '') + '>成品图</div>';
      h += '<div style="display:flex;flex-direction:column;gap:6px;flex-grow:1;min-width:0">';
      h += '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px"><span style="font-size:18px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name) + '</span><span class="num muted" style="font-weight:600;font-size:13px;white-space:nowrap">' + (pr.total ? pr.pct + '%' : pr.done + ' ' + pr.unit) + '</span></div>';
      h += '<div style="display:flex;align-items:center;gap:8px;font-size:12px" class="muted"><span class="tag">' + icon(p.craft, 15) + CRAFT[p.craft] + '</span><span>上次：' + relDay(p.lastWorked) + '</span></div>';
      if (pr.total) h += '<div class="bar"><i style="width:' + pr.pct + '%"></i></div>';
      h += '</div></a>';
    });
    h += '<button class="new-btn" id="new-btn">' + ICON_PLUS + '新项目</button>';
    h += '<input type="file" accept=".json,application/json" class="hidden-input" id="new-file">';
    h += '<input type="file" accept=".json,application/json" class="hidden-input" id="restore-file">';
    h += '<div class="footer-links"><button id="backup"><img src="icons/backup.png" alt="" class="fl-icon">备份</button><button id="restore"><img src="icons/restore.png" alt="" class="fl-icon">恢复备份</button></div>';
    h += '</div>';
    app.innerHTML = h;
    loadImages(app);

    app.querySelectorAll('[data-status]').forEach(function (b) { b.onclick = function () { ui.status = b.dataset.status; renderList(); }; });
    app.querySelectorAll('[data-craft]').forEach(function (b) { b.onclick = function () { ui.craft = b.dataset.craft; renderList(); }; });
    const nf = document.getElementById('new-file');
    document.getElementById('new-btn').onclick = function () {
      sheetRoot.innerHTML = '<div class="backdrop" id="bd"><div class="sheet" role="dialog" aria-label="新项目"><div class="grab"></div>' +
        '<button class="item" id="n-self"><span>自己填写<br><span class="muted" style="font-size:13px">名称、行数和毛线信息，离线也能用</span></span><span class="muted">›</span></button>' +
        '<button class="item" id="n-file"><span>导入行计划文件<br><span class="muted" style="font-size:13px">Claude 转换好的图解文件</span></span><span class="muted">›</span></button></div></div>';
      document.getElementById('bd').onclick = function (e) { if (e.target.id === 'bd') closeSheet(); };
      document.getElementById('n-self').onclick = function () { go('#/new'); };
      document.getElementById('n-file').onclick = function () { closeSheet(); nf.click(); };
    };
    nf.onchange = function () { if (nf.files[0]) importPattern(nf.files[0]); };
    document.getElementById('backup').onclick = exportBackup;
    const rf = document.getElementById('restore-file');
    document.getElementById('restore').onclick = function () { rf.click(); };
    rf.onchange = function () { if (rf.files[0]) importBackup(rf.files[0]); };
  }

  function validPattern(p) {
    return p && p.format === 'sheep-counter-pattern/1' && p.id && p.name && Array.isArray(p.rows) && p.rows.length &&
      p.rows.every(function (r) { return typeof r.text === 'string' && typeof r.before === 'number' && typeof r.after === 'number'; });
  }
  function createProject(pat, status) {
    Store.putPattern(pat);
    const p = {
      id: uid(), name: pat.name, craft: pat.craft === 'crochet' ? 'crochet' : 'knit', status: status,
      patternId: pat.id, row: 1, finished: false,
      details: { yarn: '', colour: '', needle: '', gauge: '', size: '', amount: '' },
      source: pat.source || '', notes: '', cover: false, chart: false,
      createdAt: Date.now(), updatedAt: Date.now(), lastWorked: 0
    };
    S.projects.push(p); Store.save();
    return p;
  }
  function importPattern(file) {
    file.text().then(function (t) {
      const pat = JSON.parse(t);
      if (!validPattern(pat)) throw new Error('bad');
      const p = createProject(pat, 'planned');
      toast('已导入：' + p.name);
      go('#/p/' + p.id);
    }).catch(function () { alert('这个文件不是小羊计数的行计划文件。'); });
  }

  function blobToDataURL(b) {
    return new Promise(function (res) { const r = new FileReader(); r.onload = function () { res(r.result); }; r.readAsDataURL(b); });
  }
  function exportBackup() {
    const patterns = {};
    S.projects.forEach(function (p) { const pat = Store.getPattern(p.patternId); if (pat) patterns[pat.id] = pat; });
    Store.allImageKeys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return Store.getImage(k).then(blobToDataURL).then(function (d) { return [k, d]; });
      }));
    }).catch(function () { return []; }).then(function (pairs) {
      const images = {}; pairs.forEach(function (kv) { images[kv[0]] = kv[1]; });
      const data = { format: 'sheep-counter-backup/1', savedAt: new Date().toISOString(), state: S, patterns: patterns, images: images };
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const name = '小羊计数备份-' + new Date().toISOString().slice(0, 10) + '.json';
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name }).catch(function () {});
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
      }
    });
  }
  function importBackup(file) {
    file.text().then(function (t) {
      const data = JSON.parse(t);
      if (!data || data.format !== 'sheep-counter-backup/1' || !data.state) throw new Error('bad');
      if (!confirm('恢复备份会替换这台设备上现在的所有项目和进度。继续吗？')) return;
      Object.keys(data.patterns || {}).forEach(function (id) { Store.putPattern(data.patterns[id]); });
      const jobs = Object.keys(data.images || {}).map(function (k) {
        return fetch(data.images[k]).then(function (r) { return r.blob(); }).then(function (b) { forgetImage(k); return Store.putImage(k, b); });
      });
      return Promise.all(jobs).then(function () {
        S.projects = data.state.projects || []; S.settings = data.state.settings || { sound: true }; S.seeded = true;
        Store.save(); toast('已恢复'); go('#/');
      });
    }).catch(function () { alert('这个文件不是小羊计数的备份。'); });
  }

  // ---------- project page ----------
  function renderProject(p) {
    if (ui.editing && ui.editing.id === p.id) return renderEdit(p);
    const pr = progressOf(p);
    const d = p.details || {};
    let h = '<div class="screen">';
    h += '<div class="top-row"><a class="round-btn" href="#/" aria-label="返回我的羊群">' + ICON_BACK + '</a><button class="pill-btn" id="edit">编辑</button></div>';
    h += '<div class="title-block" style="display:flex;flex-direction:column;gap:4px"><h1>' + esc(p.name) + '</h1>';
    h += '<div class="muted" style="font-size:13px;display:flex;align-items:center;gap:8px"><span class="tag">' + icon(p.craft, 15) + CRAFT[p.craft] + '</span>' + esc(p.source || '') + '</div></div>';
    h += '<div class="card progress-card"><div style="display:flex;flex-direction:column;gap:6px;flex-grow:1">';
    h += '<div class="muted" style="font-size:13px">已织 <b class="num" style="color:var(--ink);font-size:18px">' + pr.done + '</b> ' + (pr.total ? '/ ' + pr.total + ' ' + esc(pr.unit) + ' · ' + pr.pct + '%' : esc(pr.unit)) + '</div>';
    if (pr.total) h += '<div class="bar"><i style="width:' + pr.pct + '%"></i></div>';
    h += '</div>';
    h += '<a class="pill-btn dark" style="height:48px;display:flex;align-items:center;white-space:nowrap" href="#/p/' + p.id + '/count">' + (pr.done ? '继续计数' : '开始计数') + '</a></div>';
    h += '<button class="chart-box" id="chart" aria-label="打开图解，可缩放查看">';
    if (p.chart) h += '<div data-img="' + p.id + ':chart" style="position:absolute;inset:0"></div><span class="zoom-hint">' + ICON_ZOOM + '点开放大查看</span>';
    else h += '<span class="label">还没有图解图片 · 点“编辑”添加</span>';
    h += '</button>';
    h += '<div class="card details">';
    [['毛线', 'yarn'], ['颜色', 'colour'], [p.craft === 'crochet' ? '钩针' : '针', 'needle'], ['密度', 'gauge'], ['尺寸', 'size'], ['用量', 'amount']].forEach(function (f) {
      const v = d[f[1]];
      h += '<div class="drow"><span>' + f[0] + '</span><span' + (v ? '' : ' class="placeholder"') + '>' + (v ? esc(v) : '未填写') + '</span></div>';
    });
    h += '</div>';
    h += '<div class="card notes"><span class="muted" style="font-size:13px">笔记</span>' + (p.notes ? '<p>' + esc(p.notes) + '</p>' : '<p class="placeholder">还没有笔记</p>') + '</div>';
    h += '</div>';
    app.innerHTML = h;
    loadImages(app);
    document.getElementById('edit').onclick = function () { ui.editing = { id: p.id, cover: null, chart: null }; renderProject(p); };
    document.getElementById('chart').onclick = function () {
      if (p.chart) openViewer(p.id + ':chart');
      else { ui.editing = { id: p.id, cover: null, chart: null }; renderProject(p); }
    };
  }

  function renderEdit(p) {
    const d = p.details || {};
    const ed = ui.editing;
    function field(label, key, val) {
      return '<div class="field"><label for="f-' + key + '">' + label + '</label><input id="f-' + key + '" value="' + esc(val) + '" autocomplete="off"></div>';
    }
    let h = '<div class="screen">';
    h += '<div class="top-row"><button class="pill-btn" id="cancel">取消</button><button class="pill-btn dark" id="save">保存</button></div>';
    h += '<div class="card form">';
    h += field('名称', 'name', p.name);
    h += '<div class="field"><label>类型</label><div class="seg">';
    ['knit', 'crochet'].forEach(function (c) { h += '<button class="chip small' + (p.craft === c ? ' on' : '') + '" data-setcraft="' + c + '">' + icon(c, 16) + CRAFT[c] + '</button>'; });
    h += '</div></div>';
    h += '<div class="field"><label>状态</label><div class="seg">';
    STATUS.forEach(function (s) { h += '<button class="chip' + (p.status === s[0] ? ' on' : '') + '" data-setstatus="' + s[0] + '">' + s[1] + '</button>'; });
    h += '</div></div>';
    h += '<div class="field"><label>图片</label><div class="photo-row">';
    h += '<button class="photo-pick" id="pick-cover" ' + (!ed.cover && p.cover ? 'data-img="' + p.id + ':cover"' : '') + '>' + (ed.cover ? '<img alt="" src="' + ed.coverUrl + '">' : '添加成品图') + '</button>';
    h += '<button class="photo-pick" id="pick-chart" ' + (!ed.chart && p.chart ? 'data-img="' + p.id + ':chart"' : '') + '>' + (ed.chart ? '<img alt="" src="' + ed.chartUrl + '">' : '添加图解图片') + '</button>';
    h += '</div><div class="muted" style="font-size:12px">左：成品图（显示在项目卡片上） · 右：图解图片（可放大查看）</div></div>';
    if (!p.patternId) {
      h += '<div class="field"><label for="f-total">总' + esc(p.unit || '行') + '数（可不填）</label><input id="f-total" type="number" inputmode="numeric" min="1" value="' + esc(p.totalRows || '') + '"></div>';
      h += '<div class="field"><label>计数单位</label><div class="seg">';
      ['行', '圈'].forEach(function (u) { h += '<button class="chip small' + ((p.unit || '行') === u ? ' on' : '') + '" data-setunit="' + u + '">' + u + '</button>'; });
      h += '</div></div>';
    }
    h += field('毛线', 'yarn', d.yarn || '') + field('颜色', 'colour', d.colour || '') + field(p.craft === 'crochet' ? '钩针' : '针', 'needle', d.needle || '');
    h += field('密度', 'gauge', d.gauge || '') + field('尺寸', 'size', d.size || '') + field('用量', 'amount', d.amount || '');
    h += field('图解来源', 'source', p.source || '');
    h += '<div class="field"><label for="f-notes">笔记</label><textarea id="f-notes">' + esc(p.notes || '') + '</textarea></div>';
    h += '</div>';
    h += '<input type="file" accept="image/*" class="hidden-input" id="file-cover"><input type="file" accept="image/*" class="hidden-input" id="file-chart">';
    h += '<button class="danger" id="delete">删除这个项目</button>';
    h += '</div>';
    app.innerHTML = h;
    loadImages(app);

    function collect() {
      p.name = document.getElementById('f-name').value.trim() || p.name;
      ['yarn', 'colour', 'needle', 'gauge', 'size', 'amount'].forEach(function (k) { p.details[k] = document.getElementById('f-' + k).value.trim(); });
      p.source = document.getElementById('f-source').value.trim();
      p.notes = document.getElementById('f-notes').value;
      const ft = document.getElementById('f-total');
      if (ft) { const t = parseInt(ft.value, 10); p.totalRows = t > 0 ? t : 0; if (p.totalRows && p.row > p.totalRows) p.row = p.totalRows; }
    }
    app.querySelectorAll('[data-setcraft]').forEach(function (b) { b.onclick = function () { collect(); p.craft = b.dataset.setcraft; renderEdit(p); }; });
    app.querySelectorAll('[data-setunit]').forEach(function (b) { b.onclick = function () { collect(); p.unit = b.dataset.setunit; renderEdit(p); }; });
    app.querySelectorAll('[data-setstatus]').forEach(function (b) { b.onclick = function () { collect(); p.status = b.dataset.setstatus; renderEdit(p); }; });
    ['cover', 'chart'].forEach(function (kind) {
      const input = document.getElementById('file-' + kind);
      document.getElementById('pick-' + kind).onclick = function () { input.click(); };
      input.onchange = function () {
        const f = input.files[0]; if (!f) return;
        collect();
        shrinkImage(f, kind === 'cover' ? 700 : 2600).then(function (b) {
          ed[kind] = b; ed[kind + 'Url'] = URL.createObjectURL(b); renderEdit(p);
        });
      };
    });
    document.getElementById('cancel').onclick = function () {
      const saved = JSON.parse(localStorage.getItem('sheep-counter/v1'));
      const orig = saved && saved.projects.find(function (x) { return x.id === p.id; });
      if (orig) Object.assign(p, orig);
      ui.editing = null; renderProject(p);
    };
    document.getElementById('save').onclick = function () {
      collect();
      const jobs = [];
      ['cover', 'chart'].forEach(function (kind) {
        if (ed[kind]) { const key = p.id + ':' + kind; forgetImage(key); jobs.push(Store.putImage(key, ed[kind])); p[kind] = true; }
      });
      p.updatedAt = Date.now();
      Promise.all(jobs).catch(function () { alert('图片没能保存，请再试一次。'); }).then(function () {
        Store.save(); ui.editing = null; toast('已保存'); renderProject(p);
      });
    };
    document.getElementById('delete').onclick = function () {
      if (!confirm('确定删除「' + p.name + '」吗？进度和图片都会删除，不能恢复。')) return;
      S.projects = S.projects.filter(function (x) { return x.id !== p.id; });
      ['cover', 'chart'].forEach(function (k) { forgetImage(p.id + ':' + k); Store.deleteImage(p.id + ':' + k).catch(function () {}); });
      if (p.patternId && !S.projects.some(function (x) { return x.patternId === p.patternId; })) Store.deletePattern(p.patternId);
      Store.save(); ui.editing = null; go('#/');
    };
  }

  // ---------- self-made project ----------
  function renderNew() {
    const f = ui.newForm || (ui.newForm = { craft: 'knit', unit: '行' });
    function field(label, key, type) {
      return '<div class="field"><label for="n-' + key + '">' + label + '</label><input id="n-' + key + '"' + (type ? ' type="number" inputmode="numeric" min="1"' : '') + ' value="' + esc(f[key] || '') + '" autocomplete="off"></div>';
    }
    let h = '<div class="screen">';
    h += '<div class="top-row"><a class="pill-btn" href="#/" style="display:flex;align-items:center" id="n-cancel">取消</a><button class="pill-btn dark" id="n-create">创建</button></div>';
    h += '<div class="title-block"><h1>自己填写</h1><div class="muted" style="font-size:13px;margin-top:4px">只有名称必填，其它都可以以后再补</div></div>';
    h += '<div class="card form">';
    h += field('名称', 'name');
    h += '<div class="field"><label>类型</label><div class="seg">';
    ['knit', 'crochet'].forEach(function (c) { h += '<button class="chip small' + (f.craft === c ? ' on' : '') + '" data-ncraft="' + c + '">' + icon(c, 16) + CRAFT[c] + '</button>'; });
    h += '</div></div>';
    h += '<div class="field"><label>计数单位</label><div class="seg">';
    ['行', '圈'].forEach(function (u) { h += '<button class="chip small' + (f.unit === u ? ' on' : '') + '" data-nunit="' + u + '">' + u + '</button>'; });
    h += '</div></div>';
    h += field('总' + f.unit + '数（可不填，不填就一直往上数）', 'total', true);
    h += field('毛线', 'yarn') + field('颜色', 'colour') + field(f.craft === 'crochet' ? '钩针' : '针的尺寸', 'needle');
    h += field('密度', 'gauge') + field('尺寸', 'size') + field('用量', 'amount');
    h += '<div class="field"><label for="n-notes">笔记（会显示在计数页）</label><textarea id="n-notes">' + esc(f.notes || '') + '</textarea></div>';
    h += '</div></div>';
    app.innerHTML = h;
    function collect() {
      ['name', 'total', 'yarn', 'colour', 'needle', 'gauge', 'size', 'amount'].forEach(function (k) { f[k] = document.getElementById('n-' + k).value.trim(); });
      f.notes = document.getElementById('n-notes').value;
    }
    app.querySelectorAll('[data-ncraft]').forEach(function (b) { b.onclick = function () { collect(); f.craft = b.dataset.ncraft; renderNew(); }; });
    app.querySelectorAll('[data-nunit]').forEach(function (b) { b.onclick = function () { collect(); f.unit = b.dataset.nunit; renderNew(); }; });
    document.getElementById('n-cancel').onclick = function () { ui.newForm = null; };
    document.getElementById('n-create').onclick = function () {
      collect();
      if (!f.name) { toast('请先填写名称'); document.getElementById('n-name').focus(); return; }
      const t = parseInt(f.total, 10);
      const p = {
        id: uid(), name: f.name, craft: f.craft, status: 'planned', patternId: null,
        unit: f.unit, totalRows: t > 0 ? t : 0, row: 1, finished: false,
        details: { yarn: f.yarn || '', colour: f.colour || '', needle: f.needle || '', gauge: f.gauge || '', size: f.size || '', amount: f.amount || '' },
        source: '', notes: f.notes || '', cover: false, chart: false,
        createdAt: Date.now(), updatedAt: Date.now(), lastWorked: 0
      };
      S.projects.push(p); Store.save(); ui.newForm = null;
      ui.status = 'planned'; toast('已创建'); go('#/p/' + p.id);
    };
  }

  // ---------- counter ----------
  function sectionOf(pat, n) {
    const s = (pat.sections || []).find(function (x) { return n >= x.from && n <= x.to; });
    return s ? s.name : '';
  }
  function renderCounter(p) {
    const pat = patternFor(p);
    if (!pat) { app.innerHTML = '<div class="screen"><p>找不到这个项目的行计划。</p><a href="#/">返回</a></div>'; return; }
    const open = !pat.rows;                     // self-made with no total: count freely
    const total = open ? Infinity : pat.rows.length;
    const unit = pat.unit || '行';
    const n = Math.min(Math.max(1, p.row || 1), total);
    const r = open ? { text: '', before: 0, after: 0 } : pat.rows[n - 1];
    const shaping = r.after !== r.before;
    const pct = open ? 0 : (p.finished ? 100 : Math.round((n - 1) / total * 100));
    let next = '后面没有加减针了';
    if (pat.simple) next = open ? '' : '还剩 ' + (total - n + 1) + ' ' + unit;
    else for (let i = n; i < total; i++) {
      const x = pat.rows[i];
      if (x.after !== x.before) {
        next = '下一次' + (x.tag || (x.after > x.before ? '加针' : '减针')) + '：第 ' + (i + 1) + ' ' + unit + (x.side ? ' · ' + esc(x.side) : '') + '（还有 ' + (i + 1 - n) + ' ' + unit + '）';
        break;
      }
    }
    const fleece = shaping && !p.finished ? '#F8E6E3' : '#FFFDF6';
    const big = ART_BIG.split('{{fleece}}').join(fleece).split('{{row}}').join(p.finished ? '✓' : String(n));
    const sub = [CRAFT[p.craft], (p.details && p.details.needle) || '', sectionOf(pat, n)].filter(Boolean).join(' · ');

    let h = '<div class="screen wide">';
    h += '<div class="counter-head"><a class="round-btn" href="#/p/' + p.id + '" aria-label="返回项目页">' + ICON_BACK + '</a>';
    h += '<div class="t"><h1>' + esc(p.name) + '</h1><div class="muted" style="font-size:13px">' + esc(sub) + '</div></div>';
    h += '<button class="round-btn" id="menu" aria-label="更多">' + ICON_MORE + '</button></div>';
    h += '<div class="counter-body"><div class="left">';
    h += '<div class="row-line"><span class="muted" style="font-size:15px">第</span><b>' + n + '</b><span class="muted" style="font-size:15px">' + unit + (open ? '' : ' / 共 ' + total + ' ' + unit) + '</span></div>';
    h += '<button class="sheep-btn" id="tap" aria-label="完成一' + unit + '"><svg viewBox="0 0 320 250" aria-hidden="true">' + big + '</svg></button>';
    h += '<div class="hint">' + (p.finished ? '全部完成啦' : '轻点小羊，完成一' + unit) + '</div></div><div class="right">';
    if (p.finished) {
      h += '<div class="card done-card"><div style="font-size:20px;font-weight:600">全部 ' + total + ' ' + unit + '完成！</div>';
      if (pat.finish) h += '<div class="muted">收针：' + esc(pat.finish) + '</div>';
      if (p.status !== 'done') h += '<button class="pill-btn dark" id="mark-done" style="align-self:center">标记为已完成</button>';
      h += '</div>';
    } else if (pat.simple) {
      h += '<div class="card instr"><span class="muted" style="font-size:13px">笔记</span><div class="text" style="font-size:16px;font-weight:400;white-space:pre-wrap">' + (p.notes ? esc(p.notes) : '<span class="placeholder">在项目页点“编辑”可以写笔记，会显示在这里</span>') + '</div></div>';
      if (next) h += '<div class="next-line">' + next + '</div>';
    } else {
      h += '<div class="card instr"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span class="muted" style="font-size:13px">本' + unit + '</span>';
      if (shaping) h += '<span class="shape-pill">' + esc((r.tag || (r.after > r.before ? '加针' : '减针')) + unit + (r.side ? ' · ' + r.side : '')) + '</span>';
      h += '</div><div class="text">' + esc(r.text) + '</div>';
      h += '<div class="muted" style="font-size:13px">针数 <b class="num" style="color:var(--ink)">' + (shaping ? r.before + ' → ' + r.after : r.before) + '</b></div></div>';
      if (n === 1 && pat.start) h += '<div class="next-line muted">起针：' + esc(pat.start) + '</div>';
      h += '<div class="next-line">' + next + '</div>';
    }
    h += '</div></div>';
    h += '<div class="counter-foot"><button class="pill-btn outline" id="undo">撤销</button>';
    if (open) h += '<div style="flex-grow:1"></div><span class="muted" style="font-size:14px">已织 <b class="num" style="color:var(--ink)">' + (n - 1) + '</b> ' + unit + '</span>';
    else h += '<div class="track"><div class="bg"></div><div class="fill" style="width:' + pct + '%"></div><svg viewBox="0 0 40 30" style="left:calc((100% - 40px) * ' + (pct / 100) + ')" aria-hidden="true">' + ART_MINI + '</svg></div>';
    if (!open) h += '<span class="pct">' + pct + '%</span>';
    h += '</div>';
    h += '</div>';
    app.innerHTML = h;

    document.getElementById('tap').onclick = function () {
      if (p.finished) return;
      if (n < total) {
        p.row = n + 1;
        const nr = open ? null : pat.rows[n];
        if (nr && nr.after !== nr.before) chime();
      } else { p.finished = true; chime(); }
      p.lastWorked = p.updatedAt = Date.now();
      if (p.status === 'planned') p.status = 'active';
      Store.save(); renderCounter(p);
    };
    document.getElementById('undo').onclick = function () {
      if (p.finished) p.finished = false;
      else if (n > 1) p.row = n - 1;
      else return;
      p.updatedAt = Date.now(); Store.save(); renderCounter(p);
    };
    const md = document.getElementById('mark-done');
    if (md) md.onclick = function () { p.status = 'done'; p.updatedAt = Date.now(); Store.save(); toast('已放进「已完成」'); renderCounter(p); };
    document.getElementById('menu').onclick = function () { openCounterMenu(p, open ? 99999 : total, unit, !pat.simple); };
  }

  function closeSheet() { sheetRoot.innerHTML = ''; }
  function openCounterMenu(p, total, unit, hasPlan) {
    let h = '<div class="backdrop" id="bd"><div class="sheet" role="dialog" aria-label="更多"><div class="grab"></div>';
    if (hasPlan) h += '<button class="item" id="m-plan"><span>查看全部行计划</span><span class="muted">›</span></button>';
    h += '<div class="jump"><input id="m-row" type="number" inputmode="numeric" min="1" max="' + total + '" placeholder="跳到第几' + unit + (total < 99999 ? '（1–' + total + '）' : '') + '"><button class="pill-btn dark" id="m-go">跳转</button></div>';
    h += '<button class="item" id="m-sound"><span>加减针提示音</span><span class="muted">' + (S.settings.sound ? '开' : '关') + '</span></button>';
    h += '<button class="item" id="m-reset"><span>从头开始</span><span class="muted">›</span></button>';
    h += '</div></div>';
    sheetRoot.innerHTML = h;
    document.getElementById('bd').onclick = function (e) { if (e.target.id === 'bd') closeSheet(); };
    if (hasPlan) document.getElementById('m-plan').onclick = function () { go('#/p/' + p.id + '/plan'); };
    document.getElementById('m-go').onclick = function () {
      const v = parseInt(document.getElementById('m-row').value, 10);
      if (!(v >= 1 && v <= total)) { toast(total < 99999 ? '请输入 1–' + total : '请输入正整数'); return; }
      p.row = v; p.finished = false; p.updatedAt = Date.now(); Store.save(); closeSheet(); renderCounter(p);
    };
    document.getElementById('m-sound').onclick = function () { S.settings.sound = !S.settings.sound; Store.save(); if (S.settings.sound) chime(); openCounterMenu(p, total, unit, hasPlan); };
    document.getElementById('m-reset').onclick = function () {
      if (!confirm('从第 1 ' + unit + '重新开始吗？')) return;
      p.row = 1; p.finished = false; p.updatedAt = Date.now(); Store.save(); closeSheet(); renderCounter(p);
    };
  }

  // ---------- row plan ----------
  function renderPlan(p) {
    const pat = Store.getPattern(p.patternId);
    if (!pat) return go('#/p/' + p.id);
    const unit = pat.unit || '行';
    const cur = p.finished ? -1 : (p.row || 1);
    let h = '<div class="screen">';
    h += '<div class="counter-head"><a class="round-btn" href="#/p/' + p.id + '/count" aria-label="返回计数">' + ICON_BACK + '</a><div class="t"><h1>行计划</h1><div class="muted" style="font-size:13px">点任意一' + unit + '可以跳过去 · 粉色是加减针' + unit + '</div></div></div>';
    h += '<div class="card plan-list" style="padding:6px">';
    let sec = null;
    pat.rows.forEach(function (r, i) {
      const n = i + 1;
      const s = sectionOf(pat, n);
      if (s && s !== sec) { sec = s; h += '<div class="plan-sec">' + esc(s) + '</div>'; }
      const shaping = r.after !== r.before;
      h += '<button class="plan-row' + (shaping ? ' shape' : '') + (n === cur ? ' cur' : '') + '" data-row="' + n + '" id="r' + n + '"><span class="n">' + n + '</span><span>' + esc(r.text) + '</span><span class="s">' + (shaping ? r.before + '→' + r.after : r.after) + '针</span></button>';
    });
    h += '</div></div>';
    app.innerHTML = h;
    const el = document.getElementById('r' + cur);
    if (el) el.scrollIntoView({ block: 'center' });
    app.querySelectorAll('[data-row]').forEach(function (b) {
      b.onclick = function () {
        const n = parseInt(b.dataset.row, 10);
        if (!confirm('跳到第 ' + n + ' ' + unit + '吗？')) return;
        p.row = n; p.finished = false; p.updatedAt = Date.now(); Store.save(); go('#/p/' + p.id + '/count');
      };
    });
  }

  // ---------- zoomable picture viewer ----------
  function openViewer(key) {
    Store.getImage(key).then(function (blob) {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const v = document.createElement('div');
      v.className = 'viewer';
      v.innerHTML = '<img alt="图解" src="' + url + '"><button class="round-btn close" aria-label="关闭">✕</button><div class="vhint">双指缩放 · 拖动查看 · 双击放大</div>';
      document.body.appendChild(v);
      const img = v.querySelector('img');
      let s = 1, x = 0, y = 0, minS = 1;
      const pts = new Map();
      let start = null, lastTap = 0;
      function apply() { img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')'; }
      function clamp() {
        const W = v.clientWidth, H = v.clientHeight, w = img.naturalWidth * s, h = img.naturalHeight * s;
        x = w <= W ? (W - w) / 2 : Math.min(0, Math.max(W - w, x));
        y = h <= H ? (H - h) / 2 : Math.min(0, Math.max(H - h, y));
      }
      function fit() { minS = Math.min(v.clientWidth / img.naturalWidth, v.clientHeight / img.naturalHeight); s = minS; clamp(); apply(); }
      function zoomAt(ns, cx, cy) { ns = Math.max(minS, Math.min(minS * 8, ns)); x = cx - (cx - x) * ns / s; y = cy - (cy - y) * ns / s; s = ns; clamp(); apply(); }
      if (img.complete) fit(); else img.onload = fit;
      v.addEventListener('pointerdown', function (e) {
        if (e.target.closest('.close')) return;
        v.setPointerCapture(e.pointerId);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const now = Date.now();
        if (pts.size === 1 && now - lastTap < 300) zoomAt(s > minS * 1.5 ? minS : minS * 3, e.clientX, e.clientY);
        lastTap = now;
        start = null;
      });
      v.addEventListener('pointermove', function (e) {
        if (!pts.has(e.pointerId)) return;
        const prev = pts.get(e.pointerId);
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pts.size === 1) { x += e.clientX - prev.x; y += e.clientY - prev.y; clamp(); apply(); }
        else if (pts.size === 2) {
          const a = Array.from(pts.values());
          const dist = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
          const cx = (a[0].x + a[1].x) / 2, cy = (a[0].y + a[1].y) / 2;
          if (start) { x += cx - start.cx; y += cy - start.cy; zoomAt(s * dist / start.dist, cx, cy); }
          start = { dist: dist, cx: cx, cy: cy };
        }
      });
      function up(e) { pts.delete(e.pointerId); start = null; }
      v.addEventListener('pointerup', up); v.addEventListener('pointercancel', up);
      v.addEventListener('wheel', function (e) { e.preventDefault(); zoomAt(s * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); }, { passive: false });
      v.querySelector('.close').onclick = function () { v.remove(); URL.revokeObjectURL(url); };
    });
  }

  // ---------- first run ----------
  function start() {
    if (S.seeded || S.projects.length) return render();
    fetch('patterns/sophie-scarf.json').then(function (r) { return r.json(); }).then(function (pat) {
      createProject(pat, 'active');
      S.seeded = true; Store.save(); render();
    }).catch(function () { S.seeded = true; Store.save(); render(); });
  }
  start();
})();
