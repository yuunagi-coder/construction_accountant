'use strict';
/* 建設業経理士1級 一問一答アプリ
 * 問題データ: data/manifest.json に列挙した JSON ファイル（README 参照）
 * 記録: localStorage（端末内のみ）
 */
const SESSION_SIZE = 10;
const STORE_KEY = 'ca1.v1';
const SUBJECTS = ['財務諸表', '財務分析', '原価計算'];

let ALL = [];          // 全問題
let TERMS = [];        // 用語（data/terms.json）
let state = null;      // 出題中の状態
let prefs = { subject: 'all', topic: 'all', mode: 'auto' };

const $app = document.getElementById('app');
const h = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 記録 ---------- */
function load() {
  try { return Object.assign({ q: {}, sessions: [], prefs: null }, JSON.parse(localStorage.getItem(STORE_KEY) || '{}')); }
  catch (e) { return { q: {}, sessions: [], prefs: null }; }
}
function save(db) { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
let DB = load();
if (DB.prefs) prefs = Object.assign(prefs, DB.prefs);

function record(id, ok) {
  const r = DB.q[id] || { n: 0, c: 0, streak: 0 };
  r.n++; if (ok) { r.c++; r.streak = (r.streak || 0) + 1; } else r.streak = 0;
  r.last = Date.now(); r.lastOk = ok;
  DB.q[id] = r; save(DB);
}

/* ---------- 読み込み ---------- */
async function init() {
  try {
    const man = await fetch('data/manifest.json', { cache: 'no-cache' }).then((r) => r.json());
    const files = await Promise.all(man.files.map((f) => fetch('data/' + f, { cache: 'no-cache' }).then((r) => r.json())));
    const seen = new Set();
    files.forEach((file) => (file.questions || []).forEach((q) => {
      q.subject = q.subject || file.subject;
      if (seen.has(q.id)) console.warn('ID重複:', q.id);
      seen.add(q.id);
      ALL.push(q);
    }));
    if (man.terms) {
      const t = await fetch('data/' + man.terms, { cache: 'no-cache' }).then((r) => r.json());
      TERMS = t.terms || [];
    }
  } catch (e) {
    $app.innerHTML = `<div class="card">問題データを読み込めませんでした。<br><span class="small">${h(e.message)}</span></div>`;
    return;
  }
  showHome();
}

/* ---------- 出題選択 ---------- */
function pool() {
  return ALL.filter((q) => (prefs.subject === 'all' || q.subject === prefs.subject) &&
    (prefs.topic === 'all' || q.topic === prefs.topic));
}
function weight(q) {
  const r = DB.q[q.id];
  if (!r) return 4;                                   // 未出題
  const miss = 1 - r.c / r.n;
  let w = 0.5 + 4 * miss + (r.lastOk ? 0 : 3);         // 前回不正解は強く優先
  if (r.streak >= 3) w *= 0.3;                         // 3連続正解は出にくく
  const days = (Date.now() - (r.last || 0)) / 864e5;
  w *= Math.min(2, 0.6 + days / 3);                    // しばらく見ていない問題を少し優先
  return w;
}
function pick(list, n) {
  if (prefs.mode === 'random') return shuffle(list.slice()).slice(0, n);
  const items = list.map((q) => ({ q, w: weight(q) }));
  const out = [];
  while (out.length < n && items.length) {
    const total = items.reduce((s, x) => s + x.w, 0);
    let r = Math.random() * total, i = 0;
    for (; i < items.length - 1; i++) { r -= items[i].w; if (r <= 0) break; }
    out.push(items.splice(i, 1)[0].q);
  }
  return out;
}
/* ---------- 用語4択 ---------- */
function termPool() { return TERMS.filter((t) => prefs.subject === 'all' || t.subject === prefs.subject); }
function termCandidates() {
  let list = termPool();
  if (prefs.mode === 'wrong') list = list.filter((t) => DB.q[t.id] && !DB.q[t.id].lastOk);
  if (prefs.mode === 'new') list = list.filter((t) => !DB.q[t.id]);
  return list;
}
// 正解の用語と、同じグループ（足りなければ同じ科目）の紛らわしい用語3つで4択を作る
function makeTermQ(t) {
  const same = shuffle(TERMS.filter((x) => x.id !== t.id && x.group === t.group));
  const subj = shuffle(TERMS.filter((x) => x.id !== t.id && x.group !== t.group && x.subject === t.subject));
  const others = same.concat(subj).slice(0, 3);
  const opts = shuffle([t].concat(others));
  return { id: t.id, subject: t.subject, topic: t.group, type: 'term', term: t.term,
    q: `「${t.term}」の説明として正しいものはどれか。`,
    choices: opts.map((o) => ({ text: o.def, term: o.term })), answer: opts.indexOf(t) };
}
function startTerms() {
  const c = termCandidates();
  startSession(pick(c, SESSION_SIZE).map(makeTermQ), 'term');
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function candidates() {
  let list = pool();
  if (prefs.mode === 'wrong') list = list.filter((q) => DB.q[q.id] && !DB.q[q.id].lastOk);
  if (prefs.mode === 'new') list = list.filter((q) => !DB.q[q.id]);
  return list;
}

/* ---------- ホーム ---------- */
function topicsOf(subject) {
  const t = [];
  ALL.forEach((q) => { if ((subject === 'all' || q.subject === subject) && !t.includes(q.topic)) t.push(q.topic); });
  return t;
}
function accuracy(qs) {
  let n = 0, c = 0, done = 0;
  qs.forEach((q) => { const r = DB.q[q.id]; if (r) { n += r.n; c += r.c; done++; } });
  return { n, c, done, total: qs.length, pct: n ? Math.round((c / n) * 100) : null };
}
function todayCount() {
  const d = new Date().toDateString();
  return DB.sessions.filter((s) => new Date(s.at).toDateString() === d).reduce((a, s) => a + s.total, 0);
}
function showHome() {
  state = null;
  const resume = savedSession();
  window.scrollTo(0, 0);
  DB.prefs = prefs; save(DB);
  const topics = topicsOf(prefs.subject);
  if (prefs.topic !== 'all' && !topics.includes(prefs.topic)) prefs.topic = 'all';
  const cands = candidates();
  const wrongCnt = pool().filter((q) => DB.q[q.id] && !DB.q[q.id].lastOk).length;
  const subjChip = (v, label) => `<button class="chip ${prefs.subject === v ? 'on' : ''}" data-subj="${h(v)}">${h(label)}</button>`;
  const modeChip = (v, label) => `<button class="chip ${prefs.mode === v ? 'on' : ''}" data-mode="${v}">${label}</button>`;
  $app.innerHTML = `
    ${resume ? `<div class="card"><h2>中断した出題があります（${resume.i + 1}/${resume.qs.length}問目）</h2><button class="btn" id="resume">続きから再開</button><button class="btn sub" id="discard">破棄する</button></div>` : ''}
    <div class="card">
      <h2>科目</h2>
      <div class="chips">${subjChip('all', 'すべて')}${SUBJECTS.map((s) => subjChip(s, s)).join('')}</div>
      <h2 style="margin-top:12px">論点</h2>
      <select id="topic"><option value="all">すべての論点</option>${topics.map((t) => `<option ${prefs.topic === t ? 'selected' : ''}>${h(t)}</option>`).join('')}</select>
      <h2 style="margin-top:12px">出題方法</h2>
      <div class="chips">${modeChip('auto', '苦手優先')}${modeChip('random', 'ランダム')}${modeChip('wrong', `前回×のみ (${wrongCnt})`)}${modeChip('new', '未出題のみ')}</div>
      <button class="btn" id="start" ${cands.length ? '' : 'disabled'}>${cands.length ? `${Math.min(SESSION_SIZE, cands.length)}問スタート` : '該当する問題がありません'}</button>
      <p class="small" style="text-align:center;margin:6px 0 0">対象 ${cands.length}問 ／ 今日解いた数 ${todayCount()}問</p>
    </div>
    <div class="card"><h2>用語の意味（4択）</h2>
      <p class="small" style="margin:0">用語を見て、正しい説明を4つから選びます。科目・出題方法は上の設定を使います。</p>
      <button class="btn" id="startterm" ${termCandidates().length ? '' : 'disabled'}>${termCandidates().length ? `用語4択 ${Math.min(SESSION_SIZE, termCandidates().length)}問スタート` : '該当する用語がありません'}</button>
      <p class="small" style="text-align:center;margin:6px 0 0">対象 ${termCandidates().length}語 ／ 正答率 ${accuracy(termPool()).pct == null ? '—' : accuracy(termPool()).pct + '%'}</p>
    </div>
    <div class="card"><h2>科目別の正答率</h2>${SUBJECTS.map((s) => statRow(s, accuracy(ALL.filter((q) => q.subject === s)))).join('')}</div>`;
  $app.querySelectorAll('[data-subj]').forEach((b) => b.onclick = () => { prefs.subject = b.dataset.subj; prefs.topic = 'all'; showHome(); });
  $app.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => { prefs.mode = b.dataset.mode; showHome(); });
  document.getElementById('topic').onchange = (e) => { prefs.topic = e.target.value; showHome(); };
  document.getElementById('start').onclick = () => startSession(pick(cands, SESSION_SIZE));
  document.getElementById('startterm').onclick = startTerms;
  if (resume) {
    document.getElementById('resume').onclick = () => { state = resume; renderQ(); };
    document.getElementById('discard').onclick = () => { localStorage.removeItem(SESSION_KEY); showHome(); };
  }
}
function statRow(name, a, extra = '') {
  const pct = a.pct;
  const color = pct == null ? 'var(--line)' : pct >= 80 ? 'var(--ok)' : pct >= 60 ? 'var(--warn)' : 'var(--ng)';
  return `<div class="stat-row"><div class="name">${h(name)}<div class="small">${a.done}/${a.total}問 学習済${extra}</div></div>
    <div class="bar"><div style="width:${pct || 0}%;background:${color}"></div></div>
    <div class="pct">${pct == null ? '—' : pct + '%'}</div></div>`;
}

/* ---------- 出題 ---------- */
function startSession(qs, kind = 'quiz') {
  state = { qs, i: 0, results: [], answered: false, kind };
  saveSession();
  renderQ();
}
// iPhoneでアプリを切り替えるとページが再読み込みされることがあるので、出題中の状態を保存しておく
const SESSION_KEY = 'ca1.session';
const DRAFT_KEY = 'ca1.drafts';
function saveSession() {
  if (!state) { localStorage.removeItem(SESSION_KEY); return; }
  localStorage.setItem(SESSION_KEY, JSON.stringify({ items: state.qs.map((q) => (q.type === 'term' ? q : q.id)), i: state.i,
    oks: state.results.map((r) => r.ok), kind: state.kind || 'quiz' }));
}
function savedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!s) return null;
    if (!s.items) return null;
    const byId = Object.fromEntries(ALL.map((q) => [q.id, q]));
    const qs = s.items.map((x) => (typeof x === 'string' ? byId[x] : x)).filter(Boolean);
    if (qs.length !== s.items.length || s.i >= qs.length) return null;
    return { qs, i: s.i, kind: s.kind, results: s.oks.slice(0, s.i).map((ok, k) => ({ q: qs[k], ok })), answered: false };
  } catch (e) { return null; }
}
function drafts() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); } catch (e) { return {}; } }
function getDraft(id) { return drafts()[id] || ''; }
function setDraft(id, text) { const d = drafts(); if (text) d[id] = text; else delete d[id]; localStorage.setItem(DRAFT_KEY, JSON.stringify(d)); }
function renderQ() {
  window.scrollTo(0, 0);
  const q = state.qs[state.i];
  state.answered = false;
  const n = state.qs.length;
  let body = '';
  if (q.type === 'tf') body = `<div class="tf"><button data-tf="1">○</button><button data-tf="0">×</button></div>`;
  else if (q.type === 'term') body = q.choices.map((c, i) => `<button class="choice" data-tc="${i}">${'アイウエ'[i]}　${h(c.text)}<div class="termnote" hidden></div></button>`).join('');
  else if (q.type === 'choice') body = q.choices.map((c, i) => `<button class="choice" data-ch="${i}">${'アイウエオカキク'[i]}　${h(c)}</button>`).join('');
  else if (q.type === 'number') body = keypadHTML(q);
  else if (q.type === 'essay') body = `
    <textarea id="mine" class="mine" rows="8" placeholder="ここに自分の解答を書く（下書きは自動保存）">${h(getDraft(q.id))}</textarea>
    <div class="small" id="count" style="text-align:right"></div>
    <button class="copybtn" id="copyprompt">📋 AI添削用にコピー</button>
    <button class="btn sub" id="reveal">模範解答を見る</button>`;
  else if (q.type === 'recall') body = `<button class="btn sub" id="reveal">答えを見る</button>`;
  $app.innerHTML = `
    <div class="meta"><span>${h(q.subject)} ／ ${h(q.topic)}</span><span>${state.i + 1} / ${n}</span></div>
    <div class="progress"><div style="width:${(state.i / n) * 100}%"></div></div>
    <div class="card"><div class="qtext">${h(q.q)}</div>${body}<div id="fb"></div></div>`;
  if (q.type === 'tf') $app.querySelectorAll('[data-tf]').forEach((b) => b.onclick = () => judge(q, (b.dataset.tf === '1') === q.answer, b.dataset.tf === '1' ? '○' : '×'));
  if (q.type === 'term') $app.querySelectorAll('[data-tc]').forEach((b) => b.onclick = () => {
    if (state.answered) return;
    const i = +b.dataset.tc;
    $app.querySelectorAll('[data-tc]').forEach((x) => {
      const k = +x.dataset.tc, c = q.choices[k], note = x.querySelector('.termnote');
      note.hidden = false;
      note.innerHTML = k === q.answer ? `✓ 正解：「${h(c.term)}」の説明` : `→ これは「<b>${h(c.term)}</b>」の説明`;
      if (k === q.answer) x.classList.add('correct');
    });
    if (i !== q.answer) b.classList.add('wrong');
    judge(q, i === q.answer);
  });
  if (q.type === 'choice') $app.querySelectorAll('[data-ch]').forEach((b) => b.onclick = () => {
    if (state.answered) return;
    const i = +b.dataset.ch;
    $app.querySelectorAll('[data-ch]').forEach((x) => { if (+x.dataset.ch === q.answer) x.classList.add('correct'); });
    if (i !== q.answer) b.classList.add('wrong');
    judge(q, i === q.answer);
  });
  if (q.type === 'number') bindKeypad(q);
  if (q.type === 'recall' || q.type === 'essay') document.getElementById('reveal').onclick = (e) => { e.target.remove(); selfGrade(q); };
  if (q.type === 'essay') bindEssay(q);
}
function answerText(q) {
  if (q.type === 'tf') return q.answer ? '○' : '×';
  if (q.type === 'choice') return 'アイウエオカキク'[q.answer] + '　' + q.choices[q.answer];
  if (q.type === 'number') return fmt(q.answer) + (q.unit || '');
  return q.answer;
}
function judge(q, ok, yours) {
  if (state.answered) return;
  state.answered = true;
  record(q.id, ok);
  state.results.push({ q, ok });
  const showAns = q.type !== 'choice' && q.type !== 'term';
  document.getElementById('fb').innerHTML = `
    <div class="feedback ${ok ? 'ok' : 'ng'}">
      <div class="mark">${ok ? '○ 正解' : '× 不正解'}</div>
      ${showAns ? `<div>正解：<b>${h(answerText(q))}</b>${yours != null && !ok ? `<span class="small">（あなた：${h(yours)}）</span>` : ''}</div>` : ''}
      ${q.exp ? `<div class="exp">${h(q.exp)}</div>` : ''}
    </div>
    <button class="btn" id="next">${state.i + 1 < state.qs.length ? '次へ' : '結果を見る'}</button>`;
  $app.querySelectorAll('.tf button').forEach((b) => b.disabled = true);
  $app.querySelectorAll('.keypad, .hint').forEach((el) => el.remove());   // 計算問題は解答後にキーパッドを畳む
  const nx = document.getElementById('next');
  nx.onclick = next;
  nx.scrollIntoView({ behavior: 'smooth', block: 'end' });
}
function bindEssay(q) {
  const ta = document.getElementById('mine'), cnt = document.getElementById('count');
  const upd = () => { cnt.textContent = ta.value.replace(/\s/g, '').length + '字'; };
  ta.oninput = () => { setDraft(q.id, ta.value); upd(); };
  upd();
  document.getElementById('copyprompt').onclick = () => {
    if (!ta.value.trim()) { toast('先に自分の解答を入力してください'); ta.focus(); return; }
    copy(reviewPrompt(q, ta.value.trim()));
  };
}
function reviewPrompt(q, mine) {
  return `あなたは建設業経理士検定試験1級「${q.subject}」の採点者です。次の記述問題に対する私の解答を添削してください。

【論点】${q.topic}
【問題】
${q.q}

【模範解答】
${q.answer}
${q.exp ? `\n【採点のポイント】\n${q.exp}\n` : ''}
【私の解答】（${mine.replace(/\s/g, '').length}字）
${mine}

以下の形式で答えてください。
1. 点数（10点満点）と一言評価
2. 押さえられているキーワード／抜けているキーワード
3. 誤り・不正確な表現・論理の飛躍の指摘
4. 私の解答をベースにした改善例（本試験の解答欄に書ける分量で）`;
}
function selfGrade(q) {
  const isEssay = q.type === 'essay';
  document.getElementById('fb').innerHTML = `
    <div class="model">${h(q.answer)}</div>
    ${q.exp ? `<div class="exp">${h(q.exp)}</div>` : ''}
    <p class="small" style="margin:10px 0 0">${isEssay ? '要点（キーワード）を押さえて書けましたか？' : '答えられましたか？'}</p>
    <div class="row"><button class="btn ok" data-sg="1">○ できた</button><button class="btn ng" data-sg="0">× できなかった</button></div>`;
  $app.querySelectorAll('[data-sg]').forEach((b) => b.onclick = () => {
    const ok = b.dataset.sg === '1';
    record(q.id, ok); state.results.push({ q, ok });
    if (isEssay) setDraft(q.id, '');
    next();
  });
}
function next() {
  state.i++;
  saveSession();
  if (state.i < state.qs.length) renderQ(); else showResult();
}

