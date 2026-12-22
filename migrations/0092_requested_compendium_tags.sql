-- Seed and localize the Compendium tags requested in #636:
--   - 網路用字 / 網絡用字 / 网络用字 aliases on 网络生造字 (網絡生造字, group 11 造字背景, type form)
--   - 律呂, 工尺, 五音 under 樂譜 (music, group 9 科技・名物, type domain)
--   - 部件省略 under 略字・簡化字 (abbreviation, group 6 略字, type form)
--   - 公司名 under 專名 (group 8 專名, type domain)
--   - 缺筆避諱字 under 字形變異 (group 4 字形變異, type form)

-- 1. 網絡生造字 (网络生造字) + 網路用字 / 網絡用字 / 网络用字 aliases
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '网络生造字',
  '網絡生造字',
  '{"zh-Hant":"網絡生造字","zh-Hans":"网络生造字","en":"Internet coinages","ja":"ネット創作漢字","ko":"인터넷 창작 한자","vi":"Chữ tự tạo trên mạng"}',
  '{"zh-Hant":"在網路上造出或流傳的生造字。","zh-Hans":"在网络上造出或流传的生造字。","en":"Newly coined characters created or circulated online.","ja":"インターネット上で造られ、または流布した新造字。","ko":"인터넷에서 만들어지거나 유포된 신조자.","vi":"Chữ tự tạo ra đời hoặc lan truyền trên mạng."}',
  'form',
  (SELECT id FROM tag_groups WHERE id = 11 AND type = 'form' AND label = '造字背景'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 11 AND type = 'form' AND label = '造字背景')), 0),
  0
WHERE NOT EXISTS (
    SELECT 1 FROM tags
    WHERE name IN ('网络生造字', '網絡生造字', '網路用字', '網絡用字', '网络用字')
       OR label IN ('网络生造字', '網絡生造字', '網路用字', '網絡用字', '网络用字')
  )
  AND NOT EXISTS (
    SELECT 1 FROM tag_aliases
    WHERE alias IN ('网络生造字', '網絡生造字', '網路用字', '網絡用字', '网络用字')
  );

UPDATE tags
SET rev = rev + 1
WHERE name = '网络生造字' AND type = 'form'
  AND EXISTS (
    SELECT 1
    FROM (SELECT '網路用字' AS alias UNION ALL SELECT '網絡用字' UNION ALL SELECT '网络用字') a
    WHERE NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias = a.alias)
      AND NOT EXISTS (SELECT 1 FROM tags WHERE name = a.alias OR label = a.alias)
  );

INSERT OR IGNORE INTO tag_aliases(alias, tag)
SELECT alias, '网络生造字'
FROM (SELECT '網路用字' AS alias UNION ALL SELECT '網絡用字' UNION ALL SELECT '网络用字')
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '网络生造字' AND type = 'form')
  AND NOT EXISTS (SELECT 1 FROM tags WHERE name = alias OR label = alias);

-- 2. 律呂, 工尺, 五音 under 樂譜 (music, group 9 科技・名物)
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '律呂',
  '律呂',
  '{"zh-Hant":"律呂","zh-Hans":"律吕","en":"Twelve-pitch pipes (lülü)","ja":"律呂","ko":"율려","vi":"Luật lữ"}',
  '{"zh-Hant":"以十二律呂記音的樂譜用字。","zh-Hans":"以十二律吕记音的乐谱用字。","en":"Musical notation characters representing the twelve pitch pipes (lülü).","ja":"十二律呂によって音高を記す楽譜用字。","ko":"십이율려로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị mười hai luật lữ trong nhạc phổ."}',
  'domain',
  (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name IN ('律呂', '律吕') OR label IN ('律呂', '律吕'))
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias IN ('律呂', '律吕'));

UPDATE tags
SET
  names = CASE WHEN names = '{}' THEN '{"zh-Hant":"律呂","zh-Hans":"律吕","en":"Twelve-pitch pipes (lülü)","ja":"律呂","ko":"율려","vi":"Luật lữ"}' ELSE names END,
  notes = CASE WHEN notes = '{}' THEN '{"zh-Hant":"以十二律呂記音的樂譜用字。","zh-Hans":"以十二律吕记音的乐谱用字。","en":"Musical notation characters representing the twelve pitch pipes (lülü).","ja":"十二律呂によって音高を記す楽譜用字。","ko":"십이율려로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị mười hai luật lữ trong nhạc phổ."}' ELSE notes END,
  rev = rev + 1
WHERE name = '律呂' AND type = 'domain' AND (names = '{}' OR notes = '{}');

INSERT OR IGNORE INTO tag_implications(tag, implies)
SELECT '律呂', 'music'
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '律呂' AND type = 'domain')
  AND EXISTS (SELECT 1 FROM tags WHERE name = 'music' AND type = 'domain');

INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '工尺',
  '工尺',
  '{"zh-Hant":"工尺","zh-Hans":"工尺","en":"Gongche notation","ja":"工尺譜","ko":"공척보","vi":"Công xích"}',
  '{"zh-Hant":"工尺譜中用以記音的譜字。","zh-Hans":"工尺谱中用以记音的谱字。","en":"Pitch characters used in gongche musical notation.","ja":"工尺譜で音高を記すための譜字。","ko":"공척보에서 음높이를 적는 보자.","vi":"Chữ phổ dùng để ghi cao độ trong nhạc phổ công xích."}',
  'domain',
  (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name = '工尺' OR label = '工尺')
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias = '工尺');

UPDATE tags
SET
  names = CASE WHEN names = '{}' THEN '{"zh-Hant":"工尺","zh-Hans":"工尺","en":"Gongche notation","ja":"工尺譜","ko":"공척보","vi":"Công xích"}' ELSE names END,
  notes = CASE WHEN notes = '{}' THEN '{"zh-Hant":"工尺譜中用以記音的譜字。","zh-Hans":"工尺谱中用以记音的谱字。","en":"Pitch characters used in gongche musical notation.","ja":"工尺譜で音高を記すための譜字。","ko":"공척보에서 음높이를 적는 보자.","vi":"Chữ phổ dùng để ghi cao độ trong nhạc phổ công xích."}' ELSE notes END,
  rev = rev + 1
WHERE name = '工尺' AND type = 'domain' AND (names = '{}' OR notes = '{}');

INSERT OR IGNORE INTO tag_implications(tag, implies)
SELECT '工尺', 'music'
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '工尺' AND type = 'domain')
  AND EXISTS (SELECT 1 FROM tags WHERE name = 'music' AND type = 'domain');

INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '五音',
  '五音',
  '{"zh-Hant":"五音","zh-Hans":"五音","en":"Pentatonic scale (wuyin)","ja":"五音","ko":"오음","vi":"Ngũ âm"}',
  '{"zh-Hant":"以宮、商、角、徵、羽五音記音的樂譜用字。","zh-Hans":"以宫、商、角、徵、羽五音记音的乐谱用字。","en":"Musical notation characters representing the five pentatonic scale degrees (gong, shang, jue, zhi, yu).","ja":"宮・商・角・徴・羽の五音で音高を記す楽譜用字。","ko":"궁·상·각·치·우의 오음으로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị năm bậc ngũ âm (cung, thương, giốc, chủy, vũ) trong nhạc phổ."}',
  'domain',
  (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 9 AND type = 'domain' AND label = '科技・名物')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name = '五音' OR label = '五音')
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias = '五音');

UPDATE tags
SET
  names = CASE WHEN names = '{}' THEN '{"zh-Hant":"五音","zh-Hans":"五音","en":"Pentatonic scale (wuyin)","ja":"五音","ko":"오음","vi":"Ngũ âm"}' ELSE names END,
  notes = CASE WHEN notes = '{}' THEN '{"zh-Hant":"以宮、商、角、徵、羽五音記音的樂譜用字。","zh-Hans":"以宫、商、角、徵、羽五音记音的乐谱用字。","en":"Musical notation characters representing the five pentatonic scale degrees (gong, shang, jue, zhi, yu).","ja":"宮・商・角・徴・羽の五音で音高を記す楽譜用字。","ko":"궁·상·각·치·우의 오음으로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị năm bậc ngũ âm (cung, thương, giốc, chủy, vũ) trong nhạc phổ."}' ELSE notes END,
  rev = rev + 1
WHERE name = '五音' AND type = 'domain' AND (names = '{}' OR notes = '{}');

INSERT OR IGNORE INTO tag_implications(tag, implies)
SELECT '五音', 'music'
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '五音' AND type = 'domain')
  AND EXISTS (SELECT 1 FROM tags WHERE name = 'music' AND type = 'domain');

-- 3. 部件省略 under 略字・簡化字 (abbreviation, group 6 略字)
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '部件省略',
  '部件省略',
  '{"zh-Hant":"部件省略","zh-Hans":"部件省略","en":"Component omission","ja":"部件省略","ko":"부품 생략","vi":"Tỉnh lược bộ phận"}',
  '{"zh-Hant":"省去原字一個或多個部件而成的略字。","zh-Hans":"省去原字一个或多个部件而成的略字。","en":"Abbreviated forms created by omitting one or more components of a character.","ja":"元の字の構成要素を一部省略して作られた略字。","ko":"원래 글자의 부품 하나 이상을 생략하여 만든 약자.","vi":"Chữ viết tắt được tạo ra bằng cách lược bỏ một hay nhiều bộ phận của chữ gốc."}',
  'form',
  (SELECT id FROM tag_groups WHERE id = 6 AND type = 'form' AND label = '略字'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 6 AND type = 'form' AND label = '略字')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name = '部件省略' OR label = '部件省略')
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias = '部件省略');

