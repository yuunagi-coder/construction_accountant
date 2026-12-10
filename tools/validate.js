// 問題データの形式チェック: node tools/validate.js
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'data');
const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const ids = new Set(); let n = 0, bad = 0;
const err = (q, m) => { bad++; console.error(`NG ${q.id || '?'}: ${m}`); };
for (const f of man.files) {
  const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const q of d.questions) {
    n++;
    if (!q.id) err(q, 'idがない'); else if (ids.has(q.id)) err(q, 'id重複'); ids.add(q.id);
    if (!q.topic) err(q, 'topicがない');
    if (!q.q) err(q, '問題文がない');
    switch (q.type) {
      case 'tf': if (typeof q.answer !== 'boolean') err(q, 'answerはtrue/false'); break;
      case 'choice': if (!Array.isArray(q.choices) || !(q.answer >= 0 && q.answer < q.choices.length)) err(q, 'choices/answerが不正'); break;
      case 'number': if (typeof q.answer !== 'number') err(q, 'answerは数値'); break;
      case 'recall': case 'essay': if (typeof q.answer !== 'string') err(q, 'answerは文字列'); break;
      default: err(q, 'typeが不正: ' + q.type);
    }
  }
}
if (man.terms) {
  const t = JSON.parse(fs.readFileSync(path.join(dir, man.terms), 'utf8')).terms;
  const groups = {};
  for (const x of t) {
    if (!x.id || ids.has(x.id)) err(x, 'id重複/なし'); ids.add(x.id);
    if (!x.term || !x.def || !x.subject || !x.group) err(x, 'term/def/subject/groupが必要');
    groups[x.subject] = (groups[x.subject] || 0) + 1;
  }
  for (const [s, c] of Object.entries(groups)) if (c < 4) console.error(`NG 用語：${s}は4語以上必要`), bad++;
  console.log(`用語${t.length}語`);
}
console.log(`${n}問チェック、エラー${bad}件`);
process.exit(bad ? 1 : 0);