/* ---------- 計算キーパッド ---------- */
function keypadHTML(q) {
  const k = (label, cls = '', val = label) => `<button class="${cls}" data-k="${h(val)}">${h(label)}</button>`;
  return `
    <div class="display"><div class="expr" id="expr">&nbsp;</div><div class="val" id="val">数字・式を入力（式はその場で計算されます）</div></div>
    <div class="keypad">
      ${k('C', 'op')}${k('(', 'op')}${k(')', 'op')}${k('⌫', 'op', 'BS')}
      ${k('7')}${k('8')}${k('9')}${k('÷', 'op', '/')}
      ${k('4')}${k('5')}${k('6')}${k('×', 'op', '*')}
      ${k('1')}${k('2')}${k('3')}${k('−', 'op', '-')}
      ${k('0')}${k('00')}${k('.')}${k('+', 'op')}
      ${k('000')}${k('%', 'op', '%')}<button class="go" data-k="GO" style="grid-column: span 2">解答する</button>
    </div>
    <div class="hint">単位：${h(q.unit || 'なし')}${q.decimals != null ? `／小数第${q.decimals}位まで（それ未満は四捨五入して判定）` : ''}　「%」は ÷100 として計算</div>`;
}
function bindKeypad(q) {
  let expr = '';
  const $e = document.getElementById('expr'), $v = document.getElementById('val');
  const show = () => {
    $e.textContent = expr ? pretty(expr) : ' ';
    const v = evaluate(expr);
    $v.textContent = expr === '' ? '数字・式を入力（式はその場で計算されます）' : v == null ? '…' : '= ' + fmt(v) + (q.unit ? ' ' + q.unit : '');
  };
  $app.querySelectorAll('[data-k]').forEach((b) => b.onclick = () => {
    if (state.answered) return;
    const k = b.dataset.k;
    if (k === 'C') expr = '';
    else if (k === 'BS') expr = expr.slice(0, -1);
    else if (k === 'GO') {
      const v = evaluate(expr);
      if (v == null) { toast('数値を入力してください'); return; }
      const d = q.decimals != null ? q.decimals : 0;
      const ok = Math.abs(round(v, d) - q.answer) <= (q.tol || 0) + 1e-9;
      judge(q, ok, fmt(round(v, d)) + (q.unit || ''));
      return;
    } else expr += k;
    show();
  });
}
function pretty(s) {
  return s.replace(/\d+(\.\d*)?/g, (m) => { const [a, b] = m.split('.'); return Number(a).toLocaleString('ja-JP') + (b != null ? '.' + b : ''); })
    .replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
}
function round(v, d) { const p = Math.pow(10, d); return Math.round((v + Math.sign(v) * 1e-9) * p) / p; }
function fmt(v) { return Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 6 }); }
// 安全な式評価（+ − × ÷ 括弧 %）
function evaluate(s) {
  if (!s) return null;
  let i = 0;
  const peek = () => s[i];
  function num() {
    let st = i; while (i < s.length && /[\d.]/.test(s[i])) i++;
    if (st === i) throw 0;
    let v = parseFloat(s.slice(st, i)); if (isNaN(v)) throw 0;
    while (peek() === '%') { i++; v /= 100; }
    return v;
  }
  function factor() {
    if (peek() === '-') { i++; return -factor(); }
    if (peek() === '+') { i++; return factor(); }
    if (peek() === '(') { i++; const v = expr(); if (peek() === ')') i++; let r = v; while (peek() === '%') { i++; r /= 100; } return r; }
    return num();
  }
  function term() { let v = factor(); while (peek() === '*' || peek() === '/') { const op = s[i++]; const r = factor(); v = op === '*' ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = term(); v = op === '+' ? v + r : v - r; } return v; }
  try { const v = expr(); if (i !== s.length || !isFinite(v)) return null; return v; } catch (e) { return null; }
}

