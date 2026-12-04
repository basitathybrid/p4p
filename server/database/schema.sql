-- Run once against your p4p_db database to create the tables backing the signup flow.

CREATE TABLE IF NOT EXISTS signup_sessions (
  phone            VARCHAR(20) PRIMARY KEY,
  profile_id       VARCHAR(64) NOT NULL,
  name             VARCHAR(255) NOT NULL,
  email            VARCHAR(255) NOT NULL,
  player_mobile_id VARCHAR(64) DEFAULT '',
  player_id       BIGINT UNSIGNED NULL,
  facebook         VARCHAR(255) DEFAULT '',
  instagram        VARCHAR(255) DEFAULT '',
  telegram         VARCHAR(255) DEFAULT '',
  password_hash    VARCHAR(255) NOT NULL,
  otp_code         VARCHAR(6) NOT NULL,
  otp_created_at   DATETIME NOT NULL,
  attempts         INT NOT NULL DEFAULT 0,
  locked_until     DATETIME NULL,
  status           ENUM('otp_pending', 'verified', 'locked') NOT NULL DEFAULT 'otp_pending',
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS applications (
  phone            VARCHAR(20) PRIMARY KEY,
  profile_id       VARCHAR(64) NOT NULL,
  name             VARCHAR(255) NOT NULL,
  email            VARCHAR(255) NOT NULL,
  player_mobile_id VARCHAR(64) DEFAULT '',
  player_id       BIGINT UNSIGNED NULL,
  facebook         VARCHAR(255) DEFAULT '',
  instagram        VARCHAR(255) DEFAULT '',
  telegram         VARCHAR(255) DEFAULT '',
  status           ENUM('pending_review', 'approved', 'rejected') NOT NULL DEFAULT 'pending_review',
  submitted_at     DATETIME NOT NULL,
  reviewed_at      DATETIME NULL,
  review_decision  ENUM('approved', 'rejected') NULL,
  review_reviewer  VARCHAR(255) NULL,
  INDEX idx_applications_status (status)
);

SET @signup_player_id_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'signup_sessions' AND column_name = 'player_id'
);
SET @signup_player_id_sql = IF(@signup_player_id_exists = 0,
  'ALTER TABLE signup_sessions ADD COLUMN player_id BIGINT UNSIGNED NULL AFTER player_mobile_id',
  'SELECT 1'
);
PREPARE signup_player_id_stmt FROM @signup_player_id_sql;
EXECUTE signup_player_id_stmt;
DEALLOCATE PREPARE signup_player_id_stmt;

SET @application_player_id_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'player_id'
);
SET @application_player_id_sql = IF(@application_player_id_exists = 0,
  'ALTER TABLE applications ADD COLUMN player_id BIGINT UNSIGNED NULL AFTER player_mobile_id',
  'SELECT 1'
);
PREPARE application_player_id_stmt FROM @application_player_id_sql;
EXECUTE application_player_id_stmt;
DEALLOCATE PREPARE application_player_id_stmt;

-- Account credentials for phone+password login (P1-FR-014). Created once OTP verification succeeds.
CREATE TABLE IF NOT EXISTS customers (
  phone         VARCHAR(20) PRIMARY KEY,
  password_hash VARCHAR(255) NOT NULL,
  profile_image_key VARCHAR(512) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_application FOREIGN KEY (phone) REFERENCES applications(phone)
);

CREATE TABLE IF NOT EXISTS transactions (
  transaction_id       VARCHAR(255) PRIMARY KEY,
  phone                VARCHAR(20) NOT NULL,
  transaction_type     ENUM('buy', 'send', 'receive', 'sell') NOT NULL,
  transaction_datetime DATETIME NOT NULL,
  transaction_amount   DECIMAL(18, 2) NOT NULL,
  transaction_amount_sats DECIMAL(20, 0) NULL,
  transaction_status   VARCHAR(50) NOT NULL,
  transaction_system   VARCHAR(255) NULL,
  gr_name              VARCHAR(255) NULL,
  imported_at           DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_transactions_phone_date (phone, transaction_datetime),
  CONSTRAINT fk_transactions_application FOREIGN KEY (phone) REFERENCES applications(phone)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id    BIGINT UNSIGNED NULL,
  actor_name  VARCHAR(255) NOT NULL,
  actor_role  VARCHAR(32) NOT NULL,
  action      VARCHAR(64) NOT NULL,
  target_type VARCHAR(64) NOT NULL,
  target_id   VARCHAR(255) NULL,
  details     JSON NULL,
  event_key   VARCHAR(64) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_audit_logs_event_key (event_key),
  INDEX idx_audit_logs_created_at (created_at),
  INDEX idx_audit_logs_actor (actor_role, actor_id),
  INDEX idx_audit_logs_action (action),
  INDEX idx_audit_logs_target (target_type, target_id)
);

