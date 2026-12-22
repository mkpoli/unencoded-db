-- Seed the 美術字 (Decorative lettering) tag under 造字背景 (group 11, type form),
-- separate from 藝術項目用字 (art project characters).
INSERT OR IGNORE INTO tags(name, label, names, notes, type, group_id, position, rev)
SELECT
  '美術字',
  '美術字',
  '{"zh-Hant":"美術字","zh-Hans":"美术字","en":"Decorative lettering","ja":"デザイン文字","ko":"디자인 문자","vi":"Chữ mỹ thuật"}',
  '{"zh-Hant":"用於海報、招牌、標誌等平面設計的裝飾性字形。","zh-Hans":"用于海报、招牌、标志等平面设计的装饰性字形。","en":"Decorative or graphic-design character forms used on posters, signs, logos, and similar display media.","ja":"ポスター・看板・ロゴなどのグラフィックデザインに用いられる装飾的な字形。","ko":"포스터, 간판, 로고 등 그래픽 디자인에 쓰이는 장식적 자형.","vi":"Dạng chữ mang tính trang trí hoặc thiết kế đồ họa dùng trên áp phích, biển hiệu, biểu trưng."}',
  'form',
  (SELECT id FROM tag_groups WHERE id = 11 AND type = 'form' AND label = '造字背景'),
  COALESCE((SELECT MAX(position) + 1 FROM tags WHERE group_id = (SELECT id FROM tag_groups WHERE id = 11 AND type = 'form' AND label = '造字背景')), 0),
  0
WHERE NOT EXISTS (SELECT 1 FROM tags WHERE name IN ('美術字', '美术字') OR label IN ('美術字', '美术字'))
  AND NOT EXISTS (SELECT 1 FROM tag_aliases WHERE alias IN ('美術字', '美术字'));

INSERT OR IGNORE INTO tag_aliases(alias, tag)
SELECT alias, '美術字'
FROM (SELECT '設計用字' AS alias UNION ALL SELECT '设计用字')
WHERE EXISTS (SELECT 1 FROM tags WHERE name = '美術字' AND type = 'form' AND rev = 0)
  AND NOT EXISTS (SELECT 1 FROM tags WHERE name = alias OR label = alias);