/* ---------- 結果 ---------- */
function showResult() {
  window.scrollTo(0, 0);
  const rs = state.results, c = rs.filter((r) => r.ok).length;
  const kind = state.kind || 'quiz';
  DB.sessions.push({ at: Date.now(), subject: prefs.subject, total: rs.length, correct: c, kind });
  if (DB.sessions.length > 500) DB.sessions = DB.sessions.slice(-500);
  save(DB);
  const wrong = rs.filter((r) => !r.ok);
  state = null; saveSession();
  $app.innerHTML = `
    <div class="card"><div class="big">${c} / ${rs.length}</div><p class="small" style="text-align:center;margin:0">正答率 ${Math.round((c / rs.length) * 100)}%</p></div>
    <div class="card"><h2>今回の問題</h2>${rs.map((r) => `<div class="res-item"><span class="m ${r.ok ? 'ok' : 'ng'}">${r.ok ? '○' : '×'}</span><span><span class="small">${h(r.q.subject)}／${h(r.q.topic)}</span><br>${h(r.q.q.length > 60 ? r.q.q.slice(0, 60) + '…' : r.q.q)}</span></div>`).join('')}
      ${wrong.length ? `<button class="copybtn" id="copywrong">📋 間違えた問題をコピー（問題追加の依頼用）</button>` : ''}
    </div>
    ${wrong.length ? `<button class="btn" id="retry">間違えた${wrong.length}問をもう一度</button>` : ''}
    <button class="btn sub" id="again">続けて次の10問</button>
    <button class="btn sub" id="home">ホームへ</button>`;
  if (wrong.length) {
    document.getElementById('retry').onclick = () => startSession(shuffle(wrong.map((r) => (r.q.type === 'term' ? makeTermQ(TERMS.find((t) => t.id === r.q.id)) : r.q))), kind);
    document.getElementById('copywrong').onclick = () => copy(wrongText(wrong.map((r) => r.q)));
  }
  document.getElementById('again').onclick = () => {
    if (kind === 'term') { termCandidates().length ? startTerms() : showHome(); return; }
    const c2 = candidates(); c2.length ? startSession(pick(c2, SESSION_SIZE)) : showHome();
  };
  document.getElementById('home').onclick = showHome;
}
function wrongText(qs) {
  return '【建設業経理士1級 アプリで間違えた問題】\n' + qs.map((q) => `・[${q.id}] ${q.subject}／${q.topic}：${q.q.replace(/\n/g, ' ')}`).join('\n') +
    '\n\nこの論点の類題を追加してください。';
}

