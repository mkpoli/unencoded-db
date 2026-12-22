-- Seed and localize the Compendium tags requested in #636 and backfill missing
-- six-locale `names` and `notes` across seeded and existing taxonomy tags using
-- `json_patch(defaults, existing)` so existing curated translations are preserved.
--
-- Requested in #636:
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

-- 6. Backfill missing locale keys in `names` and `notes` across #636 tags,
--    migration-seeded tags, and existing production tags missing i18n.
--    `json_patch(defaults, existing)` preserves every existing localized key.
WITH i18n(tag_name, default_names, default_notes) AS (
  VALUES
    -- #636 tags
    (
      '网络生造字',
      '{"zh-Hant":"網絡生造字","zh-Hans":"网络生造字","en":"Internet coinages","ja":"ネット創作漢字","ko":"인터넷 창작 한자","vi":"Chữ tự tạo trên mạng"}',
      '{"zh-Hant":"在網路上造出或流傳的生造字。","zh-Hans":"在网络上造出或流传的生造字。","en":"Newly coined characters created or circulated online.","ja":"インターネット上で造られ、または流布した新造字。","ko":"인터넷에서 만들어지거나 유포된 신조자.","vi":"Chữ tự tạo ra đời hoặc lan truyền trên mạng."}'
    ),
    (
      '律呂',
      '{"zh-Hant":"律呂","zh-Hans":"律吕","en":"Twelve-pitch pipes (lülü)","ja":"律呂","ko":"율려","vi":"Luật lữ"}',
      '{"zh-Hant":"以十二律呂記音的樂譜用字。","zh-Hans":"以十二律吕记音的乐谱用字。","en":"Musical notation characters representing the twelve pitch pipes (lülü).","ja":"十二律呂によって音高を記す楽譜用字。","ko":"십이율려로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị mười hai luật lữ trong nhạc phổ."}'
    ),
    (
      '工尺',
      '{"zh-Hant":"工尺","zh-Hans":"工尺","en":"Gongche notation","ja":"工尺譜","ko":"공척보","vi":"Công xích"}',
      '{"zh-Hant":"工尺譜中用以記音的譜字。","zh-Hans":"工尺谱中用以记音的谱字。","en":"Pitch characters used in gongche musical notation.","ja":"工尺譜で音高を記すための譜字。","ko":"공척보에서 음높이를 적는 보자.","vi":"Chữ phổ dùng để ghi cao độ trong nhạc phổ công xích."}'
    ),
    (
      '五音',
      '{"zh-Hant":"五音","zh-Hans":"五音","en":"Pentatonic scale (wuyin)","ja":"五音","ko":"오음","vi":"Ngũ âm"}',
      '{"zh-Hant":"以宮、商、角、徵、羽五音記音的樂譜用字。","zh-Hans":"以宫、商、角、徵、羽五音记音的乐谱用字。","en":"Musical notation characters representing the five pentatonic scale degrees (gong, shang, jue, zhi, yu).","ja":"宮・商・角・徴・羽の五音で音高を記す楽譜用字。","ko":"궁·상·각·치·우의 오음으로 음높이를 적는 악보용 글자.","vi":"Chữ ký âm biểu thị năm bậc ngũ âm (cung, thương, giốc, chủy, vũ) trong nhạc phổ."}'
    ),
    (
      '部件省略',
      '{"zh-Hant":"部件省略","zh-Hans":"部件省略","en":"Component omission","ja":"部件省略","ko":"부품 생략","vi":"Tỉnh lược bộ phận"}',
      '{"zh-Hant":"省去原字一個或多個部件而成的略字。","zh-Hans":"省去原字一个或多个部件而成的略字。","en":"Abbreviated forms created by omitting one or more components of a character.","ja":"元の字の構成要素を一部省略して作られた略字。","ko":"원래 글자의 부품 하나 이상을 생략하여 만든 약자.","vi":"Chữ viết tắt được tạo ra bằng cách lược bỏ một hay nhiều bộ phận của chữ gốc."}'
    ),
    (
      '公司名',
      '{"zh-Hant":"公司名","zh-Hans":"公司名","en":"Company names","ja":"社名","ko":"회사명","vi":"Tên công ty"}',
      '{"zh-Hant":"用於公司、企業名稱的字。","zh-Hans":"用于公司、企业名称的字。","en":"Characters used in company and corporate names.","ja":"会社・企業名に用いられる字。","ko":"회사나 기업 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên công ty, doanh nghiệp."}'
    ),
    (
      '缺筆避諱字',
      '{"zh-Hant":"缺筆避諱字","zh-Hans":"缺笔避讳字","en":"Taboo stroke-omission forms","ja":"欠画避諱字","ko":"결획 피휘자","vi":"Chữ kỵ húy khuyết nét"}',
      '{"zh-Hant":"為避君主、尊長或聖賢名諱而省去末筆或其中一筆的字形。","zh-Hans":"为避君主、尊长或圣贤名讳而省去末笔或其中一笔的字形。","en":"Character forms that omit a stroke (typically the final stroke) to observe naming taboos for rulers, elders, or sages.","ja":"君主・尊長・聖賢の名を避けるため、末画や一画を省いた字形。","ko":"군주·존장·성현의 이름을 피하기 위해 끝획이나 한 획을 생략한 자형.","vi":"Tự hình lược bỏ một nét (thường là nét cuối) để kỵ húy tên vua chúa, bậc tôn trưởng hoặc thánh hiền."}'
    ),

    -- Existing production tags with missing names or notes
    (
      '店名',
      '{"zh-Hant":"店名","zh-Hans":"店名","en":"Shop names","ja":"店名","ko":"상호","vi":"Tên cửa hàng"}',
      '{"zh-Hant":"用於店名、商號的字。","zh-Hans":"用于店名、商号的字。","en":"Characters used in shop and business names.","ja":"店名や屋号に用いられる字。","ko":"가게 이름이나 상호에 쓰이는 글자.","vi":"Chữ dùng trong tên cửa hàng hoặc tên hiệu buôn."}'
    ),
    (
      'food',
      '{"zh-Hant":"食物名","zh-Hans":"食物名","en":"Food names","ja":"食物名","ko":"음식명","vi":"Tên món ăn"}',
      '{"zh-Hant":"用於食物、菜餚名稱的字。","zh-Hans":"用于食物、菜肴名称的字。","en":"Characters used in names of foods and dishes.","ja":"食物や料理の名前に用いられる字。","ko":"음식이나 요리 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên món ăn, thực phẩm."}'
    ),
    (
      '宗教場所名',
      '{"zh-Hant":"宗教場所名","zh-Hans":"宗教场所名","en":"Religious site names","ja":"宗教施設名","ko":"종교 시설명","vi":"Tên cơ sở tôn giáo"}',
      '{"zh-Hant":"用於寺廟、宮觀、教堂等宗教場所名稱的字。","zh-Hans":"用于寺庙、宫观、教堂等宗教场所名称的字。","en":"Characters used in names of temples, shrines, monasteries, and other religious sites.","ja":"寺社・宮観・教会などの宗教施設名に用いられる字。","ko":"사찰·궁관·교회 등 종교 시설 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên chùa, đền, miếu, nhà thờ và các cơ sở tôn giáo."}'
    ),
    (
      '和刻本訛字',
      '{"zh-Hant":"和刻本訛字","zh-Hans":"和刻本讹字","en":"Wakokubon corrupt forms","ja":"和刻本訛字","ko":"화각본 오자","vi":"Chữ sai Hòa khắc bản"}',
      '{"zh-Hant":"日本刊刻的漢籍（和刻本）在刻印中產生的訛字。","zh-Hans":"日本刊刻的汉籍（和刻本）在刻印中产生的讹字。","en":"Corrupt forms arising in the carving or printing of Chinese texts published in Japan (wakokubon).","ja":"日本で刊行された漢籍（和刻本）の刻印で生じた誤字。","ko":"일본에서 간행한 한적(화각본)을 새기고 찍는 과정에서 생긴 오자.","vi":"Chữ sai phát sinh khi khắc in sách Hán tịch được ấn hành ở Nhật Bản (Hòa khắc bản)."}'
    ),
    (
      '畫作俗字',
      '{"zh-Hant":"畫作俗字","zh-Hans":"画作俗字","en":"Painting vulgar forms","ja":"画作俗字","ko":"회화 속자","vi":"Tục tự trong tranh vẽ"}',
      '{"zh-Hant":"見於書畫、年畫等繪畫作品題字中的俗字。","zh-Hans":"见于书画、年画等绘画作品题字中的俗字。","en":"Popular (vulgar) character forms found in inscriptions on paintings and visual artworks.","ja":"書画や年画など絵画作品の題字に見える俗字。","ko":"서화·연화 등 회화 작품의 제자에 나타나는 속자.","vi":"Chữ tục xuất hiện trong đề từ của tranh vẽ, thư họa."}'
    ),
    (
      '板塘苗文',
      '{"zh-Hant":"板塘苗文","zh-Hans":"板塘苗文","en":"Bantang Miao script","ja":"板塘苗文","ko":"반당 먀오 문자","vi":"Chữ Miêu Bản Đường"}',
      '{"zh-Hant":"方塊苗文的地方系統之一（板塘苗文）。","zh-Hans":"方块苗文的地方系统之一（板塘苗文）。","en":"Bantang local variety of square Miao script.","ja":"方塊苗文の地方系統の一つ（板塘苗文）。","ko":"방괴 먀오 문자의 지방 체계 중 하나(반당 먀오 문자).","vi":"Một hệ thống địa phương của chữ Miêu vuông (chữ Miêu Bản Đường)."}'
    ),
    (
      '老寨苗文',
      '{"zh-Hant":"老寨苗文","zh-Hans":"老寨苗文","en":"Laozhai Miao script","ja":"老寨苗文","ko":"라오자이 먀오 문자","vi":"Chữ Miêu Lão Trại"}',
      '{"zh-Hant":"方塊苗文的地方系統之一（老寨苗文）。","zh-Hans":"方块苗文的地方系统之一（老寨苗文）。","en":"Laozhai local variety of square Miao script.","ja":"方塊苗文の地方系統の一つ（老寨苗文）。","ko":"방괴 먀오 문자의 지방 체계 중 하나(라오자이 먀오 문자).","vi":"Một hệ thống địa phương của chữ Miêu vuông (chữ Miêu Lão Trại)."}'
    ),
    (
      '古丈苗文',
      '{"zh-Hant":"古丈苗文","zh-Hans":"古丈苗文","en":"Guzhang Miao script","ja":"古丈苗文","ko":"구장 먀오 문자","vi":"Chữ Miêu Cổ Trượng"}',
      '{"zh-Hant":"方塊苗文的地方系統之一（古丈苗文）。","zh-Hans":"方块苗文的地方系统之一（古丈苗文）。","en":"Guzhang local variety of square Miao script.","ja":"方塊苗文の地方系統の一つ（古丈苗文）。","ko":"방괴 먀오 문자의 지방 체계 중 하나(구장 먀오 문자).","vi":"Một hệ thống địa phương của chữ Miêu vuông (chữ Miêu Cổ Trượng)."}'
    ),

    -- Existing production tags missing partial locales in `names`
    ('説文長箋', '{"zh-Hant":"説文長箋","zh-Hans":"说文长笺","en":"Shuowen Changjian","ja":"説文長箋","ko":"설문장전","vi":"Thuyết văn trường tiên"}', '{}'),
    ('mawangdui', '{"zh-Hant":"馬王堆","zh-Hans":"马王堆","en":"Mawangdui","ja":"馬王堆","ko":"마왕퇴","vi":"Mã Vương Đôi"}', '{}'),
    ('物理', '{"zh-Hant":"物理","zh-Hans":"物理","en":"Physics","ja":"物理学","ko":"물리학","vi":"Vật lý"}', '{}'),
    ('族名', '{"zh-Hant":"族名","zh-Hans":"族名","en":"Ethnonyms","ja":"民族名","ko":"민족명","vi":"Tên dân tộc"}', '{}'),
    ('合字', '{"zh-Hant":"合字","zh-Hans":"合字","en":"Ligatures","ja":"合字","ko":"합자","vi":"Chữ ghép"}', '{}'),
    ('明清俗字', '{"zh-Hant":"明清俗字","zh-Hans":"明清俗字","en":"Ming–Qing vulgar characters","ja":"明清俗字","ko":"명청 속자","vi":"Tục tự thời Minh–Thanh"}', '{}'),
    ('俗字', '{"zh-Hant":"俗字","zh-Hans":"俗字","en":"Vulgar characters","ja":"俗字","ko":"속자","vi":"Tục tự"}', '{}'),
    ('拼合字', '{"zh-Hant":"拼合字","zh-Hans":"拼合字","en":"Fused ligatures","ja":"融合合字","ko":"변형 합자","vi":"Hợp tự dung hợp"}', '{}'),
    ('共旁合字', '{"zh-Hant":"共旁合字","zh-Hans":"共旁合字","en":"Shared-radical ligatures","ja":"部首共有合字","ko":"부수 공유 합자","vi":"Hợp tự chung bộ thủ"}', '{}'),
    ('相藏合字', '{"zh-Hant":"相藏合字","zh-Hans":"相藏合字","en":"Nested ligatures","ja":"内包合字","ko":"포위 합자","vi":"Hợp tự lồng nhau"}', '{}'),
    ('chu-script', '{"zh-Hant":"楚文字","zh-Hans":"楚文字","en":"Chu script","ja":"楚文字","ko":"초 문자","vi":"Chữ Sở"}', '{}'),

    -- Migration-seeded tags (0024 / 0026) so fresh DBs and missing prod locales are fully localized
    (
      'dialect',
      '{"zh-Hant":"方言字","zh-Hans":"方言字","en":"Dialect characters","ja":"方言字","ko":"방언자","vi":"Chữ phương ngữ"}',
      '{"zh-Hant":"記錄漢語方言詞的字；各方言另有下級標籤。","zh-Hans":"记录汉语方言词的字；各方言另有下级标签。","en":"Characters recording Chinese dialect words; individual dialect groups have separate subtags.","ja":"中国語方言の語を記録する字。各方言には下位タグがある。","ko":"중국어 방언 어휘를 기록하는 글자. 각 방언에는 하위 태그가 별도로 있다.","vi":"Chữ ghi từ ngữ phương ngôn tiếng Hán; từng phương ngôn có thẻ cấp dưới riêng."}'
    ),
    (
      'wu',
      '{"zh-Hant":"吳語","zh-Hans":"吴语","en":"Wu","ja":"呉語","ko":"우어","vi":"Tiếng Ngô"}',
      '{"zh-Hant":"記錄吳語詞的方言字。","zh-Hans":"记录吴语词的方言字。","en":"Dialect characters recording Wu words.","ja":"呉語の語を記録する方言字。","ko":"오어 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ tiếng Ngô."}'
    ),
    (
      'mindong',
      '{"zh-Hant":"閩東語","zh-Hans":"闽东语","en":"Eastern Min","ja":"閩東語","ko":"민둥어","vi":"Tiếng Mân Đông"}',
      '{"zh-Hant":"記錄閩東語詞的方言字。","zh-Hans":"记录闽东语词的方言字。","en":"Dialect characters recording Eastern Min (Mindong) words.","ja":"閩東語の語を記録する方言字。","ko":"민동어 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ tiếng Mân Đông."}'
    ),
    (
      'yue',
      '{"zh-Hant":"粵語","zh-Hans":"粤语","en":"Yue","ja":"粤語","ko":"월어","vi":"Tiếng Quảng Đông"}',
      '{"zh-Hant":"記錄粵語詞的方言字。","zh-Hans":"记录粤语词的方言字。","en":"Dialect characters recording Yue (Cantonese) words.","ja":"粤語の語を記録する方言字。","ko":"월어 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ tiếng Quảng Đông (Việt ngữ)."}'
    ),
    (
      'minnan',
      '{"zh-Hant":"閩南語","zh-Hans":"闽南语","en":"Southern Min","ja":"閩南語","ko":"민난어","vi":"Tiếng Mân Nam"}',
      '{"zh-Hant":"記錄閩南語詞的方言字。","zh-Hans":"记录闽南语词的方言字。","en":"Dialect characters recording Southern Min (Minnan) words.","ja":"閩南語の語を記録する方言字。","ko":"민남어 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ tiếng Mân Nam."}'
    ),
    (
      'hakka',
      '{"zh-Hant":"客家語","zh-Hans":"客家语","en":"Hakka","ja":"客家語","ko":"하카어","vi":"Tiếng Khách Gia"}',
      '{"zh-Hant":"記錄客家語詞的方言字。","zh-Hans":"记录客家语词的方言字。","en":"Dialect characters recording Hakka words.","ja":"客家語の語を記録する方言字。","ko":"객가어 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ tiếng Khách Gia."}'
    ),
    (
      'mandarin',
      '{"zh-Hant":"官話","zh-Hans":"官话","en":"Mandarin","ja":"官話","ko":"관화","vi":"Tiếng Quan thoại"}',
      '{"zh-Hant":"記錄官話方言詞的方言字。","zh-Hans":"记录官话方言词的方言字。","en":"Dialect characters recording Mandarin dialect words.","ja":"官話方言の語を記録する方言字。","ko":"관화 방언 어휘를 기록하는 방언자.","vi":"Chữ phương ngôn ghi từ ngữ phương ngôn Quan thoại."}'
    ),
    (
      'kokuji',
      '{"zh-Hant":"日本國字","zh-Hans":"日本国字","en":"Japanese-created characters","ja":"日本国字","ko":"일본 국자","vi":"Quốc tự Nhật Bản"}',
      '{"zh-Hant":"日本自造的漢字。","zh-Hans":"日本自造的汉字。","en":"Han characters coined in Japan (kokuji).","ja":"日本で独自に造られた漢字。","ko":"일본에서 자체적으로 만든 한자.","vi":"Chữ Hán do Nhật Bản tự tạo."}'
    ),
    (
      'kokuji-kr',
      '{"zh-Hant":"朝鮮國字","zh-Hans":"朝鲜国字","en":"Korean-created characters","ja":"朝鮮国字","ko":"한국 국자","vi":"Quốc tự Triều Tiên"}',
      '{"zh-Hant":"朝鮮半島自造的漢字。","zh-Hans":"朝鲜半岛自造的汉字。","en":"Han characters coined in the Korean peninsula (gukja).","ja":"朝鮮半島で独自に造られた漢字。","ko":"한반도에서 자체적으로 만든 한자.","vi":"Chữ Hán do bán đảo Triều Tiên tự tạo."}'
    ),
    (
      'abbreviation',
      '{"zh-Hant":"略字・簡化字","zh-Hans":"略字与简化字","en":"Abbreviated and simplified characters","ja":"略字・簡化字","ko":"약자·간화자","vi":"Chữ viết tắt và giản hóa"}',
      '{"zh-Hant":"筆畫比通行字形簡省的字，包括各地的略字與官方簡化字。","zh-Hans":"笔画比通行字形简省的字，包括各地的略字与官方简化字。","en":"Characters with fewer strokes than standard forms, including regional abbreviated forms and official simplified characters.","ja":"通行字体より画数が簡略化された字。各地の略字や公式の簡化字を含む。","ko":"통용 자형보다 획수를 줄인 글자로, 각지의 약자와 공식 간화자를 포함한다.","vi":"Chữ có số nét giản lược hơn tự hình thông dụng, bao gồm chữ viết tắt ở các địa phương và chữ giản hóa chính thức."}'
    ),
    (
      'shinjitai',
      '{"zh-Hant":"日本新字體","zh-Hans":"日本新字体","en":"Japanese shinjitai","ja":"日本新字体","ko":"일본 신자체","vi":"Tân tự thể Nhật Bản"}',
      '{"zh-Hant":"日本官方採用的新字體。","zh-Hans":"日本官方采用的新字体。","en":"Official Japanese shinjitai simplified character forms.","ja":"日本で公式に採用された新字体。","ko":"일본에서 공식적으로 채택한 신자체.","vi":"Tân tự thể được sử dụng chính thức tại Nhật Bản."}'
    ),
    (
      'shinjitai-extended',
      '{"zh-Hant":"日本擴張新字體","zh-Hans":"日本扩张新字体","en":"Extended shinjitai","ja":"拡張新字体","ko":"확장 신자체","vi":"Tân tự thể mở rộng"}',
      '{"zh-Hant":"把日本新字體的簡化方式類推到表外字而成的字形。","zh-Hans":"把日本新字体的简化方式类推到表外字而成的字形。","en":"Extended shinjitai forms created by applying Japanese shinjitai simplifications by analogy to hyōgai (non-Jōyō) kanji.","ja":"日本の新字体の簡略化方式を表外字に類推適用した字体。","ko":"일본 신자체의 간략화 방식을 표외자에 유추 적용하여 만든 자형.","vi":"Tự hình tạo ra bằng cách suy rộng phương thức giản lược của tân tự thể Nhật Bản sang chữ biểu ngoại."}'
    ),
    (
      'simplified-cn',
      '{"zh-Hant":"大陸簡體字","zh-Hans":"大陆简体字","en":"Mainland Chinese simplified characters","ja":"中国大陸の簡体字","ko":"중국 대륙 간체자","vi":"Chữ giản thể Trung Quốc đại lục"}',
      '{"zh-Hant":"中國大陸規範所收，或依其簡化方式類推而成的簡化字。","zh-Hans":"中国大陆规范所收，或依其简化方式类推而成的简化字。","en":"Simplified characters included in mainland Chinese standards or derived by analogy from their simplification rules.","ja":"中国大陸の規範に収められた簡化字、またはその簡化方式を類推適用して作られた字。","ko":"중국 대륙의 규범에 수록되었거나 그 간화 방식을 유추 적용해 만든 간화자.","vi":"Chữ giản hóa nằm trong quy phạm của Trung Quốc đại lục hoặc được suy rộng theo phương thức giản hóa đó."}'
    ),
    (
      'simplified-cn-2',
      '{"zh-Hant":"大陸二簡字","zh-Hans":"大陆二简字","en":"Second-round simplified characters","ja":"二簡字","ko":"이간자","vi":"Chữ giản thể lần hai"}',
      '{"zh-Hant":"1977年《第二次漢字簡化方案（草案）》所收的簡化字。","zh-Hans":"1977年《第二次汉字简化方案（草案）》所收的简化字。","en":"Simplified characters from the 1977 Draft Second Scheme for Simplifying Chinese Characters (《第二次漢字簡化方案（草案）》).","ja":"1977年の『第二次漢字簡化方案（草案）』に収められた簡化字。","ko":"1977년 《제2차 한자 간화 방안(초안)》에 수록된 간화자.","vi":"Chữ giản hóa trong Phương án giản hóa chữ Hán lần thứ hai (dự thảo) năm 1977."}'
    ),
    (
      'yakja',
      '{"zh-Hant":"韓國略字","zh-Hans":"韩国略字","en":"Korean abbreviated characters","ja":"韓国略字","ko":"한국 약자","vi":"Chữ viết tắt Hàn Quốc"}',
      '{"zh-Hant":"韓國通行的漢字略字。","zh-Hans":"韩国通行的汉字略字。","en":"Abbreviated Han characters (yakja) in common use in Korea.","ja":"韓国で通行する漢字の略字。","ko":"한국에서 통용되는 한자 약자.","vi":"Chữ Hán viết tắt (yakja) thông dụng tại Hàn Quốc."}'
    ),
    (
      'ryakuji',
      '{"zh-Hant":"日本俗略字","zh-Hans":"日本俗略字","en":"Japanese abbreviated characters","ja":"日本俗略字","ko":"일본 속약자","vi":"Chữ viết tắt thông tục Nhật Bản"}',
      '{"zh-Hant":"日本手寫或民間通行、不屬官方規範的略字。","zh-Hans":"日本手写或民间通行、不属官方规范的略字。","en":"Unofficial abbreviated Han characters (ryakuji) used in handwriting or popular usage in Japan.","ja":"日本の手書きや民間で通行する、公的規範に属さない略字。","ko":"일본의 필기나 민간에서 통용되지만 공식 규범에 속하지 않는 약자.","vi":"Chữ viết tắt (ryakuji) thông dụng trong viết tay hoặc dân gian Nhật Bản, không thuộc quy phạm chính thức."}'
    ),
    (
      'ゲバ字',
      '{"zh-Hant":"ゲバ字","zh-Hans":"ゲバ字","en":"Geba-ji","ja":"ゲバ字","ko":"게바지","vi":"Geba-ji"}',
      '{"zh-Hant":"日本學生運動海報與傳單中常見的急就略字與變體字（ゲバ字）。","zh-Hans":"日本学生运动海报与传单中常见的急就略字与变体字（ゲバ字）。","en":"Stylized abbreviated and variant kanji forms (geba-ji) used on Japanese student-movement posters and handbills.","ja":"日本の学生運動の立て看板やビラに多く見られる略字・異体字（ゲバ字）。","ko":"일본 학생 운동의 대자보와 전단에 자주 쓰인 약자·이체자(게바지).","vi":"Chữ viết tắt và dị thể (geba-ji) thường thấy trên áp phích và truyền đơn phong trào sinh viên Nhật Bản."}'
    ),
    (
      'music',
      '{"zh-Hant":"樂譜","zh-Hans":"乐谱","en":"Musical notation","ja":"楽譜","ko":"악보","vi":"Ký âm"}',
      '{"zh-Hant":"樂譜或戲曲記譜中使用的字。","zh-Hans":"乐谱或戏曲记谱中使用的字。","en":"Characters used in musical scores or theatrical music notation.","ja":"楽譜や戯曲の記譜に用いられる字。","ko":"악보나 희곡 기보에 쓰이는 글자.","vi":"Chữ dùng trong nhạc phổ hoặc ký phổ hí khúc."}'
    ),
    (
      'medicine',
      '{"zh-Hant":"醫藥","zh-Hans":"医药","en":"Medicine","ja":"医薬","ko":"의약","vi":"Y dược"}',
      '{"zh-Hant":"醫藥名詞或藥方中使用的字。","zh-Hans":"医药名词或药方中使用的字。","en":"Characters used in medical and pharmaceutical terms or prescriptions.","ja":"医薬用語や処方に用いられる字。","ko":"의약 용어나 처방에 쓰이는 글자.","vi":"Chữ dùng trong thuật ngữ y dược hoặc đơn thuốc."}'
    ),
    (
      'chemistry',
      '{"zh-Hant":"化學","zh-Hans":"化学","en":"Chemistry","ja":"化学","ko":"화학","vi":"Hóa học"}',
      '{"zh-Hant":"表示化學元素、化合物等化學名詞的字。","zh-Hans":"表示化学元素、化合物等化学名词的字。","en":"Characters representing chemical elements, compounds, and other chemical terms.","ja":"化学元素や化合物などの化学用語を表す字。","ko":"화학 원소, 화합물 등 화학 용어를 나타내는 글자.","vi":"Chữ biểu thị nguyên tố hóa học, hợp chất và các thuật ngữ hóa học khác."}'
    ),
    (
      'metrology',
      '{"zh-Hant":"度量衡","zh-Hans":"度量衡","en":"Weights and measures","ja":"度量衡","ko":"도량형","vi":"Đo lường"}',
      '{"zh-Hant":"表示度量衡單位的字。","zh-Hans":"表示度量衡单位的字。","en":"Characters representing units of weights and measures.","ja":"度量衡の単位を表す字。","ko":"도량형 단위를 나타내는 글자.","vi":"Chữ biểu thị đơn vị đo lường."}'
    ),
    (
      'taoism',
      '{"zh-Hant":"道教","zh-Hans":"道教","en":"Daoism","ja":"道教","ko":"도교","vi":"Đạo giáo"}',
      '{"zh-Hant":"道教符籙、經典中使用的字。","zh-Hans":"道教符箓、经典中使用的字。","en":"Characters used in Daoist talismans (fulu) and scriptures.","ja":"道教の符籙や経典で用いられる字。","ko":"도교의 부록(符籙)과 경전에서 쓰이는 글자.","vi":"Chữ dùng trong phù lục và kinh điển Đạo giáo."}'
    ),
    (
      'buddhism',
      '{"zh-Hant":"佛教","zh-Hans":"佛教","en":"Buddhism","ja":"仏教","ko":"불교","vi":"Phật giáo"}',
      '{"zh-Hant":"佛經音譯或佛教文獻中的字。","zh-Hans":"佛经音译或佛教文献中的字。","en":"Characters used in Buddhist scripture transliterations or Buddhist texts.","ja":"仏典の音訳や仏教文献に現れる字。","ko":"불경의 음역이나 불교 문헌에 쓰이는 글자.","vi":"Chữ dùng trong phiên âm kinh Phật hoặc văn hiến Phật giáo."}'
    ),
    (
      'qieshen',
      '{"zh-Hant":"切身","zh-Hans":"切身","en":"Fanqie compounds","ja":"切身","ko":"절신","vi":"Thiết thân"}',
      '{"zh-Hant":"把反切上下字合成一字以示讀音的切身字。","zh-Hans":"把反切上下字合成一字以示读音的切身字。","en":"Qieshen characters formed by combining the upper and lower fanqie spellers into a single character to indicate pronunciation.","ja":"反切の上字と下字を一字に合成して読音を示す切身字。","ko":"반절의 상자와 하자를 한 글자로 합쳐 독음을 나타내는 절신자(切身字).","vi":"Chữ thiết thân ghép thượng tự và hạ tự của phép phiên thiết thành một chữ để biểu thị âm đọc."}'
    ),
    (
      'transliteration',
      '{"zh-Hant":"音譯","zh-Hans":"音译","en":"Transliteration","ja":"音訳","ko":"음역","vi":"Phiên âm"}',
      '{"zh-Hant":"為音譯外語詞而造或使用的字。","zh-Hans":"为音译外语词而造或使用的字。","en":"Characters coined or used to transliterate foreign words.","ja":"外国語の音訳のために造られ、または用いられる字。","ko":"외국어 어휘를 음역하기 위해 만들거나 사용하는 글자.","vi":"Chữ được tạo ra hoặc sử dụng để phiên âm từ ngoại lai."}'
    ),
    (
      'names',
      '{"zh-Hant":"人名","zh-Hans":"人名","en":"Personal names","ja":"人名","ko":"인명","vi":"Tên người"}',
      '{"zh-Hant":"用於人名的字。","zh-Hans":"用于人名的字。","en":"Characters used in personal names.","ja":"人名に用いられる字。","ko":"인명에 쓰이는 글자.","vi":"Chữ dùng trong tên người."}'
    ),
    (
      'places',
      '{"zh-Hant":"地名","zh-Hans":"地名","en":"Place names","ja":"地名","ko":"지명","vi":"Địa danh"}',
      '{"zh-Hant":"用於地名的字。","zh-Hans":"用于地名的字。","en":"Characters used in place names.","ja":"地名に用いられる字。","ko":"지명에 쓰이는 글자.","vi":"Chữ dùng trong địa danh."}'
    ),
    (
      'flora-fauna',
      '{"zh-Hant":"動植物","zh-Hans":"动植物","en":"Flora and fauna","ja":"動植物","ko":"동식물","vi":"Động thực vật"}',
      '{"zh-Hant":"用於動植物名稱的字。","zh-Hans":"用于动植物名称的字。","en":"Characters used in names of animals and plants.","ja":"動植物の名前に用いられる字。","ko":"동식물 이름에 쓰이는 글자.","vi":"Chữ dùng trong tên động thực vật."}'
    ),
    (
      '日本',
      '{"zh-Hant":"日本","zh-Hans":"日本","en":"Japan","ja":"日本","ko":"일본","vi":"Nhật Bản"}',
      '{"zh-Hant":"在日本使用或造出的字。","zh-Hans":"在日本使用或造出的字。","en":"Characters used or coined in Japan.","ja":"日本で使用または造字された字。","ko":"일본에서 사용되거나 만들어진 글자.","vi":"Chữ được dùng hoặc tạo ra tại Nhật Bản."}'
    ),
    (
      '大陸',
      '{"zh-Hant":"大陸","zh-Hans":"大陆","en":"Mainland China","ja":"中国大陸","ko":"중국 대륙","vi":"Trung Quốc đại lục"}',
      '{"zh-Hant":"在中國大陸使用或造出的字。","zh-Hans":"在中国大陆使用或造出的字。","en":"Characters used or coined in mainland China.","ja":"中国大陸で使用または造字された字。","ko":"중국 대륙에서 사용되거나 만들어진 글자.","vi":"Chữ được dùng hoặc tạo ra tại Trung Quốc đại lục."}'
    ),
    (
      '臺灣',
      '{"zh-Hant":"臺灣","zh-Hans":"台湾","en":"Taiwan","ja":"台湾","ko":"대만","vi":"Đài Loan"}',
      '{"zh-Hant":"在臺灣使用或造出的字。","zh-Hans":"在台湾使用或造出的字。","en":"Characters used or coined in Taiwan.","ja":"台湾で使用または造字された字。","ko":"대만에서 사용되거나 만들어진 글자.","vi":"Chữ được dùng hoặc tạo ra tại Đài Loan."}'
    ),
    (
      '韓國',
      '{"zh-Hant":"韓國・朝鮮","zh-Hans":"韩国","en":"Korea","ja":"韓国","ko":"한국","vi":"Hàn Quốc"}',
      '{"zh-Hant":"在朝鮮半島使用或造出的字。","zh-Hans":"在朝鲜半岛使用或造出的字。","en":"Characters used or coined in the Korean peninsula.","ja":"朝鮮半島で使用または造字された字。","ko":"한반도에서 사용되거나 만들어진 글자.","vi":"Chữ được dùng hoặc tạo ra tại bán đảo Triều Tiên."}'
    ),
    (
      '越南',
      '{"zh-Hant":"越南","zh-Hans":"越南","en":"Vietnam","ja":"ベトナム","ko":"베트남","vi":"Việt Nam"}',
      '{"zh-Hant":"在越南使用或造出的字。","zh-Hans":"在越南使用或造出的字。","en":"Characters used or coined in Vietnam.","ja":"ベトナムで使用または造字された字。","ko":"베트남에서 사용되거나 만들어진 글자.","vi":"Chữ được dùng hoặc tạo ra tại Việt Nam."}'
    )
)
UPDATE tags
SET
  names = json_patch((SELECT default_names FROM i18n WHERE tag_name = tags.name), tags.names),
  notes = json_patch((SELECT default_notes FROM i18n WHERE tag_name = tags.name), tags.notes),
  rev = rev + 1
WHERE name IN (SELECT tag_name FROM i18n)
  AND (
    json_patch((SELECT default_names FROM i18n WHERE tag_name = tags.name), tags.names) != tags.names
    OR json_patch((SELECT default_notes FROM i18n WHERE tag_name = tags.name), tags.notes) != tags.notes
  );
