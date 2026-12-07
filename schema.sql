-- 배포 때 BAZE 가 이 파일을 D1 에 적용한다. 바꿀 때는 기존 표를 지우지 말고 더하기만 한다.
CREATE TABLE IF NOT EXISTS rate_limit (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);

-- 소유자가 /admin 에서 바꾸는 값(src/content.ts 의 settings). value 는 JSON. 없으면 content.ts 의 기본값.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);

-- _base 의 /admin 견본이 쓰는 문의 표. 새 템플릿은 자기 표로 바꾸거나 지운다(아직 배포 전일 때만).
CREATE TABLE IF NOT EXISTS inquiry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  assignee TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

-- 구독 목록. owner 는 회사용으로 열었을 때 x-baze-user, 아니면 브라우저마다 만든 익명 id.
CREATE TABLE IF NOT EXISTS subscription (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '기타',
  price INTEGER NOT NULL,
  cycle TEXT NOT NULL DEFAULT 'monthly',   -- monthly | yearly | trial
  start_date TEXT NOT NULL,
  end_date TEXT,                           -- 무료체험 만료일 / 해지 예정일
  next_date TEXT,                          -- 직접 적은 다음 결제일 (비우면 자동 계산)
  paid_count INTEGER,                      -- 직접 적은 지금까지 결제 횟수 (비우면 자동 계산)
  share_count INTEGER NOT NULL DEFAULT 1,  -- N빵 인원(본인 포함)
  share_role TEXT NOT NULL DEFAULT 'member', -- leader(결제자) | member(송금자)
  rating INTEGER NOT NULL DEFAULT 3,
  cancel_url TEXT NOT NULL DEFAULT '',
  memo TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_subscription_owner ON subscription(owner);