/* ---------- 成績 ---------- */
function showStats() {
  state = null; window.scrollTo(0, 0);
  const weak = ALL.filter((q) => DB.q[q.id] && !DB.q[q.id].lastOk);
  const weakTerms = TERMS.filter((t) => DB.q[t.id] && !DB.q[t.id].lastOk);
  const recent = DB.sessions.slice(-10).reverse();
  $app.innerHTML = SUBJECTS.map((s) => {
    const qs = ALL.filter((q) => q.subject === s);
    const rows = topicsOf(s).map((t) => ({ t, a: accuracy(qs.filter((q) => q.topic === t)) }))
      .sort((x, y) => (x.a.pct == null ? 101 : x.a.pct) - (y.a.pct == null ? 101 : y.a.pct));
    return `<div class="card"><h2>${h(s)}（論点別・苦手順）</h2>${statRow('合計', accuracy(qs))}${rows.map((r) => statRow(r.t, r.a)).join('')}</div>`;
  }).join('') + `
    <div class="card"><h2>用語4択（グループ別・苦手順）</h2>${SUBJECTS.map((s) => {
      const ts = TERMS.filter((t) => t.subject === s);
      const groups = [...new Set(ts.map((t) => t.group))].map((g) => ({ g, a: accuracy(ts.filter((t) => t.group === g)) }))
        .sort((x, y) => (x.a.pct == null ? 101 : x.a.pct) - (y.a.pct == null ? 101 : y.a.pct));
      return groups.map((x) => statRow(s + '／' + x.g, x.a)).join('');
    }).join('')}
    ${weakTerms.length ? `<p class="small" style="margin:8px 0 0">前回×の用語：${weakTerms.map((t) => h(t.term)).join('、')}</p>` : ''}</div>
    <div class="card"><h2>直近の成績</h2>${recent.length ? recent.map((s) => `<div class="stat-row"><span class="name">${new Date(s.at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}　${h(s.subject === 'all' ? 'すべて' : s.subject)}${s.kind === 'term' ? '（用語）' : ''}</span><span class="pct">${s.correct}/${s.total}</span></div>`).join('') : '<p class="small">まだ記録がありません</p>'}</div>
    <div class="card"><h2>前回×の問題（${weak.length}問）</h2>
      ${weak.length ? `<button class="copybtn" id="copyweak">📋 一覧をコピー（問題追加の依頼用）</button>` : '<p class="small">ありません</p>'}
    </div>
    <div style="text-align:center"><button class="danger" id="reset">学習記録をすべて消去</button></div>
    <p class="small" style="text-align:center">収録 ${ALL.length}問。記録はこの端末のブラウザ内にだけ保存されます。</p>`;
  if (weak.length) document.getElementById('copyweak').onclick = () => copy(wrongText(weak));
  document.getElementById('reset').onclick = (e) => {
    if (e.target.dataset.confirm) { DB = { q: {}, sessions: [], prefs }; save(DB); toast('消去しました'); showStats(); }
    else { e.target.dataset.confirm = '1'; e.target.textContent = 'もう一度タップで消去します'; }
  };
}

/* ---------- 共通 ---------- */
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length); document.execCommand('copy'); ta.remove();
  }
  toast('コピーしました');
}
let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 1600);
}
document.getElementById('btn-home').onclick = () => { if (leaveOk()) showHome(); };
document.getElementById('btn-stats').onclick = () => { if (leaveOk()) showStats(); };
function leaveOk() { return !state || !state.results.length || window.confirm('出題を中断しますか？（解答済みの記録は保存されています）'); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
init();
