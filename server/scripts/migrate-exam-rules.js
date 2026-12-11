// Migration: Add exam rules columns to tests table and create attempt_events table
// Idempotent: safe to run multiple times

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const pool = require('../config/db');

async function runMigration() {
    console.log('Running migration: exam rules (tests columns + attempt_events table)...');

    try {
        // 1. Add leave_limit column to tests table if not exists
        const [leaveLimitCols] = await pool.query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tests' AND COLUMN_NAME = 'leave_limit'`
        );
        if (leaveLimitCols.length === 0) {
            await pool.query(
                `ALTER TABLE tests
                 ADD COLUMN leave_limit INT NOT NULL DEFAULT 1 COMMENT 'Number of times a student may leave the test page before auto-submit (0=warn only, 1=submit immediately, etc.)'`
            );
            console.log('  Added leave_limit column to tests table');
        } else {
            console.log('  leave_limit column already exists');
        }

        // 2. Add idle_timeout_seconds column to tests table if not exists
        const [idleTimeoutCols] = await pool.query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tests' AND COLUMN_NAME = 'idle_timeout_seconds'`
        );
        if (idleTimeoutCols.length === 0) {
            await pool.query(
                `ALTER TABLE tests
                 ADD COLUMN idle_timeout_seconds INT NOT NULL DEFAULT 120 COMMENT 'Seconds without activity before auto-submit (0=off)'`
            );
            console.log('  Added idle_timeout_seconds column to tests table');
        } else {
            console.log('  idle_timeout_seconds column already exists');
        }

        // 3. Add submit_reason column to attempts table if not exists
        const [submitReasonCols] = await pool.query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attempts' AND COLUMN_NAME = 'submit_reason'`
        );
        if (submitReasonCols.length === 0) {
            await pool.query(
                `ALTER TABLE attempts
                 ADD COLUMN submit_reason ENUM('manual','time_up','left_page','idle') NULL COMMENT 'Why the attempt was submitted'`
            );
            console.log('  Added submit_reason column to attempts table');
        } else {
            console.log('  submit_reason column already exists');
        }

        // 4. Create attempt_events table if not exists
        const [eventsTables] = await pool.query(
            `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'attempt_events'`
        );
        if (eventsTables.length === 0) {
            await pool.query(
                `CREATE TABLE attempt_events (
                    event_id INT AUTO_INCREMENT PRIMARY KEY,
                    attempt_id INT NOT NULL,
                    event_type ENUM('left_page','idle_warning','idle_timeout') NOT NULL,
                    away_seconds INT NOT NULL DEFAULT 0,
                    occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (attempt_id) REFERENCES attempts(attempt_id) ON DELETE CASCADE,
                    INDEX idx_attempt_events_attempt (attempt_id)
                )`
            );
            console.log('  Created attempt_events table');
        } else {
            console.log('  attempt_events table already exists');
        }

        console.log('Migration completed successfully');
        process.exit(0);
    } catch (err) {
        console.error('Migration failed:', err.message);
        process.exit(1);
    }
}

runMigration();