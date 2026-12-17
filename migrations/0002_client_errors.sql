-- İstemci JS hataları (server/errorReport.js). Gün + aynı hata tek satır; 30 günden eskisi silinir.
CREATE TABLE IF NOT EXISTS client_errors (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  source TEXT NOT NULL,
  line INTEGER NOT NULL,
  col INTEGER NOT NULL,
  stack TEXT NOT NULL,
  version TEXT NOT NULL,
  runtime TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (day, kind, message, source, line, version, runtime)
);