CREATE TABLE IF NOT EXISTS customer_usage (
  phone                       VARCHAR(20) PRIMARY KEY,
  lifetime_transaction_volume DECIMAL(18, 2) NOT NULL DEFAULT 0,
  transaction_count           BIGINT UNSIGNED NOT NULL DEFAULT 0,
  last_activity_at            DATETIME NULL,
  buy_total                   DECIMAL(18, 2) NOT NULL DEFAULT 0,
  send_total                  DECIMAL(18, 2) NOT NULL DEFAULT 0,
  receive_total               DECIMAL(18, 2) NOT NULL DEFAULT 0,
  sell_total                  DECIMAL(18, 2) NOT NULL DEFAULT 0,
  reward_tier                 ENUM('Bronze', 'Silver', 'Gold', 'Diamond') NOT NULL DEFAULT 'Bronze',
  tier_override               ENUM('Bronze', 'Silver', 'Gold', 'Diamond') NULL,
  tier_override_by            VARCHAR(255) NULL,
  updated_at                  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_customer_usage_application FOREIGN KEY (phone) REFERENCES applications(phone)
);

CREATE TABLE IF NOT EXISTS tier_thresholds (
  tier_name       ENUM('Bronze', 'Silver', 'Gold', 'Diamond') PRIMARY KEY,
  minimum_volume  DECIMAL(18, 2) NOT NULL
);

INSERT INTO tier_thresholds (tier_name, minimum_volume) VALUES
  ('Bronze', 0), ('Silver', 5000), ('Gold', 10000), ('Diamond', 15000)
ON DUPLICATE KEY UPDATE tier_name = VALUES(tier_name);

SET @tier_override_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name = 'tier_override'
);
SET @tier_override_sql = IF(@tier_override_exists = 0,
  "ALTER TABLE customer_usage ADD COLUMN tier_override ENUM('Bronze', 'Silver', 'Gold', 'Diamond') NULL AFTER reward_tier",
  'SELECT 1'
);
PREPARE tier_override_stmt FROM @tier_override_sql;
EXECUTE tier_override_stmt;
DEALLOCATE PREPARE tier_override_stmt;

SET @tier_override_by_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name = 'tier_override_by'
);
SET @tier_override_by_sql = IF(@tier_override_by_exists = 0,
  'ALTER TABLE customer_usage ADD COLUMN tier_override_by VARCHAR(255) NULL AFTER tier_override',
  'SELECT 1'
);
PREPARE tier_override_by_stmt FROM @tier_override_by_sql;
EXECUTE tier_override_by_stmt;
DEALLOCATE PREPARE tier_override_by_stmt;

CREATE TABLE IF NOT EXISTS supervisors (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(255) NOT NULL,
  username      VARCHAR(100) NOT NULL UNIQUE,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(50) NOT NULL DEFAULT 'supervisor',
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  profile_image_key VARCHAR(512) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

SET @supervisor_profile_image_key_exists = (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'supervisors' AND column_name = 'profile_image_key'
);
SET @supervisor_profile_image_key_sql = IF(@supervisor_profile_image_key_exists = 0,
  'ALTER TABLE supervisors ADD COLUMN profile_image_key VARCHAR(512) NULL AFTER is_active',
  'SELECT 1'
);
PREPARE supervisor_profile_image_key_stmt FROM @supervisor_profile_image_key_sql;
EXECUTE supervisor_profile_image_key_stmt;
DEALLOCATE PREPARE supervisor_profile_image_key_stmt;

INSERT INTO supervisors (full_name, username, email, password_hash, role, is_active)
VALUES (
  'Maria Rodriguez',
  'maria.rodriguez',
  'supervisor@payfe.com',
  '$2b$10$yF5dDiBRQDa7N2qLPC9y.uyXWpIbOU4klzbY53mT.0y4mI4wekD3C',
  'supervisor',
  1
)
ON DUPLICATE KEY UPDATE
  full_name = VALUES(full_name),
  password_hash = VALUES(password_hash),
  role = VALUES(role),
  is_active = VALUES(is_active);

CREATE TABLE IF NOT EXISTS basic_users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(255) NOT NULL,
  username      VARCHAR(100) NOT NULL UNIQUE,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(50) NOT NULL DEFAULT 'basic',
  is_active     TINYINT(1) NOT NULL DEFAULT 1,
  profile_image_key VARCHAR(512) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient_role    ENUM('customer', 'supervisor', 'basic') NOT NULL,
  recipient_id      VARCHAR(100) NOT NULL,
  title             VARCHAR(255) NOT NULL,
  message           VARCHAR(1000) NOT NULL,
  notification_type VARCHAR(32) NOT NULL DEFAULT 'info',
  event_key         VARCHAR(128) NULL,
  action_url        VARCHAR(512) NULL,
  metadata          JSON NULL,
  read_at           DATETIME NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_notifications_recipient_event (recipient_role, recipient_id, event_key),
  INDEX idx_notifications_recipient (recipient_role, recipient_id, read_at, created_at)
);

INSERT INTO basic_users (full_name, username, email, password_hash, role, is_active)
VALUES (
  'Jordan Lee',
  'jordan.lee',
  'basicuser@payfe.com',
  '$2b$10$yF5dDiBRQDa7N2qLPC9y.uyXWpIbOU4klzbY53mT.0y4mI4wekD3C',
  'basic',
  1
)
ON DUPLICATE KEY UPDATE
  full_name = VALUES(full_name),
  password_hash = VALUES(password_hash),
  role = VALUES(role),
  is_active = VALUES(is_active);
