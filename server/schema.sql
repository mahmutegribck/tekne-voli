-- PostgreSQL tabloları. Sunucu açılırken çalışır; var olan tabloya dokunmaz.

-- auth_id: oyuncunun giriş kimliği. Misafirde 'guest:' + tarayıcıdaki anahtarın SHA-256 özeti, hesapta 'account:' + kullanıcı adı.
CREATE TABLE IF NOT EXISTS players (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_id text NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now()
);

-- Hesapların parolası (scrypt, tuz:özet) ve hesaba giriş yapmış tarayıcılar. player_logins.auth_id tarayıcının misafir kimliğidir.
CREATE TABLE IF NOT EXISTS player_accounts (
    player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS player_logins (
    auth_id text PRIMARY KEY,
    player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE
);

-- Oyuncunun oyuna girdiği günler (Türkiye saati); geri dönüş oranı bundan hesaplanır, bkz. docs/dagitim.md.
CREATE TABLE IF NOT EXISTS player_visits (
    player_id uuid NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    day date NOT NULL,
    PRIMARY KEY (player_id, day)
);

-- Tek oyunculuda ve bütün odalarda ortak ilerleme. state: shared/player-rules.js içindeki initialState.
-- version her yazmada artar; eskisini bilen ikinci bir sunucu yeni kaydın üzerine yazamaz.
CREATE TABLE IF NOT EXISTS player_progress (
    player_id uuid PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    state jsonb NOT NULL,
    version bigint NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Ortak odalar. state: sürülerin yeri ve stoku; tekneler ve balık hareketi yalnızca bellektedir.
CREATE TABLE IF NOT EXISTS rooms (
    code char(6) PRIMARY KEY,
    state jsonb NOT NULL,
    active_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rooms_active_at ON rooms (active_at);
