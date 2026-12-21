-- Full-text search index over every live record's text: description, claims, sources, mentions/notes/quotes,
-- and visible comments. CJK and non-Latin/Cyrillic/Hangul/digit characters are space-separated at index and
-- query time so unicode61 matches single characters, multi-character CJK phrases, and Latin/Hangul/Cyrillic prefixes.
-- CJK stroke code points (U+31C0–U+31E5) are listed as tokenchars so strokes remain searchable in prose too.
CREATE VIRTUAL TABLE entry_fts USING fts5(
  description,
  claims,
  sources,
  mentions,
  comments,
  tokenize="unicode61 remove_diacritics 2 tokenchars '㇀㇁㇂㇃㇄㇅㇆㇇㇈㇉㇊㇋㇌㇍㇎㇏㇐㇑㇒㇓㇔㇕㇖㇗㇘㇙㇚㇛㇜㇝㇞㇟㇠㇡㇢㇣㇤㇥'"
);
