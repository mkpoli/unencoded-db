-- Seed the 混種字 (Hybrid-script character) parent tag under 構形 (group 1).
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
VALUES (
  '混種字',
  '混種字',
  '{"zh-Hant":"混種字","zh-Hans":"混种字","en":"Hybrid-script character","ja":"混種字","ko":"혼종자","vi":"Chữ lai văn tự"}',
  '{"zh-Hant":"含有非主體文字或符號部件（如蘇州碼子、假名、注音符號、拉丁字母等）的字，由構形部件的文字標註自動歸入。","zh-Hans":"含有非主体文字或符号部件（如苏州码子、假名、注音符号、拉丁字母等）的字，由构形部件的文字标注自动归入。","en":"Characters containing a component from another script or symbol system (such as Suzhou numerals, kana, Bopomofo, or Latin), computed automatically from component script annotations.","ja":"本体とは異なる文字体系や記号（蘇州碼子・仮名・注音符号・ラテン文字など）の部件を含む字。構成要素の文字注記から自動的に分類される。","ko":"주체 문자와 다른 문자 체계나 기호(쑤저우 숫자, 가나, 주음부호, 라틴 문자 등) 부품을 포함하는 글자. 구성 부품의 문자 주석에서 자동으로 분류된다.","vi":"Chữ có chứa bộ phận thuộc hệ chữ viết hoặc ký hiệu khác (như chữ số Tô Châu, kana, chú âm phù hiệu, chữ Latinh), được tự động phân loại từ chú thích văn tự của bộ phận."}',
  'form',
  (SELECT id FROM tag_groups WHERE id = 1 AND type = 'form'),
  0,
  0
);

-- Every 混種形聲字 (假名聲旁字) is also a 混種字.
INSERT OR IGNORE INTO tag_implications(tag, implies)
SELECT '假名聲旁字', '混種字'
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '假名聲旁字');