UPDATE tags
SET
  names = CASE WHEN names = '{}' THEN '{"zh-Hant":"部件省略","zh-Hans":"部件省略","en":"Component omission","ja":"部件省略","ko":"부품 생략","vi":"Tỉnh lược bộ phận"}' ELSE names END,
  notes = CASE WHEN notes = '{}' THEN '{"zh-Hant":"省去原字一個或多個部件而成的略字。","zh-Hans":"省去原字一个或多个部件而成的略字。","en":"Abbreviated forms created by omitting one or more components of a character.","ja":"元の字の構成要素を一部省略して作られた略字。","ko":"원래 글자의 부품 하나 이상을 생략하여 만든 약자.","vi":"Chữ viết tắt được tạo ra bằng cách lược bỏ một hay nhiều bộ phận của chữ gốc."}' ELSE notes END,
  rev = rev + 1
WHERE name = '部件省略' AND type = 'form' AND (names = '{}' OR notes = '{}');

INSERT OR IGNORE INTO tag_implications(tag, implies)
SELECT '部件省略', 'abbreviation'
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '部件省略' AND type = 'form')
  AND EXISTS (SELECT 1 FROM tags WHERE name = 'abbreviation' AND type = 'form');

-- 4. 公司名 under 專名 (group 8 專名)
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '公司名',
  '公司名',
  '{"zh-Hant":"公司名","zh-Hans":"公司名","en":"Company names","ja":"社名","ko":"회사명","vi":"Tên công ty"}',
  '{"zh-Hant":"用於公司、企業名稱的字。","zh-Hans":"用于公司、企业名称的字。","en":"Characters used in company and corporate names.","ja":"会社・企業名に用いられる字。","ko":"회사나 기업 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên công ty, doanh nghiệp."}',
  'domain',
  (SELECT id FROM tag_groups WHERE id = 8 AND type = 'domain' AND label = '專名'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 8 AND type = 'domain' AND label = '專名')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name = '公司名' OR label = '公司名')
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias = '公司名');

UPDATE tags
SET
  names = CASE WHEN names = '{}' THEN '{"zh-Hant":"公司名","zh-Hans":"公司名","en":"Company names","ja":"社名","ko":"회사명","vi":"Tên công ty"}' ELSE names END,
  notes = CASE WHEN notes = '{}' THEN '{"zh-Hant":"用於公司、企業名稱的字。","zh-Hans":"用于公司、企业名称的字。","en":"Characters used in company and corporate names.","ja":"会社・企業名に用いられる字。","ko":"회사나 기업 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên công ty, doanh nghiệp."}' ELSE notes END,
  rev = rev + 1
WHERE name = '公司名' AND type = 'domain' AND (names = '{}' OR notes = '{}');

-- 5. 缺筆避諱字 under 字形變異 (group 4 字形變異)
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '缺筆避諱字',
  '缺筆避諱字',
  '{"zh-Hant":"缺筆避諱字","zh-Hans":"缺笔避讳字","en":"Taboo stroke-omission forms","ja":"欠画避諱字","ko":"결획 피휘자","vi":"Chữ kỵ húy khuyết nét"}',
  '{"zh-Hant":"為避君主、尊長或聖賢名諱而省去末筆或其中一筆的字形。","zh-Hans":"为避君主、尊长或圣贤名讳而省去末笔或其中一笔的字形。","en":"Character forms that omit a stroke (typically the final stroke) to observe naming taboos for rulers, elders, or sages.","ja":"君主・尊長・聖賢の名を避けるため、末画や一画を省いた字形。","ko":"군주·존장·성현의 이름을 피하기 위해 끝획이나 한 획을 생략한 자형.","vi":"Tự hình lược bỏ một nét (thường là nét cuối) để kỵ húy tên vua chúa, bậc tôn trưởng hoặc thánh hiền."}',
  'form',
  (SELECT id FROM tag_groups WHERE id = 4 AND type = 'form' AND label = '字形變異'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 4 AND type = 'form' AND label = '字形變異')), 0),
  0
WHERE NOT EXISTS (
    SELECT 1 FROM tags
    WHERE name IN ('缺筆避諱字', '缺笔避讳字', '避諱缺筆', '避讳缺笔')
       OR label IN ('缺筆避諱字', '缺笔避讳字', '避諱缺筆', '避讳缺笔')
  )
  AND NOT EXISTS (
    SELECT 1 FROM tag_aliases
    WHERE alias IN ('缺筆避諱字', '缺笔避讳字', '避諱缺筆', '避讳缺笔')
  );

INSERT OR IGNORE INTO tag_aliases(alias, tag)
SELECT alias, '缺筆避諱字'
FROM (SELECT '避諱缺筆' AS alias UNION ALL SELECT '避讳缺笔')
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '缺筆避諱字' AND type = 'form' AND rev = 0)
  AND NOT EXISTS (SELECT 1 FROM tags WHERE name = alias OR label = alias);
