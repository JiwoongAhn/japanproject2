// 익명 보호 — 앱은 게시판·講義評価 원래 표를 「읽을 때」 반드시 가린 창구(_v)를 쓴다 (2026-12-03)
//   원래 표를 끼워 읽으면(posts(...), post_comments(count)) 서버가 모든 칸(작성자 ID 포함)을 참조해,
//   작성자 ID 읽기를 막는 순간 목록이 통째로 실패한다 (실제로 게시판이 빈 채로 보였다).
//   별명을 붙여 view 를 끼우면 된다: posts:posts_v(...), post_comments:post_comments_v(count)
const fs = require('fs');
const path = require('path');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return walk(p);
    return /\.(js|jsx|ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

const RAW = ['posts', 'post_comments', 'course_reviews', 'course_review_comments'];
// 문자열 안의 「표이름(」 — 앞에 ':' 이 붙은 별명(posts:posts_v(...))은 오른쪽이 view 라서 괜찮다
const EMBED = new RegExp(`(^|[^:\\w])(${RAW.join('|')})\\(`);

describe('AR — 원래 표를 끼워 읽지 않는다', () => {
  const files = walk(path.join(__dirname, '..', 'src'));
  it('AR-01 select 문자열에 원래 표 끼워 읽기가 없다', () => {
    const hits = [];
    files.forEach((f) => {
      fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*\/\//.test(line)) return;
        const strings = line.match(/'[^']*'|`[^`]*`|"[^"]*"/g) || [];
        strings.forEach((s) => { if (EMBED.test(s)) hits.push(`${path.relative(process.cwd(), f)}:${i + 1} ${s}`); });
      });
    });
    expect(hits).toEqual([]);
  });

  it('AR-02 원래 표를 select(*) 로 읽지 않는다', () => {
    const hits = [];
    files.forEach((f) => {
      const src = fs.readFileSync(f, 'utf8');
      const re = new RegExp(`from\\('(${RAW.join('|')})'\\)\\s*\\.select\\(\\s*'\\*`, 'g');
      if (re.test(src)) hits.push(path.relative(process.cwd(), f));
    });
    expect(hits).toEqual([]);
  });
});
