-- Retriever Essentials Impact Dashboard schema (MySQL 8 / MariaDB 10.6+)
-- All data loaded by the seed script is synthetic. No real UMBC records.

CREATE TABLE IF NOT EXISTS offices (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  code        VARCHAR(40)  NOT NULL UNIQUE,
  name        VARCHAR(120) NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(120) NOT NULL,
  email          VARCHAR(190) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NULL,
  role           ENUM('User','Viewer','Leadership','Administrator') NOT NULL DEFAULT 'Viewer',
  status         ENUM('active','suspended') NOT NULL DEFAULT 'active',
  auth_provider  ENUM('local','myumbc') NOT NULL DEFAULT 'local',
  office_id      INT NULL,
  preferences    JSON NULL,
  last_login_at  DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_users_office FOREIGN KEY (office_id) REFERENCES offices(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  CHAR(64) PRIMARY KEY,
  user_id     INT NOT NULL,
  expires_at  DATETIME NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sessions_user (user_id),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS uploads (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  user_id            INT NULL,
  office_id          INT NOT NULL,
  dataset_type       VARCHAR(40)  NOT NULL,
  original_filename  VARCHAR(255) NOT NULL,
  file_size          INT NOT NULL,
  period_start       DATE NULL,
  period_end         DATE NULL,
  notes              VARCHAR(500) NULL,
  status             ENUM('processed','failed') NOT NULL,
  rows_added         INT NOT NULL DEFAULT 0,
  rows_skipped       INT NOT NULL DEFAULT 0,
  error_message      VARCHAR(1000) NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_uploads_user   FOREIGN KEY (user_id)   REFERENCES users(id)   ON DELETE SET NULL,
  CONSTRAINT fk_uploads_office FOREIGN KEY (office_id) REFERENCES offices(id)
);

CREATE TABLE IF NOT EXISTS service_requests (
  request_id            VARCHAR(40)  PRIMARY KEY,
  synthetic_student_id  VARCHAR(40)  NOT NULL,
  service_date          DATE         NOT NULL,
  service_category      VARCHAR(100) NOT NULL,
  service_type          VARCHAR(100) NOT NULL,
  request_channel       VARCHAR(50)  NULL,
  referral_source       VARCHAR(100) NULL,
  urgency               VARCHAR(30)  NOT NULL,
  status                VARCHAR(30)  NOT NULL,
  outcome               VARCHAR(100) NULL,
  repeat_user           TINYINT(1)   NULL,
  days_to_resolution    INT          NULL,
  follow_up_required    TINYINT(1)   NULL,
  office_id             INT          NULL,
  upload_id             INT          NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_requests_date (service_date),
  CONSTRAINT fk_requests_office FOREIGN KEY (office_id) REFERENCES offices(id) ON DELETE SET NULL,
  CONSTRAINT fk_requests_upload FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL
);

-- PantrySoft check-ins (Retriever Essentials dashboard)
CREATE TABLE IF NOT EXISTS pantry_visits (
  id                   INT AUTO_INCREMENT PRIMARY KEY,
  visit_date           DATE         NOT NULL,
  patron_category      VARCHAR(60)  NOT NULL,
  synthetic_patron_id  VARCHAR(40)  NULL,
  items_taken          INT          NOT NULL,
  weight_lbs           DECIMAL(8,2) NOT NULL,
  upload_id            INT          NULL,
  INDEX idx_visits_date (visit_date),
  CONSTRAINT fk_visits_upload FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL
);

-- Food collected (donations, drives, purchases)
CREATE TABLE IF NOT EXISTS food_donations (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  donation_date  DATE          NOT NULL,
  source         VARCHAR(100)  NOT NULL,
  weight_lbs     DECIMAL(10,2) NOT NULL,
  upload_id      INT           NULL,
  INDEX idx_donations_date (donation_date),
  CONSTRAINT fk_donations_upload FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL
);

-- Division events (Overview dashboard)
CREATE TABLE IF NOT EXISTS events (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  event_name  VARCHAR(150) NOT NULL,
  office_id   INT          NOT NULL,
  event_date  DATE         NOT NULL,
  attendance  INT          NOT NULL,
  capacity    INT          NULL,
  upload_id   INT          NULL,
  INDEX idx_events_date (event_date),
  CONSTRAINT fk_events_office FOREIGN KEY (office_id) REFERENCES offices(id),
  CONSTRAINT fk_events_upload FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL
);

-- Enrollment headcount by term (Overview dashboard)
CREATE TABLE IF NOT EXISTS enrollment (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  term        VARCHAR(20) NOT NULL,          -- e.g. "Fall 2026"
  term_start  DATE        NOT NULL,
  level       ENUM('undergraduate','graduate') NOT NULL,
  class_year  VARCHAR(30) NOT NULL,          -- First-year, Sophomore, Junior, Senior, Graduate
  headcount   INT         NOT NULL,
  upload_id   INT         NULL,
  UNIQUE KEY uq_enrollment (term, level, class_year),
  CONSTRAINT fk_enrollment_upload FOREIGN KEY (upload_id) REFERENCES uploads(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS reports (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NULL,
  dashboard   VARCHAR(40) NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  format      VARCHAR(10) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reports_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NULL,
  topic       VARCHAR(60)   NOT NULL,
  message     VARCHAR(2000) NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_contact_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
