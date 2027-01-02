const fs = require('fs');
const path = require('path');
const db = require('../db');

const MIGRATIONS = [
  {
    id: '000_schema_bootstrap',
    async up(conn) {
      const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await conn.query(schema);
    },
  },
  {
    id: '001_tier_configuration_and_overrides',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS tier_thresholds (
          tier_name ENUM('Bronze', 'Silver', 'Gold', 'Diamond') PRIMARY KEY,
          minimum_volume DECIMAL(18, 2) NOT NULL
        )
      `);
      await conn.query(`
        INSERT INTO tier_thresholds (tier_name, minimum_volume) VALUES
          ('Bronze', 0), ('Silver', 5000), ('Gold', 10000), ('Diamond', 15000)
        ON DUPLICATE KEY UPDATE tier_name = tier_name
      `);

      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name = 'tier_override'`
      );
      if (!columns[0].count) {
        await conn.query("ALTER TABLE customer_usage ADD COLUMN tier_override ENUM('Bronze', 'Silver', 'Gold', 'Diamond') NULL AFTER reward_tier");
      }
    },
  },
  {
    id: '002_tier_override_supervisor_name',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name = 'tier_override_by'`
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE customer_usage ADD COLUMN tier_override_by VARCHAR(255) NULL AFTER tier_override');
      }
    },
  },
  {
    id: '003_restore_automatic_tiers_for_overrides',
    async up(conn) {
      await conn.query(`
        UPDATE customer_usage usage_row
        SET reward_tier = COALESCE((
          SELECT tier_name FROM tier_thresholds
          WHERE minimum_volume <= usage_row.lifetime_transaction_volume
          ORDER BY minimum_volume DESC
          LIMIT 1
        ), 'Bronze')
      `);
    },
  },
  {
    id: '004_customer_and_basic_profile_images',
    async up(conn) {
      for (const table of ['customers', 'basic_users']) {
        const [columns] = await conn.query(
          `SELECT COUNT(*) AS count FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = ? AND column_name = 'profile_image_key'`,
          [table],
        );
        if (!columns[0].count) {
          await conn.query(`ALTER TABLE ${table} ADD COLUMN profile_image_key VARCHAR(512) NULL`);
        }
      }
    },
  },
  {
    id: '005_internal_audit_logs',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          actor_id BIGINT UNSIGNED NULL,
          actor_name VARCHAR(255) NOT NULL,
          actor_role VARCHAR(32) NOT NULL,
          action VARCHAR(64) NOT NULL,
          target_type VARCHAR(64) NOT NULL,
          target_id VARCHAR(255) NULL,
          details JSON NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_audit_logs_created_at (created_at),
          INDEX idx_audit_logs_actor (actor_role, actor_id),
          INDEX idx_audit_logs_action (action),
          INDEX idx_audit_logs_target (target_type, target_id)
        )
      `);
    },
  },
  {
    id: '006_audit_view_event_idempotency',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'audit_logs' AND column_name = 'event_key'`
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE audit_logs ADD COLUMN event_key VARCHAR(64) NULL');
      }

      const [indexes] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'audit_logs' AND index_name = 'uq_audit_logs_event_key'`
      );
      if (!indexes[0].count) {
        await conn.query('CREATE UNIQUE INDEX uq_audit_logs_event_key ON audit_logs (event_key)');
      }
    },
  },
  {
    id: '007_post_approval_profile_edits',
    async up(conn) {
      await conn.query('DROP PROCEDURE IF EXISTS sp_update_application');
      await conn.query(`
        CREATE PROCEDURE sp_update_application(
          IN p_phone VARCHAR(20),
          IN p_name VARCHAR(255),
          IN p_email VARCHAR(255),
          IN p_player_mobile_id VARCHAR(64),
          IN p_player_id BIGINT UNSIGNED,
          IN p_facebook VARCHAR(255),
          IN p_instagram VARCHAR(255),
          IN p_telegram VARCHAR(255),
          OUT p_result_code VARCHAR(32)
        )
        BEGIN
          DECLARE v_status VARCHAR(20) DEFAULT NULL;

          SELECT status INTO v_status FROM applications WHERE phone = p_phone FOR UPDATE;

          IF v_status IS NULL THEN
            SET p_result_code = 'NOT_FOUND';
          ELSEIF v_status NOT IN ('pending_review', 'approved') THEN
            SET p_result_code = 'REVIEW_CLOSED';
          ELSE
            UPDATE applications
            SET name = p_name, email = p_email, player_mobile_id = p_player_mobile_id, player_id = p_player_id,
                facebook = p_facebook, instagram = p_instagram, telegram = p_telegram
            WHERE phone = p_phone;

            SET p_result_code = 'OK';
          END IF;
        END
      `);
    },
  },
  {
    id: '008_supervisor_profile_image',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'supervisors' AND column_name = 'profile_image_key'`
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE supervisors ADD COLUMN profile_image_key VARCHAR(512) NULL');
      }
    },
  },
  {
    id: '009_daily_missions',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS daily_missions (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          title VARCHAR(255) NOT NULL,
          description VARCHAR(500) NOT NULL,
          mission_type ENUM('Transaction Count', 'Login Streak') NOT NULL,
          target INT UNSIGNED NOT NULL,
          reward_points INT UNSIGNED NOT NULL,
          status ENUM('Active', 'Inactive') NOT NULL DEFAULT 'Active',
          icon VARCHAR(64) NOT NULL DEFAULT 'spark',
          tone VARCHAR(32) NOT NULL DEFAULT 'purple',
          created_by BIGINT UNSIGNED NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_daily_missions_status (status),
          INDEX idx_daily_missions_created_at (created_at)
        )
      `);

      const [rows] = await conn.query('SELECT COUNT(*) AS count FROM daily_missions');
      if (Number(rows[0]?.count) === 0) {
        await conn.query(`
          INSERT INTO daily_missions
            (title, description, mission_type, target, reward_points, status, icon, tone)
          VALUES
            ('Play 3 Games', 'Play any three eligible games today and earn bonus points.', 'Transaction Count', 3, 250, 'Active', 'gamepad', 'purple'),
            ('Keep Your Streak', 'Log in and play today to keep your daily streak alive.', 'Login Streak', 1, 100, 'Active', 'spark', 'gold'),
            ('Try Something New', 'Play a game you have not played this week.', 'Transaction Count', 1, 150, 'Inactive', 'gift', 'cyan')
        `);
      }
    },
  },
  {
    id: '010_customer_login_days',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS customer_login_days (
          phone VARCHAR(20) NOT NULL,
          activity_date DATE NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (phone, activity_date),
          CONSTRAINT fk_customer_login_days_customer
            FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE
        )
      `);
    },
  },
  {
    id: '011_customer_points_ledger',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS customer_points_ledger (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          phone VARCHAR(20) NOT NULL,
          mission_id BIGINT UNSIGNED NOT NULL,
          points INT UNSIGNED NOT NULL,
          activity_date DATE NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_customer_mission_award (phone, mission_id, activity_date),
          INDEX idx_customer_points_ledger_phone_date (phone, activity_date),
          CONSTRAINT fk_customer_points_ledger_customer
            FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
          CONSTRAINT fk_customer_points_ledger_mission
            FOREIGN KEY (mission_id) REFERENCES daily_missions(id)
        )
      `);
    },
  },
  {
    id: '012_mission_award_title',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_points_ledger' AND column_name = 'mission_title'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE customer_points_ledger ADD COLUMN mission_title VARCHAR(255) NULL');
      }
    },
  },
  {
    id: '013_notifications',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS notifications (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          recipient_role ENUM('customer', 'supervisor', 'basic') NOT NULL,
          recipient_id VARCHAR(100) NOT NULL,
          title VARCHAR(255) NOT NULL,
          message VARCHAR(1000) NOT NULL,
          notification_type VARCHAR(32) NOT NULL DEFAULT 'info',
          event_key VARCHAR(128) NULL,
          action_url VARCHAR(512) NULL,
          metadata JSON NULL,
          read_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_notifications_recipient_event (recipient_role, recipient_id, event_key),
          INDEX idx_notifications_recipient (recipient_role, recipient_id, read_at, created_at)
        )
      `);
    },
  },
  {
    id: '014_support_chat',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS support_messages (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          customer_phone VARCHAR(20) NOT NULL,
          sender_role ENUM('customer', 'supervisor', 'basic') NOT NULL,
          sender_name VARCHAR(255) NOT NULL,
          body TEXT NULL,
          attachment_name VARCHAR(255) NULL,
          attachment_type VARCHAR(64) NULL,
          attachment_data LONGBLOB NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_support_customer_id (customer_phone, id),
          INDEX idx_support_created_at (created_at),
          CONSTRAINT fk_support_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
    },
  },
  {
    id: '015_anonymous_support_chat',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'support_messages'`,
      );
      const columnNames = new Set(columns.map((column) => column.column_name));
      if (!columnNames.has('anonymous_session_id')) {
        await conn.query('ALTER TABLE support_messages ADD COLUMN anonymous_session_id CHAR(36) NULL AFTER customer_phone');
      }

      await conn.query('ALTER TABLE support_messages MODIFY customer_phone VARCHAR(20) NULL');
      await conn.query("ALTER TABLE support_messages MODIFY sender_role ENUM('customer', 'supervisor', 'basic', 'anonymous') NOT NULL");

      const [indexes] = await conn.query(
        `SELECT index_name FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'support_messages' AND index_name = 'idx_support_anonymous_session'`,
      );
      if (!indexes.length) {
        await conn.query('CREATE INDEX idx_support_anonymous_session ON support_messages (anonymous_session_id, id)');
      }
    },
  },
  {
    id: '016_support_prechat_details',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'support_messages' AND column_name = 'prechat_details'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE support_messages ADD COLUMN prechat_details JSON NULL');
      }
    },
  },
  {
    id: '017_transaction_csv_details',
    async up(conn) {
      const columnsToAdd = [
        ['transaction_amount_sats', 'DECIMAL(20, 0) NULL'],
        ['transaction_system', 'VARCHAR(255) NULL'],
        ['gr_name', 'VARCHAR(255) NULL'],
      ];

      for (const [columnName, definition] of columnsToAdd) {
        const [columns] = await conn.query(
          `SELECT COUNT(*) AS count FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = 'transactions' AND column_name = ?`,
          [columnName],
        );
        if (!columns[0].count) {
          await conn.query(`ALTER TABLE transactions ADD COLUMN ${columnName} ${definition}`);
        }
      }
    },
  },
  {
    id: '018_support_unread_messages',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'support_messages' AND column_name = 'read_at'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE support_messages ADD COLUMN read_at DATETIME NULL DEFAULT CURRENT_TIMESTAMP');
      }
      await conn.query('ALTER TABLE support_messages MODIFY read_at DATETIME NULL DEFAULT NULL');
    },
  },
  {
    id: '019_game_lounge',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS lounge_messages (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          game VARCHAR(32) NOT NULL,
          customer_phone VARCHAR(20) NOT NULL,
          sender_name VARCHAR(255) NOT NULL,
          sender_tier VARCHAR(16) NOT NULL DEFAULT 'Bronze',
          body VARCHAR(500) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          deleted_by VARCHAR(255) NULL,
          INDEX idx_lounge_game_id (game, id),
          CONSTRAINT fk_lounge_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS lounge_reports (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          message_id BIGINT UNSIGNED NOT NULL,
          reporter_phone VARCHAR(20) NOT NULL,
          reason VARCHAR(255) NULL,
          status ENUM('open', 'dismissed', 'actioned') NOT NULL DEFAULT 'open',
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at DATETIME NULL,
          resolved_by VARCHAR(255) NULL,
          UNIQUE KEY uniq_lounge_report (message_id, reporter_phone),
          INDEX idx_lounge_report_status (status),
          CONSTRAINT fk_lounge_report_message FOREIGN KEY (message_id) REFERENCES lounge_messages(id)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS lounge_bans (
          customer_phone VARCHAR(20) NOT NULL PRIMARY KEY,
          banned_by VARCHAR(255) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT fk_lounge_ban_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
    },
  },
  {
    id: '020_birthday_freeplay',
    async up(conn) {
      // ID photos live here only until a supervisor approves or rejects them; then image_data is cleared.
      await conn.query(`
        CREATE TABLE IF NOT EXISTS birthday_verifications (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          customer_phone VARCHAR(20) NOT NULL,
          date_of_birth DATE NOT NULL,
          id_type VARCHAR(32) NOT NULL,
          id_state CHAR(2) NULL,
          image_type VARCHAR(64) NOT NULL,
          image_data LONGBLOB NULL,
          status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
          reject_reason VARCHAR(255) NULL,
          submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          reviewed_at DATETIME NULL,
          reviewed_by VARCHAR(255) NULL,
          INDEX idx_birthday_verification_status (status, submitted_at),
          INDEX idx_birthday_verification_customer (customer_phone, id),
          CONSTRAINT fk_birthday_verification_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS customer_birthdays (
          customer_phone VARCHAR(20) NOT NULL PRIMARY KEY,
          date_of_birth DATE NOT NULL,
          verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          verified_by VARCHAR(255) NOT NULL,
          verification_id BIGINT UNSIGNED NULL,
          updated_at DATETIME NULL,
          updated_by VARCHAR(255) NULL,
          CONSTRAINT fk_customer_birthday_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS birthday_freeplay_grants (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          customer_phone VARCHAR(20) NOT NULL,
          grant_year SMALLINT UNSIGNED NOT NULL,
          birthday_date DATE NOT NULL,
          status ENUM('pending', 'given') NOT NULL DEFAULT 'pending',
          amount DECIMAL(10, 2) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          given_at DATETIME NULL,
          given_by VARCHAR(255) NULL,
          UNIQUE KEY uniq_birthday_grant_year (customer_phone, grant_year),
          INDEX idx_birthday_grant_status (status, birthday_date),
          CONSTRAINT fk_birthday_grant_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
    },
  },
  {
    id: '021_game_credit',
    async up(conn) {
      // One row: how many points one dollar of game credit costs.
      await conn.query(`
        CREATE TABLE IF NOT EXISTS game_credit_settings (
          id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
          points_per_dollar INT UNSIGNED NOT NULL,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_by VARCHAR(255) NULL
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS game_credit_options (
          id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          amount_dollars INT UNSIGNED NOT NULL,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          UNIQUE KEY uniq_game_credit_amount (amount_dollars)
        )
      `);
      // Points on a request are held while it is pending and used for good once completed.
      // Cancelled and rejected requests don't count, so the points go back to the player.
      await conn.query(`
        CREATE TABLE IF NOT EXISTS game_credit_requests (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          customer_phone VARCHAR(20) NOT NULL,
          amount_dollars INT UNSIGNED NOT NULL,
          points INT UNSIGNED NOT NULL,
          points_per_dollar INT UNSIGNED NOT NULL,
          game_name VARCHAR(100) NOT NULL,
          game_username VARCHAR(100) NOT NULL,
          note VARCHAR(500) NULL,
          status ENUM('pending', 'completed', 'cancelled', 'rejected') NOT NULL DEFAULT 'pending',
          reject_reason VARCHAR(255) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          processed_at DATETIME NULL,
          processed_by VARCHAR(255) NULL,
          INDEX idx_game_credit_status (status, created_at),
          INDEX idx_game_credit_customer (customer_phone, status),
          CONSTRAINT fk_game_credit_customer FOREIGN KEY (customer_phone) REFERENCES applications(phone)
        )
      `);
      await conn.query('INSERT IGNORE INTO game_credit_settings (id, points_per_dollar) VALUES (1, 1000)');
      await conn.query('INSERT IGNORE INTO game_credit_options (amount_dollars) VALUES (5), (10), (25), (50), (100), (150)');
    },
  },
  {
    // Every lounge poll asks which messages a supervisor removed since the player opened the
    // lounge. Without this index that check reads every message since then, so polls slow down
    // the longer players stay; with it the check reads only the removed messages.
    id: '022_lounge_removed_messages_index',
    async up(conn) {
      const [indexes] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'lounge_messages' AND index_name = 'idx_lounge_game_deleted'`
      );
      if (!indexes[0].count) {
        await conn.query('CREATE INDEX idx_lounge_game_deleted ON lounge_messages (game, deleted_at)');
      }
    },
  },
  {
    // A supervisor can delete a daily mission. One that never paid points is removed; one
    // that did stays in the table, marked deleted, so players' point history keeps its name.
    id: '023_daily_mission_deleted_at',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'daily_missions' AND column_name IN ('deleted_at', 'deleted_by')`
      );
      const existing = new Set(columns.map((column) => column.name || column.NAME || column.COLUMN_NAME));
      if (!existing.has('deleted_at')) await conn.query('ALTER TABLE daily_missions ADD COLUMN deleted_at DATETIME NULL');
      if (!existing.has('deleted_by')) await conn.query('ALTER TABLE daily_missions ADD COLUMN deleted_by BIGINT UNSIGNED NULL');
    },
  },
  {
    // Birthday freeplay keeps the tier the player was on when it was given, so History still
    // shows it after the player moves up or down a tier.
    id: '024_birthday_grant_tier',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'birthday_freeplay_grants' AND column_name = 'tier_at_given'`
      );
      if (!columns[0].count) await conn.query('ALTER TABLE birthday_freeplay_grants ADD COLUMN tier_at_given VARCHAR(16) NULL');
    },
  },
  {
    // Diamond Welcome Month: one settings row. While it is on, every player is shown as
    // Diamond until ends_at (UTC); ends_on is the Eastern date supervisors chose.
    id: '025_tier_welcome_month',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS tier_welcome_month (
          id TINYINT UNSIGNED PRIMARY KEY,
          enabled TINYINT(1) NOT NULL DEFAULT 0,
          started_at DATETIME NULL,
          started_by VARCHAR(120) NULL,
          ends_on DATE NULL,
          ends_at DATETIME NULL,
          reminder_sent_at DATETIME NULL,
          ended_at DATETIME NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
      await conn.query('INSERT IGNORE INTO tier_welcome_month (id, enabled) VALUES (1, 0)');
    },
  },
  {
    // Sliding banners on the customer home screen. Only a supervisor marked as the master
    // account (supervisors.is_master) can change them.
    id: '026_home_banners',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'supervisors' AND column_name = 'is_master'`,
      );
      if (!columns[0].count) await conn.query('ALTER TABLE supervisors ADD COLUMN is_master TINYINT(1) NOT NULL DEFAULT 0');
      await conn.query(`
        CREATE TABLE IF NOT EXISTS home_banners (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          image_type VARCHAR(32) NOT NULL,
          image_data MEDIUMBLOB NOT NULL,
          sort_order INT NOT NULL DEFAULT 0,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          created_by VARCHAR(120) NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_home_banners_order (is_active, sort_order)
        )
      `);
    },
  },
  {
    // Support chat files move out of the database (to S3, or server/storage locally).
    // attachment_data stays for files sent before this change until they age out.
    id: '027_support_attachment_key',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'support_messages' AND column_name = 'attachment_key'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE support_messages ADD COLUMN attachment_key VARCHAR(80) NULL AFTER attachment_type');
      }
    },
  },
  {
    // Community feed: supervisor posts go live at once, member posts wait for a supervisor.
    // Pictures live in S3 (feed-images/) or server/storage locally; rows keep only their keys.
    id: '028_community_feed',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_posts (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          author_role ENUM('supervisor', 'customer') NOT NULL,
          author_id VARCHAR(32) NOT NULL,
          author_name VARCHAR(120) NOT NULL,
          body TEXT NOT NULL,
          status ENUM('pending', 'approved', 'declined') NOT NULL,
          decline_reason VARCHAR(300) NULL,
          reviewed_by VARCHAR(120) NULL,
          reviewed_at DATETIME NULL,
          published_at DATETIME NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          INDEX idx_feed_posts_live (status, deleted_at, id),
          INDEX idx_feed_posts_author (author_role, author_id, status)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_images (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          post_id BIGINT UNSIGNED NULL,
          uploader_key VARCHAR(40) NOT NULL,
          image_key VARCHAR(80) NOT NULL,
          image_type VARCHAR(32) NOT NULL,
          width INT NOT NULL DEFAULT 0,
          height INT NOT NULL DEFAULT 0,
          bytes INT NOT NULL DEFAULT 0,
          sort_order INT NOT NULL DEFAULT 0,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_feed_images_post (post_id, sort_order),
          INDEX idx_feed_images_unclaimed (post_id, created_at)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_likes (
          post_id BIGINT UNSIGNED NOT NULL,
          liker_key VARCHAR(40) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (post_id, liker_key)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_comments (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          post_id BIGINT UNSIGNED NOT NULL,
          author_role ENUM('supervisor', 'customer') NOT NULL,
          author_id VARCHAR(32) NOT NULL,
          author_name VARCHAR(120) NOT NULL,
          body VARCHAR(1000) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          deleted_at DATETIME NULL,
          INDEX idx_feed_comments_post (post_id, deleted_at, id),
          INDEX idx_feed_comments_author (author_role, author_id, created_at)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_reports (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          target_type ENUM('post', 'comment') NOT NULL,
          target_id BIGINT UNSIGNED NOT NULL,
          reporter_key VARCHAR(40) NOT NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at DATETIME NULL,
          resolved_by VARCHAR(120) NULL,
          resolution ENUM('removed', 'kept') NULL,
          UNIQUE KEY uq_feed_reports (target_type, target_id, reporter_key),
          INDEX idx_feed_reports_open (resolved_at, target_type, target_id)
        )
      `);
      await conn.query(`
        CREATE TABLE IF NOT EXISTS feed_seen (
          viewer_key VARCHAR(40) NOT NULL PRIMARY KEY,
          last_seen_at DATETIME NULL,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
    },
  },
  {
    // Small settings the master account controls, such as the community name on the customer home.
    id: '029_site_settings',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS site_settings (
          setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
          setting_value VARCHAR(500) NOT NULL DEFAULT '',
          updated_by VARCHAR(120) NULL,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        )
      `);
    },
  },
  {
    // Game rooms: each client (game room) has its own staff, players and settings.
    // Freeplay Kingz (game room ID 6326749) is room 1, and everything that existed before
    // this change belongs to it: every new column starts at 1, so no existing row changes
    // owner and nothing looks different until a second room is added.
    id: '030_game_rooms',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS game_rooms (
          id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          room_code VARCHAR(32) NOT NULL,
          name VARCHAR(120) NOT NULL,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          UNIQUE KEY uq_game_rooms_code (room_code)
        )
      `);
      await conn.query(
        "INSERT IGNORE INTO game_rooms (id, room_code, name) VALUES (1, '6326749', 'Freeplay Kingz')",
      );

      const hasColumn = async (table, column) => {
        const [rows] = await conn.query(
          `SELECT COUNT(*) AS count FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
          [table, column],
        );
        return Number(rows[0].count) > 0;
      };
      const hasIndex = async (table, index) => {
        const [rows] = await conn.query(
          `SELECT COUNT(*) AS count FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
          [table, index],
        );
        return Number(rows[0].count) > 0;
      };
      const addRoomColumn = async (table) => {
        if (!(await hasColumn(table, 'game_room_id'))) {
          await conn.query(`ALTER TABLE ${table}
            ADD COLUMN game_room_id INT UNSIGNED NOT NULL DEFAULT 1,
            ADD INDEX idx_${table}_game_room (game_room_id),
            ADD CONSTRAINT fk_${table}_game_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)`);
        }
      };

      // Rows that belong to one room. Player data that is keyed only by phone (usage, points,
      // logins, birthdays, bans) follows the player's room through applications.
      for (const table of [
        'applications', 'transactions', 'audit_logs', 'supervisors', 'basic_users',
        'daily_missions', 'home_banners', 'game_credit_options', 'game_credit_requests',
        'birthday_verifications', 'birthday_freeplay_grants', 'support_messages',
        'lounge_messages', 'feed_posts', 'feed_comments',
      ]) {
        await addRoomColumn(table);
      }

      // Settings each room sets for itself.
      await addRoomColumn('tier_thresholds');
      await conn.query('ALTER TABLE tier_thresholds DROP PRIMARY KEY, ADD PRIMARY KEY (game_room_id, tier_name)');
      await addRoomColumn('site_settings');
      const [siteKey] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.key_column_usage
         WHERE table_schema = DATABASE() AND table_name = 'site_settings' AND constraint_name = 'PRIMARY'`,
      );
      if (Number(siteKey[0].count) === 1) {
        await conn.query('ALTER TABLE site_settings DROP PRIMARY KEY, ADD PRIMARY KEY (game_room_id, setting_key)');
      }
      for (const table of ['game_credit_settings', 'tier_welcome_month']) {
        await addRoomColumn(table);
        // One row per room: the old fixed id 1 becomes an ordinary counter.
        await conn.query(`ALTER TABLE ${table} MODIFY id INT UNSIGNED NOT NULL AUTO_INCREMENT`);
        if (!(await hasIndex(table, `uq_${table}_room`))) {
          await conn.query(`ALTER TABLE ${table} ADD UNIQUE KEY uq_${table}_room (game_room_id)`);
        }
      }
      if (await hasIndex('game_credit_options', 'uniq_game_credit_amount')) {
        await conn.query(`ALTER TABLE game_credit_options
          DROP INDEX uniq_game_credit_amount,
          ADD UNIQUE KEY uniq_game_credit_room_amount (game_room_id, amount_dollars)`);
      }
    },
  },
  {
    // The platform owner (Damian's master account) switches features on or off for each
    // game room. No row means on, so every room keeps everything until it is switched off.
    id: '031_room_features',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS game_room_features (
        game_room_id INT UNSIGNED NOT NULL,
        feature_key VARCHAR(40) NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        updated_by INT UNSIGNED NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, feature_key),
        CONSTRAINT fk_game_room_features_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'supervisors' AND column_name = 'is_platform_owner'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE supervisors ADD COLUMN is_platform_owner TINYINT(1) NOT NULL DEFAULT 0');
        // Freeplay Kingz's master account (Damian's) becomes the platform owner.
        await conn.query('UPDATE supervisors SET is_platform_owner = 1 WHERE is_master = 1 AND game_room_id = 1');
      }
    },
  },  {
    // One player, several game rooms. A player keeps one login (customers: phone and
    // password) and has one membership per room (applications, keyed by phone and room),
    // each with its own approval, tier, points, logins, birthday and lounge ban. Every
    // existing row belongs to Freeplay Kingz (room 1), so nothing changes for anyone today.
    id: '032_room_memberships',
    async up(conn) {
      const hasColumn = async (table, column) => {
        const [rows] = await conn.query(
          `SELECT COUNT(*) AS count FROM information_schema.columns
           WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?`,
          [table, column],
        );
        return Number(rows[0].count) > 0;
      };
      const indexColumns = async (table, index) => {
        const [rows] = await conn.query(
          `SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
          [table, index],
        );
        return rows[0].columns || '';
      };
      const addRoomColumn = async (table) => {
        if (!(await hasColumn(table, 'game_room_id'))) {
          await conn.query(`ALTER TABLE ${table}
            ADD COLUMN game_room_id INT UNSIGNED NOT NULL DEFAULT 1,
            ADD CONSTRAINT fk_${table}_game_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)`);
        }
      };

      // 1. Every link to applications was by phone alone; it becomes phone and room.
      const [links] = await conn.query(
        `SELECT table_name AS tableName, constraint_name AS name FROM information_schema.referential_constraints
         WHERE constraint_schema = DATABASE() AND referenced_table_name = 'applications'`,
      );
      for (const link of links) {
        await conn.query(`ALTER TABLE ${link.tableName} DROP FOREIGN KEY ${link.name}`);
      }

      // 2. Player data that was one row per phone gets its room.
      for (const table of ['customer_usage', 'customer_points_ledger', 'customer_login_days', 'customer_birthdays',
        'lounge_bans', 'notifications', 'signup_sessions']) {
        await addRoomColumn(table);
      }

      // 3. Keys: one membership per phone and room, and one of each per membership.
      if ((await indexColumns('applications', 'PRIMARY')) === 'phone') {
        await conn.query('ALTER TABLE applications DROP PRIMARY KEY, ADD PRIMARY KEY (phone, game_room_id)');
      }
      if ((await indexColumns('customer_usage', 'PRIMARY')) === 'phone') {
        await conn.query('ALTER TABLE customer_usage DROP PRIMARY KEY, ADD PRIMARY KEY (phone, game_room_id)');
      }
      if ((await indexColumns('customer_birthdays', 'PRIMARY')) === 'customer_phone') {
        await conn.query('ALTER TABLE customer_birthdays DROP PRIMARY KEY, ADD PRIMARY KEY (customer_phone, game_room_id)');
      }
      if ((await indexColumns('lounge_bans', 'PRIMARY')) === 'customer_phone') {
        await conn.query('ALTER TABLE lounge_bans DROP PRIMARY KEY, ADD PRIMARY KEY (customer_phone, game_room_id)');
      }
      if ((await indexColumns('customer_login_days', 'PRIMARY')) === 'phone,activity_date') {
        await conn.query('ALTER TABLE customer_login_days DROP PRIMARY KEY, ADD PRIMARY KEY (phone, game_room_id, activity_date)');
      }
      if ((await indexColumns('birthday_freeplay_grants', 'uniq_birthday_grant_year')) === 'customer_phone,grant_year') {
        await conn.query(`ALTER TABLE birthday_freeplay_grants DROP INDEX uniq_birthday_grant_year,
          ADD UNIQUE KEY uniq_birthday_grant_year (customer_phone, game_room_id, grant_year)`);
      }
      if ((await indexColumns('notifications', 'uq_notifications_recipient_event')) === 'recipient_role,recipient_id,event_key') {
        await conn.query(`ALTER TABLE notifications DROP INDEX uq_notifications_recipient_event,
          ADD UNIQUE KEY uq_notifications_recipient_event (recipient_role, recipient_id, game_room_id, event_key)`);
      }
      if (!(await indexColumns('customer_points_ledger', 'idx_points_ledger_member'))) {
        await conn.query('ALTER TABLE customer_points_ledger ADD INDEX idx_points_ledger_member (phone, game_room_id)');
      }

      // 4. The links again, now to the membership (phone and room). customers is the login
      // and no longer points at one application.
      const memberLinks = [
        ['birthday_freeplay_grants', 'customer_phone', 'fk_birthday_grant_member'],
        ['birthday_verifications', 'customer_phone', 'fk_birthday_verification_member'],
        ['customer_birthdays', 'customer_phone', 'fk_customer_birthday_member'],
        ['customer_usage', 'phone', 'fk_customer_usage_member'],
        ['game_credit_requests', 'customer_phone', 'fk_game_credit_member'],
        ['lounge_bans', 'customer_phone', 'fk_lounge_ban_member'],
        ['lounge_messages', 'customer_phone', 'fk_lounge_member'],
        ['support_messages', 'customer_phone', 'fk_support_member'],
        ['transactions', 'phone', 'fk_transactions_member'],
      ];
      for (const [table, column, name] of memberLinks) {
        await conn.query(`ALTER TABLE ${table} ADD CONSTRAINT ${name}
          FOREIGN KEY (${column}, game_room_id) REFERENCES applications (phone, game_room_id)`);
      }

      // 5. The login remembers the room the player used last, and whether to ask which room
      // to open (once, after they join another room).
      if (!(await hasColumn('customers', 'last_game_room_id'))) {
        await conn.query(`ALTER TABLE customers
          ADD COLUMN last_game_room_id INT UNSIGNED NULL,
          ADD COLUMN choose_room_on_login TINYINT(1) NOT NULL DEFAULT 0`);
      }

      // 6. "New posts" in the feed are counted per room.
      await conn.query("UPDATE feed_seen SET viewer_key = CONCAT(viewer_key, '@1') WHERE viewer_key NOT LIKE '%@%'");
    },
  },
  {
    // Two keys were shared by every room: a transaction ID and an activity-log event key.
    // One room's upload could then block (or reveal) another room's transaction, and one
    // room's log entry could stop another room's. Each is now unique within its room.
    id: '033_room_scoped_keys',
    async up(conn) {
      const indexColumns = async (table, index) => {
        const [rows] = await conn.query(
          `SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns FROM information_schema.statistics
           WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?`,
          [table, index],
        );
        return rows[0].columns || '';
      };
      if ((await indexColumns('transactions', 'PRIMARY')) === 'transaction_id') {
        await conn.query('ALTER TABLE transactions DROP PRIMARY KEY, ADD PRIMARY KEY (game_room_id, transaction_id)');
      }
      if ((await indexColumns('audit_logs', 'uq_audit_logs_event_key')) === 'event_key') {
        await conn.query(`ALTER TABLE audit_logs DROP INDEX uq_audit_logs_event_key,
          ADD UNIQUE KEY uq_audit_logs_event_key (game_room_id, event_key)`);
      }
    },
  },
  {
    // Which staff account sent each support reply, so staff can see who answered a chat and
    // which replies are their own. Older replies keep only the name they were sent with.
    id: '034_support_answered_by',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'support_messages' AND column_name = 'sender_staff_id'`,
      );
      if (!columns[0].count) {
        await conn.query('ALTER TABLE support_messages ADD COLUMN sender_staff_id BIGINT UNSIGNED NULL AFTER sender_name');
      }
    },
  },
  {
    // PayFe's Transaction Report API, in check-only mode: every few minutes the server reads
    // PayFe's transactions and keeps each game room's here, beside (not instead of) the CSV
    // uploads in transactions. Nothing here changes tiers, points or missions yet; it lets the
    // platform owner compare PayFe with the CSV before rewards are switched over.
    id: '035_payfe_sync',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS payfe_transactions (
        reference_id VARCHAR(100) NOT NULL PRIMARY KEY,
        transaction_id VARCHAR(100) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        transaction_type VARCHAR(40) NOT NULL,
        kind ENUM('payment', 'refund') NOT NULL DEFAULT 'payment',
        refund_of_reference_id VARCHAR(100) NULL,
        transaction_status VARCHAR(40) NOT NULL,
        transaction_system VARCHAR(40) NULL,
        gr_name VARCHAR(64) NULL,
        occurred_at_utc DATETIME NOT NULL,
        occurred_at_eastern DATETIME NOT NULL,
        amount_usd DECIMAL(18, 2) NULL,
        amount_sats DECIMAL(20, 0) NULL,
        fee_usd DECIMAL(18, 2) NULL,
        net_amount_usd DECIMAL(18, 2) NULL,
        fees_json TEXT NULL,
        first_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        status_changed_at DATETIME NULL,
        previous_status VARCHAR(40) NULL,
        INDEX idx_payfe_room_time (game_room_id, occurred_at_eastern),
        INDEX idx_payfe_transaction (transaction_id),
        INDEX idx_payfe_room_phone (game_room_id, phone),
        CONSTRAINT fk_payfe_transactions_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS payfe_sync_runs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        run_kind ENUM('regular', 'recheck', 'manual') NOT NULL,
        window_start_utc DATETIME NOT NULL,
        window_end_utc DATETIME NOT NULL,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        finished_at DATETIME NULL,
        ok TINYINT(1) NULL,
        error_code VARCHAR(40) NULL,
        error_message VARCHAR(500) NULL,
        rows_received INT UNSIGNED NULL,
        room_transactions INT UNSIGNED NULL,
        inserted INT UNSIGNED NULL,
        updated INT UNSIGNED NULL,
        unchanged INT UNSIGNED NULL,
        details_json TEXT NULL,
        started_by VARCHAR(120) NULL,
        INDEX idx_payfe_runs_started (started_at),
        INDEX idx_payfe_runs_kind_ok (run_kind, ok, window_end_utc)
      )`);
    },
  },
  {
    // PayFe rewards: a game room can let PayFe's transactions count for tiers, points and
    // missions from a start date, instead of the CSV upload. PayFe's after-fee deposits are
    // written into transactions (source 'payfe'), so everything that reads transactions keeps
    // working; CSV rows on or after the start date are no longer imported for that room.
    id: '036_payfe_rewards',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS game_room_payfe_rewards (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        start_date DATE NULL,
        updated_by VARCHAR(120) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_payfe_rewards_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'transactions' AND column_name IN ('source', 'amount_before_fees', 'payfe_reference_id')`,
      );
      const have = new Set(columns.map((column) => column.name || column.NAME || column.COLUMN_NAME));
      if (!have.has('source')) {
        await conn.query("ALTER TABLE transactions ADD COLUMN source ENUM('csv', 'payfe') NOT NULL DEFAULT 'csv'");
      }
      if (!have.has('amount_before_fees')) {
        await conn.query('ALTER TABLE transactions ADD COLUMN amount_before_fees DECIMAL(18, 2) NULL');
      }
      if (!have.has('payfe_reference_id')) {
        await conn.query('ALTER TABLE transactions ADD COLUMN payfe_reference_id VARCHAR(100) NULL');
      }
    },
  },
  {
    // Faster PayFe rewards: each saved PayFe transaction carries a "needs rewards" flag, set when
    // it is added or changes (and when its player is approved), so a check only works on those
    // instead of every row since the start date. Rows already there start flagged. A full pass
    // still runs when a room switches on, and once a day as a safety net (full_pass_at, UTC).
    id: '037_payfe_rewards_changes',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name IN ('payfe_transactions', 'game_room_payfe_rewards')
           AND column_name IN ('rewards_pending', 'full_pass_at')`,
      );
      const have = new Set(columns.map((column) => column.name || column.NAME || column.COLUMN_NAME));
      if (!have.has('rewards_pending')) {
        await conn.query(`ALTER TABLE payfe_transactions
          ADD COLUMN rewards_pending TINYINT(1) NOT NULL DEFAULT 1,
          ADD INDEX idx_payfe_rewards_pending (game_room_id, rewards_pending)`);
      }
      if (!have.has('full_pass_at')) {
        await conn.query('ALTER TABLE game_room_payfe_rewards ADD COLUMN full_pass_at DATETIME NULL');
      }
    },
  },
  {
    // Rewards only count deposits made after the player signed up for the game room. The sign-up
    // moment is kept in UTC (submitted_at is the database's local time, and PayFe times are UTC).
    // Existing players get it from submitted_at at today's offset. The next PayFe check does a
    // full pass, so deposits made before sign-up stop counting.
    id: '038_rewards_from_signup',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'signed_up_at_utc'`,
      );
      if (!columns.length) {
        await conn.query('ALTER TABLE applications ADD COLUMN signed_up_at_utc DATETIME NULL');
      }
      await conn.query(
        `UPDATE applications
         SET signed_up_at_utc = submitted_at - INTERVAL TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) SECOND
         WHERE signed_up_at_utc IS NULL`,
      );
      await conn.query('UPDATE game_room_payfe_rewards SET full_pass_at = NULL');
    },
  },
  {
    // Refer a Friend: a code per player and game room, one row per friend who used it, and each
    // room's settings. It starts on for Freeplay Kingz only; another room's supervisor switches
    // it on for theirs, because it gives points away.
    id: '039_referrals',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS referral_settings (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        min_deposit INT UNSIGNED NOT NULL DEFAULT 20,
        inviter_reward INT UNSIGNED NOT NULL DEFAULT 5,
        friend_reward INT UNSIGNED NOT NULL DEFAULT 5,
        monthly_limit INT UNSIGNED NOT NULL DEFAULT 3,
        regular_deposits INT UNSIGNED NOT NULL DEFAULT 3,
        updated_at DATETIME NULL,
        updated_by VARCHAR(255) NULL,
        CONSTRAINT fk_referral_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query('INSERT IGNORE INTO referral_settings (game_room_id, enabled) SELECT id, 1 FROM game_rooms WHERE id = 1');
      await conn.query(`CREATE TABLE IF NOT EXISTS referral_codes (
        code VARCHAR(16) NOT NULL PRIMARY KEY,
        phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_referral_code_player (phone, game_room_id),
        CONSTRAINT fk_referral_codes_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_referral_codes_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS referrals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        inviter_phone VARCHAR(20) NOT NULL,
        friend_phone VARCHAR(20) NOT NULL,
        code VARCHAR(16) NOT NULL,
        status ENUM('waiting', 'rewarded', 'blocked') NOT NULL DEFAULT 'waiting',
        block_reason VARCHAR(255) NULL,
        decided_by VARCHAR(255) NULL,
        joined_at_eastern DATETIME NOT NULL,
        joined_at_utc DATETIME NOT NULL,
        qualified_at_utc DATETIME NULL,
        rewarded_at_utc DATETIME NULL,
        rewarded_month CHAR(7) NULL,
        min_deposit_used INT UNSIGNED NULL,
        inviter_points INT UNSIGNED NOT NULL DEFAULT 0,
        friend_points INT UNSIGNED NOT NULL DEFAULT 0,
        inviter_dollars INT UNSIGNED NOT NULL DEFAULT 0,
        friend_dollars INT UNSIGNED NOT NULL DEFAULT 0,
        UNIQUE KEY uq_referral_friend (friend_phone, game_room_id),
        INDEX idx_referral_inviter (inviter_phone, game_room_id, status),
        INDEX idx_referral_status (status, rewarded_at_utc),
        CONSTRAINT fk_referral_inviter FOREIGN KEY (inviter_phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_referral_friend FOREIGN KEY (friend_phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_referral_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'signup_sessions' AND column_name = 'referral_code'`,
      );
      if (!columns.length) await conn.query('ALTER TABLE signup_sessions ADD COLUMN referral_code VARCHAR(16) NULL');
    },
  },
  {
    // The transaction count and the buy/send/receive/sell totals now count completed
    // transactions only. Bring the saved ones in line. Game room deposits (which set the tier),
    // tiers and last activity are not touched.
    id: '040_completed_totals',
    async up(conn) {
      await conn.query(`UPDATE customer_usage u
        LEFT JOIN (
          SELECT phone, game_room_id, COUNT(*) AS completed,
            SUM(CASE WHEN transaction_type = 'buy' THEN transaction_amount ELSE 0 END) AS buys,
            SUM(CASE WHEN transaction_type = 'send' THEN transaction_amount ELSE 0 END) AS sends,
            SUM(CASE WHEN transaction_type = 'receive' THEN transaction_amount ELSE 0 END) AS receives,
            SUM(CASE WHEN transaction_type = 'sell' THEN transaction_amount ELSE 0 END) AS sells
          FROM transactions WHERE LOWER(TRIM(transaction_status)) = 'completed'
          GROUP BY phone, game_room_id
        ) t ON t.phone = u.phone AND t.game_room_id = u.game_room_id
        SET u.transaction_count = COALESCE(t.completed, 0),
            u.buy_total = COALESCE(t.buys, 0), u.send_total = COALESCE(t.sends, 0),
            u.receive_total = COALESCE(t.receives, 0), u.sell_total = COALESCE(t.sells, 0)`);
    },
  },
  {
    // Tiers now come from this month's deposits and start again on the 1st. month_key '' means
    // "not worked out yet": the server fills every row in as it starts, without telling players.
    id: '041_monthly_tiers',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name IN ('month_volume', 'month_key')`,
      );
      const names = columns.map((column) => column.name);
      if (!names.includes('month_volume')) {
        await conn.query('ALTER TABLE customer_usage ADD COLUMN month_volume DECIMAL(18, 2) NOT NULL DEFAULT 0 AFTER lifetime_transaction_volume');
      }
      if (!names.includes('month_key')) {
        await conn.query("ALTER TABLE customer_usage ADD COLUMN month_key CHAR(7) NOT NULL DEFAULT '' AFTER month_volume");
      }
    },
  },
  {
    // Monthly cashback. Off for every room until its supervisor switches it on.
    id: '042_cashback',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS cashback_settings (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        bronze_rate DECIMAL(5, 2) NOT NULL DEFAULT 1,
        silver_rate DECIMAL(5, 2) NOT NULL DEFAULT 2,
        gold_rate DECIMAL(5, 2) NOT NULL DEFAULT 3,
        diamond_rate DECIMAL(5, 2) NOT NULL DEFAULT 5,
        monthly_limit INT UNSIGNED NULL,
        start_date DATE NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        updated_by VARCHAR(255) NULL,
        CONSTRAINT fk_cashback_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS cashback_payments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        amount DECIMAL(12, 2) NOT NULL,
        game_name VARCHAR(100) NULL,
        game_username VARCHAR(100) NULL,
        paid_by VARCHAR(255) NOT NULL,
        paid_at_utc DATETIME NOT NULL,
        undone_by VARCHAR(255) NULL,
        undone_at_utc DATETIME NULL,
        INDEX idx_cashback_payment_player (game_room_id, phone),
        CONSTRAINT fk_cashback_payment_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_cashback_payment_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS cashback_games (
        phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        game_name VARCHAR(100) NOT NULL,
        game_username VARCHAR(100) NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_cashback_game_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_cashback_game_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      // For reading one room's deposits by date.
      const [indexes] = await conn.query(
        `SELECT 1 FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'transactions' AND index_name = 'idx_transactions_room_date' LIMIT 1`,
      );
      if (!indexes.length) await conn.query('CREATE INDEX idx_transactions_room_date ON transactions (game_room_id, transaction_datetime)');
    },
  },
  {
    // Tiers go by the last 30 days instead of the calendar month. An empty tier_day makes the
    // server count every player again when it starts.
    id: '044_rolling_tiers',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name IN ('month_volume', 'month_key')`,
      );
      const names = columns.map((column) => column.name);
      if (names.includes('month_volume')) await conn.query('ALTER TABLE customer_usage CHANGE COLUMN month_volume recent_volume DECIMAL(18, 2) NOT NULL DEFAULT 0');
      if (names.includes('month_key')) await conn.query("ALTER TABLE customer_usage CHANGE COLUMN month_key tier_day CHAR(10) NOT NULL DEFAULT ''");
      await conn.query("UPDATE customer_usage SET tier_day = ''");
    },
  },
  {
    // Cashback of each deposit, with the rules that applied when it was made.
    id: '045_cashback_deposits',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS cashback_deposits (
        game_room_id INT UNSIGNED NOT NULL,
        transaction_id VARCHAR(100) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        deposited_at DATETIME NOT NULL,
        deposit DECIMAL(18, 2) NOT NULL,
        amount DECIMAL(12, 2) NOT NULL,
        limited TINYINT(1) NOT NULL DEFAULT 0,
        parts JSON NOT NULL,
        rules JSON NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, transaction_id),
        INDEX idx_cashback_deposit_player (game_room_id, phone, deposited_at),
        CONSTRAINT fk_cashback_deposit_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_cashback_deposit_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      // Only on computers that ran the first version, which paid by the month.
      const [columns] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'cashback_payments' AND column_name = 'month' LIMIT 1`,
      );
      if (columns.length) await conn.query('ALTER TABLE cashback_payments MODIFY COLUMN month CHAR(7) NULL');
    },
  },
  {
    // Each player has one 30-day period that goes back to $0 when it is over. An empty tier_day
    // makes the server count every player once when it starts.
    id: '046_tier_periods',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name IN ('recent_volume', 'period_from')`,
      );
      const names = columns.map((column) => column.name);
      if (names.includes('recent_volume')) await conn.query('ALTER TABLE customer_usage CHANGE COLUMN recent_volume period_volume DECIMAL(18, 2) NOT NULL DEFAULT 0');
      if (!names.includes('period_from')) {
        await conn.query('ALTER TABLE customer_usage ADD COLUMN period_from DATETIME NULL AFTER period_volume, ADD COLUMN period_ends DATE NULL AFTER period_from');
      }
      await conn.query("UPDATE customer_usage SET tier_day = ''");
    },
  },
  {
    // How many days a tier period lasts, per game room. No row means 30; a change adds a row.
    id: '047_tier_period_lengths',
    async up(conn) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS tier_period_lengths (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          game_room_id INT UNSIGNED NOT NULL,
          days SMALLINT UNSIGNED NOT NULL,
          starts_at DATETIME NOT NULL,
          set_by VARCHAR(255) NULL,
          KEY idx_tier_period_lengths (game_room_id, starts_at)
        )
      `);
    },
  },
  {
    // Points on big deposits, by tier: see depositPoints.js.
    id: '048_deposit_points',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS deposit_point_settings (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        bronze DECIMAL(6, 2) NOT NULL,
        silver DECIMAL(6, 2) NOT NULL,
        gold DECIMAL(6, 2) NOT NULL,
        diamond DECIMAL(6, 2) NOT NULL,
        min_deposit INT UNSIGNED NOT NULL,
        starts_at DATETIME NULL,
        updated_by VARCHAR(255) NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_deposit_point_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS deposit_points (
        game_room_id INT UNSIGNED NOT NULL,
        transaction_id VARCHAR(100) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        deposited_at DATETIME NOT NULL,
        deposit DECIMAL(18, 2) NOT NULL,
        points INT UNSIGNED NOT NULL,
        rules JSON NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, transaction_id),
        INDEX idx_deposit_points_player (phone, game_room_id, deposited_at),
        CONSTRAINT fk_deposit_points_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_deposit_points_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // The points became a fixed number per deposit instead of a number for every dollar.
    id: '049_deposit_points_fixed',
    async up(conn) {
      const columns = ['bronze', 'silver', 'gold', 'diamond'];
      await conn.query(`ALTER TABLE deposit_point_settings ${columns.map((column) => `MODIFY ${column} DECIMAL(12, 2) NOT NULL`).join(', ')}`);
      await conn.query(`UPDATE deposit_point_settings SET ${columns.map((column) => `${column} = LEAST(100000, ROUND(${column} * min_deposit))`).join(', ')}`);
      await conn.query(`ALTER TABLE deposit_point_settings ${columns.map((column) => `MODIFY ${column} INT UNSIGNED NOT NULL`).join(', ')}`);
      const [rows] = await conn.query('SELECT game_room_id, transaction_id, rules FROM deposit_points');
      for (const row of rows) {
        const rules = typeof row.rules === 'string' ? JSON.parse(row.rules) : row.rules;
        rules.steps = rules.steps.map((step) => ({ ...step, rate: Math.round(step.rate * rules.minDeposit) }));
        await conn.query('UPDATE deposit_points SET rules = ? WHERE game_room_id = ? AND transaction_id = ?', [JSON.stringify(rules), row.game_room_id, row.transaction_id]);
      }
    },
  },
  {
    // Diamond Welcome Month can be set to start on a later day (US Eastern).
    id: '050_welcome_month_plan',
    async up(conn) {
      const [columns] = await conn.query(
        "SELECT COUNT(*) AS count FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'tier_welcome_month' AND column_name = 'planned_starts_on'",
      );
      if (columns[0].count) return;
      await conn.query('ALTER TABLE tier_welcome_month ADD COLUMN planned_starts_on DATE NULL, ADD COLUMN planned_ends_on DATE NULL, ADD COLUMN planned_by VARCHAR(120) NULL');
    },
  },
  {
    // Deposit promos: see promos.js.
    id: '051_promos',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS promo_runs (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        kind VARCHAR(32) NOT NULL,
        started_at DATETIME NOT NULL,
        ended_at DATETIME NULL,
        started_by VARCHAR(255) NULL,
        ended_by VARCHAR(255) NULL,
        versions JSON NOT NULL,
        INDEX idx_promo_runs_room (game_room_id, ended_at),
        CONSTRAINT fk_promo_runs_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS promo_settings (
        game_room_id INT UNSIGNED NOT NULL,
        kind VARCHAR(32) NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        rules JSON NOT NULL,
        run_id INT UNSIGNED NULL,
        updated_by VARCHAR(255) NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, kind),
        CONSTRAINT fk_promo_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id),
        CONSTRAINT fk_promo_settings_run FOREIGN KEY (run_id) REFERENCES promo_runs(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS promo_awards (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        run_id INT UNSIGNED NOT NULL,
        kind VARCHAR(32) NOT NULL,
        promo_day DATE NOT NULL,
        transaction_id VARCHAR(100) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        deposited_at DATETIME NOT NULL,
        deposit DECIMAL(18, 2) NOT NULL,
        points INT UNSIGNED NOT NULL,
        place INT UNSIGNED NULL,
        status VARCHAR(16) NOT NULL,
        decided_by VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_promo_awards_deposit (game_room_id, transaction_id),
        INDEX idx_promo_awards_player (phone, game_room_id, status),
        INDEX idx_promo_awards_run (run_id, status),
        INDEX idx_promo_awards_day (game_room_id, kind, promo_day),
        CONSTRAINT fk_promo_awards_customer FOREIGN KEY (phone) REFERENCES customers(phone) ON DELETE CASCADE,
        CONSTRAINT fk_promo_awards_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id),
        CONSTRAINT fk_promo_awards_run FOREIGN KEY (run_id) REFERENCES promo_runs(id)
      )`);
    },
  },
  {
    // Whether a player's tier is shown next to their name in the Community Feed of that game room.
    id: '052_feed_show_tier',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'show_tier'`,
      );
      if (!columns[0].count) await conn.query('ALTER TABLE applications ADD COLUMN show_tier TINYINT(1) NOT NULL DEFAULT 1');
    },
  },
  {
    // `points` is what the player has (converted when $1 becomes another number of points);
    // `drawn_points` stays what was drawn, for the total of the day.
    id: '053_daily_spin',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS daily_spin_settings (
        game_room_id INT UNSIGNED PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        rules JSON NOT NULL,
        updated_by VARCHAR(255) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_daily_spin_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS daily_spins (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        spin_day DATE NOT NULL,
        points INT UNSIGNED NOT NULL,
        drawn_points INT UNSIGNED NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_daily_spins_player_day (game_room_id, phone, spin_day),
        KEY idx_daily_spins_day (game_room_id, spin_day),
        CONSTRAINT fk_daily_spins_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // Each game room's own logo, chosen by its master account and shown at sign-in.
    id: '054_game_room_logos',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS game_room_logos (
        game_room_id INT UNSIGNED PRIMARY KEY,
        image_type VARCHAR(20) NOT NULL,
        image_data MEDIUMBLOB NOT NULL,
        version CHAR(16) NOT NULL,
        updated_by VARCHAR(120) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_game_room_logos_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // Rewards for the first players who comment on a post, and who won them (see commentRewards.js).
    id: '055_comment_rewards',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS feed_comment_rewards (
        post_id BIGINT UNSIGNED PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        amount_dollars INT UNSIGNED NOT NULL,
        points INT UNSIGNED NOT NULL,
        spots INT UNSIGNED NOT NULL,
        ends_at DATETIME NOT NULL,
        stopped_at DATETIME NULL,
        stopped_by VARCHAR(120) NULL,
        created_by VARCHAR(120) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_feed_comment_rewards_open (game_room_id, ends_at),
        CONSTRAINT fk_feed_comment_rewards_post FOREIGN KEY (post_id) REFERENCES feed_posts(id),
        CONSTRAINT fk_feed_comment_rewards_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS feed_comment_awards (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        post_id BIGINT UNSIGNED NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        comment_id BIGINT UNSIGNED NOT NULL,
        place INT UNSIGNED NULL,
        points INT UNSIGNED NOT NULL,
        status ENUM('given', 'removed') NOT NULL,
        decided_by VARCHAR(120) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_feed_comment_awards_player (post_id, phone),
        UNIQUE KEY uq_feed_comment_awards_place (post_id, place),
        KEY idx_feed_comment_awards_player (phone, game_room_id, status),
        CONSTRAINT fk_feed_comment_awards_reward FOREIGN KEY (post_id) REFERENCES feed_comment_rewards(post_id)
      )`);
    },
  },
  {
    // The staff's saved replies in the support chat (see savedReplies.js).
    id: '056_support_saved_replies',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS support_saved_replies (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        title VARCHAR(60) NOT NULL,
        shortcut VARCHAR(25) NULL,
        body TEXT NOT NULL,
        image_type VARCHAR(20) NULL,
        image_data MEDIUMBLOB NULL,
        created_by VARCHAR(255) NULL,
        updated_by VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_support_saved_replies_shortcut (game_room_id, shortcut),
        CONSTRAINT fk_support_saved_replies_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      ) CHARACTER SET utf8mb4`);
    },
  },
  {
    // Refer a Friend, Damian's rules of 2026-12-27: the friend verifies their ID and deposits $50,
    // and only the player who invited them is rewarded. A room that chose its own amounts keeps them.
    id: '057_referral_rules',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'referral_settings' AND column_name = 'require_id'`,
      );
      if (!columns.length) await conn.query('ALTER TABLE referral_settings ADD COLUMN require_id TINYINT(1) NOT NULL DEFAULT 1 AFTER enabled');
      await conn.query('ALTER TABLE referral_settings ALTER COLUMN min_deposit SET DEFAULT 50, ALTER COLUMN friend_reward SET DEFAULT 0');
      await conn.query('UPDATE referral_settings SET min_deposit = 50, friend_reward = 0 WHERE min_deposit = 20 AND inviter_reward = 5 AND friend_reward = 5');
    },
  },
  {
    // Damian, 2026-12-28: signing up, with the code sent to their phone, is all the friend has to
    // verify. The ID check stays as a switch, off.
    id: '058_referral_no_id',
    async up(conn) {
      await conn.query('ALTER TABLE referral_settings ALTER COLUMN require_id SET DEFAULT 0');
      await conn.query('UPDATE referral_settings SET require_id = 0');
    },
  },
  {
    // Birthday Freeplay's ID check with Didit: one row per check, and what a supervisor needs to
    // see when a check has to be decided by hand.
    id: '059_birthday_id_checks',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'birthday_verifications' AND column_name = 'checked_with'`,
      );
      if (!columns.length) {
        await conn.query(`ALTER TABLE birthday_verifications MODIFY date_of_birth DATE NULL,
          ADD COLUMN checked_with VARCHAR(16) NOT NULL DEFAULT 'upload', ADD COLUMN id_name VARCHAR(255) NULL, ADD COLUMN check_note VARCHAR(255) NULL`);
      }
      await conn.query(`CREATE TABLE IF NOT EXISTS birthday_id_checks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        session_id CHAR(36) NOT NULL UNIQUE,
        customer_phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        started_at_utc DATETIME NOT NULL,
        returned_at_utc DATETIME NULL,
        finished_at_utc DATETIME NULL,
        deleted_at_utc DATETIME NULL,
        outcome VARCHAR(16) NULL,
        INDEX idx_birthday_id_check_member (customer_phone, game_room_id, id),
        INDEX idx_birthday_id_check_open (finished_at_utc, started_at_utc),
        CONSTRAINT fk_birthday_id_check_member FOREIGN KEY (customer_phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // Players ask the staff for an account in a game (Damian, 2026-12-28).
    id: '060_game_account_requests',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS game_account_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        customer_phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        game_name VARCHAR(60) NOT NULL,
        account_type VARCHAR(10) NOT NULL,
        full_name VARCHAR(100) NOT NULL,
        email VARCHAR(254) NOT NULL,
        contact_phone VARCHAR(30) NOT NULL,
        status VARCHAR(10) NOT NULL DEFAULT 'pending',
        staff_message VARCHAR(255) NULL,
        login_id VARCHAR(64) NULL,
        login_password VARBINARY(512) NULL,
        login_sent_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        processed_at DATETIME NULL,
        processed_by VARCHAR(255) NULL,
        INDEX idx_game_account_status (game_room_id, status, id),
        INDEX idx_game_account_member (customer_phone, game_room_id, status),
        CONSTRAINT fk_game_account_member FOREIGN KEY (customer_phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      ) CHARACTER SET utf8mb4`);
    },
  },
  {
    // The name a player goes by in the game lounge of that room, if they chose one.
    id: '061_lounge_nickname',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT COUNT(*) AS count FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'lounge_nickname'`,
      );
      if (!columns[0].count) {
        await conn.query(`ALTER TABLE applications
          ADD COLUMN lounge_nickname VARCHAR(20) CHARACTER SET utf8mb4 NULL,
          ADD UNIQUE INDEX uq_application_lounge_nickname (game_room_id, lounge_nickname)`);
      }
    },
  },
  {
    // Points can be claimed on one day of the week: 0 (Sunday) to 6, empty for every day. Monday
    // for every room. And cashback goes into points now, so nobody has any left to load.
    id: '062_claim_day',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'game_credit_settings' AND column_name = 'claim_day' LIMIT 1`,
      );
      if (!columns.length) await conn.query('ALTER TABLE game_credit_settings ADD COLUMN claim_day TINYINT UNSIGNED NULL DEFAULT 1 AFTER points_per_dollar');
      await conn.query("DELETE FROM notifications WHERE recipient_role = 'supervisor' AND event_key LIKE 'cashback-due:%'");
    },
  },
  {
    // Which kinds of device a player has Play4Perks on the Home Screen of (homeScreen.js).
    id: '063_customer_home_screen',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS customer_home_screen (
        phone VARCHAR(20) NOT NULL,
        device VARCHAR(10) NOT NULL,
        added_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (phone, device)
      )`);
    },
  },
  {
    // The platform owner freezes and deletes game rooms, and a master chooses their password
    // with a private link (roomOwner.js). All times are UTC.
    id: '064_game_room_owner',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'game_rooms' AND column_name = 'delete_after' LIMIT 1`,
      );
      if (!columns.length) await conn.query('ALTER TABLE game_rooms ADD COLUMN delete_after DATETIME NULL AFTER is_active');
      await conn.query(`CREATE TABLE IF NOT EXISTS game_room_freezes (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        frozen_at DATETIME NOT NULL,
        unfrozen_at DATETIME NULL,
        frozen_by VARCHAR(255) NOT NULL DEFAULT '',
        INDEX idx_game_room_freezes_room (game_room_id, frozen_at),
        CONSTRAINT fk_game_room_freezes_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS staff_password_links (
        supervisor_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
        token_hash CHAR(64) NOT NULL UNIQUE,
        expires_at DATETIME NOT NULL,
        CONSTRAINT fk_staff_password_links_supervisor FOREIGN KEY (supervisor_id) REFERENCES supervisors(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // A player deletes a game room from their list (roomExit.js).
    id: '065_player_room_exits',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'left_at' LIMIT 1`,
      );
      if (!columns.length) await conn.query('ALTER TABLE applications ADD COLUMN left_at DATETIME NULL');
      // The last time they left, on each clock the reward tables use.
      await conn.query(`CREATE TABLE IF NOT EXISTS player_room_exits (
        phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        left_at DATETIME NOT NULL,
        left_at_utc DATETIME NOT NULL,
        left_at_eastern DATETIME NOT NULL,
        points_lost BIGINT UNSIGNED NOT NULL DEFAULT 0,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_player_room_exits_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // The picture behind a promo's alert box, chosen by the room's staff (promoPicture.js).
    id: '066_promo_pictures',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS promo_pictures (
        game_room_id INT UNSIGNED NOT NULL,
        kind VARCHAR(20) NOT NULL,
        image_type VARCHAR(20) NOT NULL,
        image_data MEDIUMBLOB NOT NULL,
        version CHAR(16) NOT NULL,
        updated_by VARCHAR(120) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, kind),
        CONSTRAINT fk_promo_pictures_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // Claims are open every day again. Staff can still choose one day for their room.
    id: '067_claims_every_day',
    async up(conn) {
      await conn.query('ALTER TABLE game_credit_settings MODIFY COLUMN claim_day TINYINT UNSIGNED NULL DEFAULT NULL');
      await conn.query('UPDATE game_credit_settings SET claim_day = NULL');
    },
  },
  {
    // When a waiting player sent their details under "Verify your account" (playerDetails.js).
    id: '068_player_details_sent',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'details_sent_at' LIMIT 1`,
      );
      if (!columns.length) await conn.query('ALTER TABLE applications ADD COLUMN details_sent_at DATETIME NULL');
    },
  },
  {
    // Phones and computers on which a player switched notifications on, and what was already sent
    // to them (pushNotifications.js).
    id: '069_phone_notifications',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS push_subscriptions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        phone VARCHAR(20) NOT NULL,
        endpoint_hash CHAR(64) NOT NULL,
        endpoint VARCHAR(1000) NOT NULL,
        p256dh VARCHAR(120) NOT NULL,
        auth VARCHAR(40) NOT NULL,
        promos TINYINT(1) NOT NULL DEFAULT 1,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_push_subscriptions_endpoint (endpoint_hash),
        KEY idx_push_subscriptions_phone (phone, active)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS push_log (
        push_key VARCHAR(100) PRIMARY KEY,
        sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_push_log_sent (sent_at)
      )`);
    },
  },
  {
    // Sign in with face or fingerprint: the public half of each player's keys (passkeys.js).
    id: '070_player_passkeys',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS player_passkeys (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        phone VARCHAR(20) NOT NULL,
        credential_hash CHAR(64) NOT NULL,
        credential_id VARCHAR(1400) CHARACTER SET ascii NOT NULL,
        public_key VARCHAR(1200) CHARACTER SET ascii NOT NULL,
        algorithm SMALLINT NOT NULL,
        site VARCHAR(100) NOT NULL,
        sign_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
        device VARCHAR(20) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at DATETIME NULL,
        UNIQUE KEY uq_player_passkeys_credential (credential_hash),
        KEY idx_player_passkeys_phone (phone)
      )`);
    },
  },
  {
    // Phone notifications for supervisors, per device (staffPush.js).
    id: '071_staff_push',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS staff_push_subscriptions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        supervisor_id BIGINT UNSIGNED NOT NULL,
        endpoint_hash CHAR(64) NOT NULL,
        endpoint VARCHAR(1000) NOT NULL,
        p256dh VARCHAR(120) NOT NULL,
        auth VARCHAR(40) NOT NULL,
        off_kinds VARCHAR(200) NOT NULL DEFAULT '',
        quiet_from TINYINT UNSIGNED NULL,
        quiet_to TINYINT UNSIGNED NULL,
        time_zone VARCHAR(64) NOT NULL DEFAULT 'America/New_York',
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_staff_push_endpoint (endpoint_hash),
        KEY idx_staff_push_supervisor (supervisor_id, active),
        CONSTRAINT fk_staff_push_supervisor FOREIGN KEY (supervisor_id) REFERENCES supervisors(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // Why Didit was not sure (its codes, diditReasons.js), kept after its copy is deleted.
    id: '072_birthday_id_check_reasons',
    async up(conn) {
      const [columns] = await conn.query(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'birthday_id_checks' AND column_name = 'reasons'`,
      );
      if (!columns.length) await conn.query('ALTER TABLE birthday_id_checks ADD COLUMN reasons VARCHAR(500) NULL');
      await conn.query('ALTER TABLE birthday_verifications MODIFY check_note VARCHAR(1000) NULL');
    },
  },
  {
    // Players whose free rewards staff unlocked by hand, before they loaded $25 (bonusRules.js).
    id: '073_bonus_unlocks',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS bonus_unlocks (
        phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        unlocked_by VARCHAR(255) NOT NULL,
        unlocked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_bonus_unlocks_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // Deposits from before the PayFe sync began, only for the $25 that unlocks free rewards
    // (payfePastDeposits.js), and how far each game room's have been fetched.
    id: '074_payfe_past_deposits',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS payfe_past_deposits (
        reference_id VARCHAR(100) NOT NULL PRIMARY KEY,
        transaction_id VARCHAR(100) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        amount_usd DECIMAL(18, 2) NOT NULL,
        occurred_at_utc DATETIME NOT NULL,
        refunded TINYINT(1) NOT NULL DEFAULT 0,
        INDEX idx_past_deposits_player (game_room_id, phone),
        INDEX idx_past_deposits_transaction (transaction_id),
        CONSTRAINT fk_past_deposits_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS payfe_past_progress (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        next_from_utc DATETIME NOT NULL,
        finished_at DATETIME NULL,
        CONSTRAINT fk_past_progress_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // The Referral Championship (Damian, 2026-12-29): one contest per game room, and the players
    // and referrals that staff took out of it (referral_id 0 = the whole player).
    id: '075_referral_championship',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS championships (
        game_room_id INT UNSIGNED NOT NULL PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        removed TINYINT(1) NOT NULL DEFAULT 0,
        rules JSON NOT NULL,
        switched_on_utc DATETIME NULL,
        winner JSON NULL,
        updated_by VARCHAR(255) NULL,
        CONSTRAINT fk_championship_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS championship_exclusions (
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        referral_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
        decided_by VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, phone, referral_id),
        CONSTRAINT fk_championship_out_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // People who were turned away at sign-up or could not reset their password, and whom staff
    // have contacted (signupProblems.js). Kept for 30 days.
    id: '076_signup_problems',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS signup_problems (
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        name VARCHAR(255) NULL,
        refused_reason VARCHAR(30) NULL,
        refused_at DATETIME NULL,
        refused_times INT UNSIGNED NOT NULL DEFAULT 0,
        reset_reason VARCHAR(30) NULL,
        reset_at DATETIME NULL,
        reset_times INT UNSIGNED NOT NULL DEFAULT 0,
        contacted_at DATETIME NULL,
        contacted_by VARCHAR(255) NULL,
        PRIMARY KEY (game_room_id, phone),
        INDEX idx_signup_problems_phone (phone),
        CONSTRAINT fk_signup_problems_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // Staff accounts that can open nothing but the messenger (Damian's VAs, 2026-12-29).
    id: '077_messenger_only_staff',
    async up(conn) {
      const [columns] = await conn.query("SHOW COLUMNS FROM basic_users LIKE 'messenger_only'");
      if (!columns.length) await conn.query('ALTER TABLE basic_users ADD COLUMN messenger_only TINYINT(1) NOT NULL DEFAULT 0');
    },
  },
  {
    // Devices on which a basic user wants the chat messages (staffPush.js); as staff_push_subscriptions.
    id: '078_basic_push',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS basic_push_subscriptions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        basic_user_id BIGINT UNSIGNED NOT NULL,
        endpoint_hash CHAR(64) NOT NULL,
        endpoint VARCHAR(1000) NOT NULL,
        p256dh VARCHAR(120) NOT NULL,
        auth VARCHAR(40) NOT NULL,
        off_kinds VARCHAR(200) NOT NULL DEFAULT '',
        quiet_from TINYINT UNSIGNED NULL,
        quiet_to TINYINT UNSIGNED NULL,
        time_zone VARCHAR(64) NOT NULL DEFAULT 'America/New_York',
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_basic_push_endpoint (endpoint_hash),
        KEY idx_basic_push_user (basic_user_id, active),
        CONSTRAINT fk_basic_push_user FOREIGN KEY (basic_user_id) REFERENCES basic_users(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // What the master account sent to its players (masterMessages.js). request_key: one press, one message.
    id: '079_master_messages',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS master_messages (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        request_key VARCHAR(64) NOT NULL,
        title VARCHAR(255) NOT NULL,
        message VARCHAR(1000) NOT NULL,
        audience VARCHAR(32) NOT NULL,
        page VARCHAR(32) NULL,
        players INT UNSIGNED NOT NULL DEFAULT 0,
        sent_by VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_master_message_request (game_room_id, request_key)
      )`);
    },
  },
  {
    // Owners who ask for a gameroom of their own (gameroomRequests.js), and what game rooms ask us
    // to build (featureRequests.js). waiting_phone: one open request per phone number.
    id: '080_gameroom_and_feature_requests',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS gameroom_requests (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        owner_name VARCHAR(255) NOT NULL,
        room_name VARCHAR(120) NOT NULL,
        room_code VARCHAR(32) NOT NULL,
        phone VARCHAR(32) NOT NULL,
        email VARCHAR(255) NOT NULL,
        note VARCHAR(500) NOT NULL DEFAULT '',
        status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
        waiting_phone VARCHAR(32) GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN phone END) STORED,
        created_room_id INT UNSIGNED NULL,
        decided_by VARCHAR(255) NULL,
        decided_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_gameroom_request_waiting (waiting_phone),
        KEY idx_gameroom_request_status (status, id),
        KEY idx_gameroom_request_created (created_at),
        CONSTRAINT fk_gameroom_request_room FOREIGN KEY (created_room_id) REFERENCES game_rooms(id) ON DELETE CASCADE
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS feature_requests (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        request_key VARCHAR(64) NOT NULL,
        title VARCHAR(80) NOT NULL,
        details VARCHAR(1000) NOT NULL,
        status ENUM('new', 'planned', 'done', 'not_now') NOT NULL DEFAULT 'new',
        requested_by VARCHAR(255) NOT NULL,
        answered_at DATETIME NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_feature_request (game_room_id, request_key),
        KEY idx_feature_request_status (status, id),
        CONSTRAINT fk_feature_request_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // What a gameroom shows to prove it is real (Damian, 2026-12-30). The proof is a picture of its
    // system number: in its own table, so the list of requests stays light.
    id: '081_gameroom_request_proof',
    async up(conn) {
      const [columns] = await conn.query("SHOW COLUMNS FROM gameroom_requests LIKE 'username'");
      if (!columns.length) {
        await conn.query(`ALTER TABLE gameroom_requests
          ADD COLUMN username VARCHAR(100) NOT NULL DEFAULT '' AFTER owner_name,
          ADD COLUMN distributor VARCHAR(255) NOT NULL DEFAULT '' AFTER email,
          ADD COLUMN promo_link VARCHAR(500) NOT NULL DEFAULT '' AFTER distributor`);
      }
      await conn.query(`CREATE TABLE IF NOT EXISTS gameroom_request_proofs (
        request_id INT UNSIGNED PRIMARY KEY,
        image_type VARCHAR(40) NOT NULL,
        image_data MEDIUMBLOB NOT NULL,
        CONSTRAINT fk_gameroom_request_proof FOREIGN KEY (request_id) REFERENCES gameroom_requests(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // The free tier can be Silver, Gold or Diamond, for days or months (Damian, 2026-12-30).
    // restarts = 1 is the Diamond Welcome Month, where everyone's deposits start from $0. With 0
    // players are only lifted.
    id: '082_free_tier',
    async up(conn) {
      const [columns] = await conn.query("SHOW COLUMNS FROM tier_welcome_month LIKE 'restarts'");
      if (columns.length) return;
      await conn.query(`ALTER TABLE tier_welcome_month
        ADD COLUMN tier ENUM('Bronze','Silver','Gold','Diamond') NOT NULL DEFAULT 'Diamond',
        ADD COLUMN restarts TINYINT(1) NOT NULL DEFAULT 1,
        ADD COLUMN planned_tier ENUM('Bronze','Silver','Gold','Diamond') NOT NULL DEFAULT 'Diamond'`);
    },
  },
  {
    // Damian's rolling 30 days (2026-12-30): tierPeriod.js. Every player gets their own free days
    // (free_tier_players); a free tier in tier_welcome_month is how many days it gives, and until when
    // new players still get them (ends_on). Everyone is counted again once (tier_day = '').
    id: '083_rolling_30_days',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS free_tier_players (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        program_started_at DATETIME NOT NULL,
        tier ENUM('Bronze','Silver','Gold','Diamond') NOT NULL,
        restarts TINYINT(1) NOT NULL,
        days SMALLINT UNSIGNED NOT NULL,
        from_eastern DATETIME NOT NULL,
        to_eastern DATETIME NOT NULL,
        ends_on DATE NOT NULL,
        starts_at DATETIME NOT NULL,
        ends_at DATETIME NOT NULL,
        reminded_at DATETIME NULL,
        ended_told_at DATETIME NULL,
        UNIQUE KEY uq_free_tier_player (game_room_id, phone, program_started_at),
        KEY idx_free_tier_ends (ends_at),
        CONSTRAINT fk_free_tier_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
      const [columns] = await conn.query("SHOW COLUMNS FROM tier_welcome_month LIKE 'planned_days'");
      if (!columns.length) {
        await conn.query('ALTER TABLE tier_welcome_month ADD COLUMN days SMALLINT UNSIGNED NOT NULL DEFAULT 30, ADD COLUMN planned_days SMALLINT UNSIGNED NOT NULL DEFAULT 30');
        await conn.query('ALTER TABLE customer_usage ADD COLUMN period_renew DECIMAL(18, 2) NOT NULL DEFAULT 0 AFTER period_volume, ADD COLUMN counting_from DATETIME NULL AFTER period_ends');
        // A month becomes 30 days for each player; anything shorter keeps its length.
        await conn.query('UPDATE tier_welcome_month SET planned_days = LEAST(30, GREATEST(1, DATEDIFF(planned_ends_on, planned_starts_on) + 1)) WHERE planned_starts_on IS NOT NULL');
      }
      // One that is on, or was the last: the players it has had keep the dates they were shown.
      const { toEasternWallTime } = require('../easternTime');
      const [rooms] = await conn.query(`SELECT game_room_id AS room, tier, restarts, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started, DATE_FORMAT(ends_on, '%Y-%m-%d') AS ends_on,
          DATE_FORMAT(LEAST(COALESCE(ended_at, ends_at), ends_at), '%Y-%m-%d %H:%i:%s') AS ended, GREATEST(1, DATEDIFF(ends_on, started_at) + 1) AS days, enabled
        FROM tier_welcome_month WHERE started_at IS NOT NULL AND ends_at IS NOT NULL AND ends_on IS NOT NULL`);
      for (const room of rooms) {
        const [from, to] = [room.started, room.ended].map((at) => toEasternWallTime(`${at.replace(' ', 'T')}Z`));
        // Its last day: the one before the midnight it ended at, or the day it was stopped.
        const lastDay = to.endsWith('00:00:00') ? room.ends_on : to.slice(0, 10);
        await conn.query(
          `INSERT IGNORE INTO free_tier_players (game_room_id, phone, program_started_at, tier, restarts, days, from_eastern, to_eastern, ends_on, starts_at, ends_at, reminded_at, ended_told_at)
           SELECT game_room_id, phone, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM applications WHERE game_room_id = ? AND status = 'approved'`,
          [room.started, room.tier, room.restarts, room.days, from, to, lastDay, room.started, room.ended, Number(room.enabled) ? null : room.ended, Number(room.enabled) ? null : room.ended, room.room],
        );
        await conn.query('UPDATE tier_welcome_month SET days = ? WHERE game_room_id = ?', [Math.min(30, room.days), room.room]);
      }
      await conn.query(`INSERT IGNORE INTO customer_usage (phone, game_room_id) SELECT DISTINCT phone, game_room_id FROM free_tier_players`);
      await conn.query("UPDATE customer_usage SET tier_day = ''");
    },
  },
  {
    // When the app was last opened from its icon (UTC): a deleted icon is never reported, so the
    // Home Screen pop-up comes back once this is old (homeScreen.js).
    id: '084_home_screen_opened',
    async up(conn) {
      const [columns] = await conn.query("SHOW COLUMNS FROM customer_home_screen LIKE 'opened_at'");
      if (columns.length) return;
      await conn.query('ALTER TABLE customer_home_screen ADD COLUMN opened_at DATETIME NULL');
      await conn.query('UPDATE customer_home_screen SET opened_at = UTC_TIMESTAMP()');
    },
  },
  {
    // What a basic user may open, chosen by the game room's master (staffAccess.js). NULL is everything.
    id: '085_basic_user_access',
    async up(conn) {
      const [columns] = await conn.query("SHOW COLUMNS FROM basic_users LIKE 'access_areas'");
      if (!columns.length) await conn.query('ALTER TABLE basic_users ADD COLUMN access_areas VARCHAR(255) NULL');
    },
  },
  {
    // Players who ask for another phone number, and the changes made (phoneChange.js, movedPhones.js).
    // One request at a time per player, and per new number.
    id: '086_player_phone_changes',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS player_phone_changes (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        old_phone VARCHAR(20) NOT NULL,
        new_phone VARCHAR(20) NOT NULL,
        asked_room_id INT UNSIGNED NOT NULL,
        status ENUM('pending', 'approved', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending',
        created_at_utc DATETIME NOT NULL,
        decided_at_utc DATETIME NULL,
        decided_by VARCHAR(255) NULL,
        waiting_old VARCHAR(20) GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN old_phone END) STORED,
        waiting_new VARCHAR(20) GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN new_phone END) STORED,
        UNIQUE KEY uq_phone_change_old (waiting_old),
        UNIQUE KEY uq_phone_change_new (waiting_new),
        KEY idx_phone_change_old (old_phone, status),
        KEY idx_phone_change_new (new_phone, status)
      )`);
    },
  },
  {
    // Each game room answers for itself (user, 2026-12-30): one request per room of the player.
    id: '087_phone_changes_per_room',
    async up(conn) {
      await conn.query(`ALTER TABLE player_phone_changes
        DROP INDEX uq_phone_change_old, DROP INDEX uq_phone_change_new,
        ADD UNIQUE KEY uq_phone_change_old_room (waiting_old, asked_room_id),
        ADD UNIQUE KEY uq_phone_change_new_room (waiting_new, asked_room_id)`);
    },
  },
  {
    // The game account form the staff send in the chat: which form a message is, and what the
    // player ticked and wrote on it. One form can be sent in once.
    id: '088_chat_request_forms',
    async up(conn) {
      await conn.query('ALTER TABLE support_messages ADD COLUMN request_card VARCHAR(10) NULL');
      await conn.query(`ALTER TABLE game_account_requests
        ADD COLUMN needs VARCHAR(80) NULL,
        ADD COLUMN player_note VARCHAR(200) NULL,
        ADD COLUMN chat_message_id BIGINT UNSIGNED NULL,
        ADD UNIQUE KEY uq_game_account_chat (chat_message_id)`);
    },
  },
  {
    // A basic user calls a manager into a chat; the supervisor who helped writes the report.
    id: '089_chat_help_requests',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS chat_help_requests (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        customer_phone VARCHAR(20) NULL,
        anonymous_session_id CHAR(36) NULL,
        player_name VARCHAR(255) NULL,
        asked_by_id BIGINT UNSIGNED NOT NULL,
        asked_by_name VARCHAR(255) NOT NULL,
        note VARCHAR(300) NULL,
        status ENUM('open', 'done', 'cancelled') NOT NULL DEFAULT 'open',
        open_mark VARCHAR(80) NULL,
        issue VARCHAR(1000) NULL,
        actions VARCHAR(1000) NULL,
        finished_by_id BIGINT UNSIGNED NULL,
        finished_by_name VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        finished_at TIMESTAMP NULL,
        UNIQUE KEY uq_chat_help_open (open_mark),
        KEY idx_chat_help_room (game_room_id, status, id)
      )`);
    },
  },
  {
    // A master may now tick many more pages for a basic user.
    id: '090_longer_basic_user_access',
    async up(conn) {
      await conn.query('ALTER TABLE basic_users MODIFY COLUMN access_areas VARCHAR(1000) NULL');
    },
  },
  {
    // The free points games (miniGames.js). `points` is what the player has (converted when $1 becomes
    // another number of points), `earned_points` stays what was won, for the weekly limit, and
    // `seen_points` is how far the run itself got. Only Freeplay Kingz (room 1) has these games
    // for now (free_games in roomFeatures.js), and starts with points on.
    id: '091_mini_games',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS mini_game_settings (
        game_room_id INT UNSIGNED PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        limits JSON NOT NULL,
        updated_by VARCHAR(255) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_mini_game_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS mini_game_runs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        run_id CHAR(36) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        game VARCHAR(40) NOT NULL,
        week_start DATE NOT NULL,
        points INT UNSIGNED NOT NULL DEFAULT 0,
        earned_points INT UNSIGNED NOT NULL DEFAULT 0,
        seen_points INT UNSIGNED NOT NULL DEFAULT 0,
        ended TINYINT(1) NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mini_game_runs_run (run_id),
        KEY idx_mini_game_runs_player (game_room_id, phone, week_start),
        KEY idx_mini_game_runs_week (game_room_id, week_start),
        CONSTRAINT fk_mini_game_runs_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`INSERT IGNORE INTO mini_game_settings (game_room_id, enabled, limits)
        SELECT id, 1, '{"Bronze":500,"Silver":1000,"Gold":1500,"Diamond":2500}' FROM game_rooms WHERE id = 1`);
    },
  },
  {
    // A tier set by hand can also move a player up (1). The ones set before only hold down (0).
    id: '092_tier_by_hand_up',
    async up(conn) {
      const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'customer_usage' AND column_name = 'tier_override_up'`
      );
      if (rows.length === 0) await conn.query('ALTER TABLE customer_usage ADD COLUMN tier_override_up TINYINT(1) NOT NULL DEFAULT 0 AFTER tier_override');
    },
  },
  {
    // A week's points of the free games are claimed together once the meter is full (miniGames.js).
    // What was won before is in the balance already: it counts as claimed.
    id: '093_mini_games_claim',
    async up(conn) {
      const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'mini_game_runs' AND column_name = 'claimed_at'`
      );
      if (rows.length === 0) await conn.query('ALTER TABLE mini_game_runs ADD COLUMN full_at DATETIME NULL, ADD COLUMN claimed_at DATETIME NULL');
      await conn.query('UPDATE mini_game_runs SET full_at = created_at, claimed_at = created_at WHERE points > 0 AND claimed_at IS NULL');
    },
  },
  {
    // Which level of a game a run was for: each level of Perk Pop gives its point once a week.
    id: '094_mini_game_level',
    async up(conn) {
      const [rows] = await conn.query(
        `SELECT 1 FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'mini_game_runs' AND column_name = 'level'`
      );
      if (rows.length === 0) await conn.query('ALTER TABLE mini_game_runs ADD COLUMN level TINYINT UNSIGNED NULL AFTER game');
    },
  },
  {
    // The 30-day rule (disableRule.js): when a member's first 30 days began, so that leaving and coming
    // back gives no new ones, and when a master account last opened their account by hand.
    id: '095_account_clocks',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS account_clocks (
        phone VARCHAR(20) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        counts_from_utc DATETIME NULL,
        opened_at_utc DATETIME NULL,
        opened_by VARCHAR(255) NULL,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_account_clocks_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
      // The rule is asked on every request of a player, and looks for the refund of each deposit.
      const [indexes] = await conn.query(
        `SELECT 1 FROM information_schema.statistics
         WHERE table_schema = DATABASE() AND table_name = 'payfe_transactions' AND index_name = 'idx_payfe_refund_of' LIMIT 1`,
      );
      if (!indexes.length) await conn.query('CREATE INDEX idx_payfe_refund_of ON payfe_transactions (refund_of_reference_id)');
      // Whoever has left already must not get a new start either.
      await conn.query(`INSERT IGNORE INTO account_clocks (phone, game_room_id, counts_from_utc)
        SELECT phone, game_room_id, COALESCE(signed_up_at_utc, submitted_at) FROM applications WHERE left_at IS NOT NULL`);
    },
  },
  {
    // Whoever signs up from now on must verify their birthday before anything free (bonusRules.js).
    // Everyone who is here already does not: 0 for them, 1 for every new row.
    id: '096_new_player_checks',
    async up(conn) {
      const [columns] = await conn.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'id_needed' LIMIT 1");
      if (!columns.length) await conn.query('ALTER TABLE applications ADD COLUMN id_needed TINYINT(1) NOT NULL DEFAULT 0');
      await conn.query('ALTER TABLE applications ALTER COLUMN id_needed SET DEFAULT 1');
      // What kind each phone number is (internetNumbers.js). The column is not called phone: a
      // player who changes their number does not take this along.
      await conn.query(`CREATE TABLE IF NOT EXISTS phone_kinds (
        number VARCHAR(20) NOT NULL PRIMARY KEY,
        line_type VARCHAR(20) NOT NULL,
        carrier VARCHAR(120) NULL,
        checked_at_utc DATETIME NOT NULL
      )`);
      // Players with an internet number: when the master account was told, and whether they stay.
      await conn.query(`CREATE TABLE IF NOT EXISTS internet_numbers (
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        found_at_utc DATETIME NOT NULL,
        kept_by VARCHAR(255) NULL,
        kept_at_utc DATETIME NULL,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_internet_numbers_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // Who has seen "Diamond status unlocked" in which game room (diamondShow.js).
    id: '097_diamond_shows',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS diamond_shows (
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        seen_at_utc DATETIME NOT NULL,
        PRIMARY KEY (phone, game_room_id),
        CONSTRAINT fk_diamond_shows_member FOREIGN KEY (phone, game_room_id) REFERENCES applications(phone, game_room_id) ON DELETE CASCADE
      )`);
    },
  },
  // A supervisor whom a grandmaster lets help in more game rooms than their own (staffRooms.js).
  {
    id: '098_supervisor_rooms',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS supervisor_rooms (
        supervisor_id BIGINT UNSIGNED NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        assigned_by VARCHAR(255) NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (supervisor_id, game_room_id),
        CONSTRAINT fk_supervisor_rooms_person FOREIGN KEY (supervisor_id) REFERENCES supervisors(id) ON DELETE CASCADE,
        CONSTRAINT fk_supervisor_rooms_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id) ON DELETE CASCADE
      )`);
    },
  },
  {
    // "Request Account" on the sign-up form: kept until the player types the text code.
    id: '099_signup_wants_account',
    async up(conn) {
      await conn.query('ALTER TABLE signup_sessions ADD COLUMN wants_account TINYINT(1) NOT NULL DEFAULT 0');
    },
  },
  {
    // Promos that skip the $25 limit of Bronze players: their points are not counted in it (see bonusRules.js).
    id: '100_promos_outside_limit',
    async up(conn) {
      await conn.query('ALTER TABLE promo_awards ADD COLUMN outside_limit TINYINT(1) NOT NULL DEFAULT 0');
      await conn.query('ALTER TABLE feed_comment_awards ADD COLUMN outside_limit TINYINT(1) NOT NULL DEFAULT 0');
      await conn.query('ALTER TABLE feed_comment_rewards ADD COLUMN no_limit TINYINT(1) NOT NULL DEFAULT 0');
    },
  },
  {
    // Deposits count before PayFe's fees from the moment this is installed (payfeRewards.js). What was
    // counted until then stays; a game room added later counts before fees from its first deposit.
    id: '101_deposits_before_fees',
    async up(conn) {
      await conn.query("ALTER TABLE game_room_payfe_rewards ADD COLUMN before_fees_from DATETIME NOT NULL DEFAULT '2000-01-01 00:00:00'");
      await conn.query('UPDATE game_room_payfe_rewards SET before_fees_from = UTC_TIMESTAMP()');
    },
  },
  {
    // The players' group chat (gameLounge.js): photos in its messages. On in Freeplay Kingz, which asked for it.
    id: '102_group_chat',
    async up(conn) {
      await conn.query(`ALTER TABLE lounge_messages ADD COLUMN image_key VARCHAR(80) NULL, ADD COLUMN image_type VARCHAR(40) NULL,
        ADD COLUMN image_width SMALLINT UNSIGNED NULL, ADD COLUMN image_height SMALLINT UNSIGNED NULL`);
      await conn.query("INSERT IGNORE INTO game_room_features (game_room_id, feature_key, enabled) SELECT id, 'group_chat', 1 FROM game_rooms WHERE id = 1");
    },
  },
  {
    // The leaderboard after the Daily Spin (leaderboard.js). On in Freeplay Kingz, which asked for it.
    id: '103_leaderboard',
    async up(conn) {
      await conn.query("INSERT IGNORE INTO game_room_features (game_room_id, feature_key, enabled) SELECT id, 'leaderboard', 1 FROM game_rooms WHERE id = 1");
    },
  },
  {
    // Points a grandmaster gives by hand (manualPoints.js). request_key: the same tap counts once.
    id: '104_manual_points',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS manual_points (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        points INT UNSIGNED NOT NULL,
        note VARCHAR(120) NOT NULL DEFAULT '',
        status ENUM('given', 'taken_back') NOT NULL DEFAULT 'given',
        given_by VARCHAR(255) NOT NULL,
        request_key VARCHAR(64) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        taken_back_by VARCHAR(255) NULL,
        taken_back_at DATETIME NULL,
        UNIQUE KEY uq_manual_points_request (request_key),
        KEY idx_manual_points_player (phone, game_room_id),
        KEY idx_manual_points_room (game_room_id, created_at),
        CONSTRAINT fk_manual_points_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // The monthly leaderboard (monthlyBoard.js). On in Freeplay Kingz, but it waits for the grandmaster's points.
    id: '105_monthly_board',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS monthly_board_settings (
        game_room_id INT UNSIGNED PRIMARY KEY,
        contributors JSON NOT NULL,
        free_points JSON NOT NULL,
        first_month CHAR(7) NOT NULL,
        updated_by VARCHAR(255) NULL,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_monthly_board_settings_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS monthly_boards (
        game_room_id INT UNSIGNED NOT NULL,
        month CHAR(7) NOT NULL,
        won INT UNSIGNED NOT NULL DEFAULT 0,
        players INT UNSIGNED NOT NULL DEFAULT 0,
        claimed INT UNSIGNED NOT NULL DEFAULT 0,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, month),
        CONSTRAINT fk_monthly_boards_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS monthly_board_winners (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        month CHAR(7) NOT NULL,
        list ENUM('contributors', 'free_points') NOT NULL,
        place TINYINT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        name VARCHAR(255) NOT NULL,
        value DECIMAL(14, 2) NOT NULL,
        points INT UNSIGNED NOT NULL,
        status ENUM('held', 'given', 'none') NOT NULL,
        given_at DATETIME NULL,
        UNIQUE KEY uq_monthly_board_winners_place (game_room_id, month, list, place),
        KEY idx_monthly_board_winners_player (phone, game_room_id),
        CONSTRAINT fk_monthly_board_winners_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`CREATE TABLE IF NOT EXISTS monthly_board_seen (
        game_room_id INT UNSIGNED NOT NULL,
        month CHAR(7) NOT NULL,
        phone VARCHAR(20) NOT NULL,
        seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (game_room_id, month, phone),
        KEY idx_monthly_board_seen_player (phone, game_room_id),
        CONSTRAINT fk_monthly_board_seen_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query("INSERT IGNORE INTO game_room_features (game_room_id, feature_key, enabled) SELECT id, 'monthly_board', 1 FROM game_rooms WHERE id = 1");
    },
  },
  {
    // Every mini game a player started, also for practice, for the grandmaster's numbers (miniGameNumbers.js).
    // It never touches points. Games from before this only have the ones for points, without their time (NULL).
    id: '106_mini_game_plays',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS mini_game_plays (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        play_id CHAR(36) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        game VARCHAR(40) NOT NULL,
        level TINYINT UNSIGNED NULL,
        for_points TINYINT(1) NOT NULL,
        seconds INT UNSIGNED NULL DEFAULT 0,
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mini_game_plays_play (play_id),
        KEY idx_mini_game_plays_room (game_room_id, started_at),
        KEY idx_mini_game_plays_player (phone, game_room_id),
        CONSTRAINT fk_mini_game_plays_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
      await conn.query(`INSERT IGNORE INTO mini_game_plays (play_id, game_room_id, phone, game, level, for_points, seconds, started_at, last_at)
        SELECT run_id, game_room_id, phone, game, level, 1, NULL, created_at, created_at FROM mini_game_runs WHERE game <> 'weekly-claim' ORDER BY id`);
    },
  },
  {
    // The flame next to the heart on a Community Feed post (communityFeed.js); kept like feed_likes.
    id: '107_feed_fires',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS feed_fires (
        post_id BIGINT UNSIGNED NOT NULL,
        liker_key VARCHAR(40) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (post_id, liker_key)
      )`);
    },
  },
  {
    // A player waited 5 minutes for an answer (chatStrikes.js): one row per basic user who was online, or one
    // with basic_user_id 0 when nobody was. The player is only reached through the message.
    id: '108_chat_strikes',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS chat_strikes (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        message_id BIGINT UNSIGNED NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        basic_user_id BIGINT UNSIGNED NOT NULL,
        staff_name VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        removed_at DATETIME NULL,
        removed_by VARCHAR(255) NULL,
        UNIQUE KEY uq_chat_strikes (message_id, basic_user_id),
        KEY idx_chat_strikes_room (game_room_id, created_at)
      )`);
    },
  },
  {
    // Points that went along when a grandmaster put a player in another game room (roomAssign.js): one row in
    // each room, below zero where they came from. other_room_id has no key: that room may be deleted later.
    id: '109_moved_points',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS moved_points (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        game_room_id INT UNSIGNED NOT NULL,
        phone VARCHAR(20) NOT NULL,
        points BIGINT NOT NULL,
        other_room_id INT UNSIGNED NOT NULL,
        moved_by VARCHAR(255) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_moved_points_player (phone, game_room_id),
        CONSTRAINT fk_moved_points_room FOREIGN KEY (game_room_id) REFERENCES game_rooms(id)
      )`);
    },
  },
  {
    // Who took a player out of a game room (inactiveAccounts.js). Empty for a player who left by themselves.
    id: '110_removed_by',
    async up(conn) {
      const [columns] = await conn.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'applications' AND column_name = 'removed_by' LIMIT 1");
      if (!columns.length) await conn.query('ALTER TABLE applications ADD COLUMN removed_by VARCHAR(255) NULL');
    },
  },
  {
    // Phone numbers that can no longer be used (bans.js). `rooms` holds the game rooms the ban took them out of.
    id: '111_banned_phones',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS banned_phones (
        phone VARCHAR(20) NOT NULL PRIMARY KEY,
        name VARCHAR(255) NULL,
        reason VARCHAR(255) NOT NULL DEFAULT '',
        rooms JSON NOT NULL,
        banned_by VARCHAR(255) NOT NULL,
        banned_at_utc DATETIME NOT NULL
      )`);
    },
  },
  {
    // The weekend nights without requests (requestHours.js) are for Damian's game room, Freeplay Kingz; the others can switch them on.
    id: '112_weekend_away',
    async up(conn) {
      await conn.query("INSERT IGNORE INTO game_room_features (game_room_id, feature_key, enabled) SELECT id, 'weekend_away', 1 FROM game_rooms WHERE id = 1");
    },
  },
  {
    // A grandmaster asks the supervisor why a case took long, and the answer (reportExplanations.js).
    id: '113_report_explanations',
    async up(conn) {
      const [columns] = await conn.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'chat_help_requests' AND column_name = 'explain_asked_at' LIMIT 1");
      if (!columns.length) await conn.query(`ALTER TABLE chat_help_requests
        ADD COLUMN explain_asked_at TIMESTAMP NULL, ADD COLUMN explain_asked_by_id BIGINT UNSIGNED NULL, ADD COLUMN explain_asked_by_name VARCHAR(255) NULL,
        ADD COLUMN explain_note VARCHAR(300) NULL, ADD COLUMN explanation VARCHAR(1000) NULL, ADD COLUMN explained_at TIMESTAMP NULL`);
    },
  },
  {
    // A request that waited 10 minutes for a supervisor (supervisorStrikes.js). supervisor_id 0: nobody was online.
    id: '114_supervisor_strikes',
    async up(conn) {
      await conn.query(`CREATE TABLE IF NOT EXISTS supervisor_strikes (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        kind VARCHAR(10) NOT NULL,
        ref VARCHAR(60) NOT NULL,
        game_room_id INT UNSIGNED NOT NULL,
        supervisor_id BIGINT UNSIGNED NOT NULL,
        staff_name VARCHAR(255) NOT NULL,
        asked_at DATETIME NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        removed_at DATETIME NULL,
        removed_by VARCHAR(255) NULL,
        UNIQUE KEY uq_supervisor_strikes (kind, ref, supervisor_id),
        KEY idx_supervisor_strikes_room (game_room_id, created_at)
      )`);
    },
  },
];

async function migrateDatabase() {
  const conn = await db.getConnection();
  const lockName = `${process.env.DB_NAME || 'p4p'}:p4p:migrations`;

  try {
    const [lockRows] = await conn.query('SELECT GET_LOCK(?, 30) AS acquired', [lockName]);
    if (!lockRows[0]?.acquired) throw new Error('Could not acquire database migration lock.');

    await conn.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id VARCHAR(150) PRIMARY KEY,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    for (const migration of MIGRATIONS) {
      const [appliedRows] = await conn.query('SELECT id FROM schema_migrations WHERE id = ?', [migration.id]);
      if (appliedRows[0]) continue;

      await migration.up(conn);
      await conn.query('INSERT INTO schema_migrations (id) VALUES (?)', [migration.id]);
      console.log(`Applied database migration: ${migration.id}`);
    }
  } finally {
    try {
      await conn.query('SELECT RELEASE_LOCK(?)', [lockName]);
    } finally {
      conn.release();
    }
  }
}

module.exports = { migrateDatabase };

if (require.main === module) {
  migrateDatabase()
    .then(() => console.log('Database migrations are up to date.'))
    .catch((error) => {
      console.error('Database migration failed.', error);
      process.exitCode = 1;
    });
}