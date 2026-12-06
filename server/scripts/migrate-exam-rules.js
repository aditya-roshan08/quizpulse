// Migration script for exam rules (tests table columns + attempt_events table)
// Run with: npm run migrate:rules
// Safe to run twice: checks INFORMATION_SCHEMA before each ALTER (MySQL 8 has no ADD COLUMN IF NOT EXISTS)

const pool = require('../config/db');

async function columnExists(tableName, columnName) {
    const [rows] = await pool.query(
        `SELECT COUNT(*) as count FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
        [tableName, columnName]
    );
    return rows[0].count > 0;
}

async function tableExists(tableName) {
    const [rows] = await pool.query(
        `SELECT COUNT(*) as count FROM INFORMATION_SCHEMA.TABLES
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
        [tableName]
    );
    return rows[0].count > 0;
}

async function migrateExamRules() {
    let connection;
    try {
        console.log('Running migration: exam rules (tests columns + attempt_events table)...');
        connection = await pool.getConnection();

        // 1. Add leave_limit to tests table
        if (await columnExists('tests', 'leave_limit')) {
            console.log('✓ tests.leave_limit already exists, skipping');
        } else {
            await connection.execute(
                `ALTER TABLE tests ADD COLUMN leave_limit INT NOT NULL DEFAULT 1`
            );
            console.log('✓ Added tests.leave_limit');
        }

        // 2. Add idle_timeout_seconds to tests table
        if (await columnExists('tests', 'idle_timeout_seconds')) {
            console.log('✓ tests.idle_timeout_seconds already exists, skipping');
        } else {
            await connection.execute(
                `ALTER TABLE tests ADD COLUMN idle_timeout_seconds INT NOT NULL DEFAULT 120`
            );
            console.log('✓ Added tests.idle_timeout_seconds');
        }

        // 3. Add submit_reason to attempts table
        if (await columnExists('attempts', 'submit_reason')) {
            console.log('✓ attempts.submit_reason already exists, skipping');
        } else {
            await connection.execute(
                `ALTER TABLE attempts ADD COLUMN submit_reason ENUM('manual','time_up','left_page','idle') NULL`
            );
            console.log('✓ Added attempts.submit_reason');
        }

        // 4. Create attempt_events table if it doesn't exist (with updated enum)
        // Also expand enum if table exists but enum is missing values
        const [eventCols] = await connection.execute('DESCRIBE attempt_events');
        const eventTypeCol = eventCols.find(c => c.Field === 'event_type');
        const currentEnum = eventTypeCol?.Type || '';
        const requiredEnums = ["'left_page'", "'idle_warning'", "'idle_timeout'"];
        const hasAllEnums = requiredEnums.every(e => currentEnum.includes(e));

        if (await tableExists('attempt_events')) {
            if (hasAllEnums) {
                console.log('✓ attempt_events table exists with correct enum, skipping');
            } else {
                // Expand the enum using ALTER TABLE MODIFY COLUMN
                await connection.execute(`
                    ALTER TABLE attempt_events
                    MODIFY COLUMN event_type ENUM('left_page','idle_warning','idle_timeout') NOT NULL
                `);
                console.log('✓ Expanded attempt_events.event_type enum to include idle_warning, idle_timeout');
            }
        } else {
            await connection.execute(`
                CREATE TABLE attempt_events (
                    event_id INT AUTO_INCREMENT PRIMARY KEY,
                    attempt_id INT NOT NULL,
                    event_type ENUM('left_page','idle_warning','idle_timeout') NOT NULL,
                    away_seconds INT NOT NULL DEFAULT 0,
                    occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (attempt_id) REFERENCES attempts(attempt_id) ON DELETE CASCADE,
                    INDEX idx_attempt_events_attempt (attempt_id)
                )
            `);
            console.log('✓ Created attempt_events table');
        }

        // Verify all columns exist
        const [testsCols] = await connection.execute('DESCRIBE tests');
        console.log('\ntests table columns:');
        testsCols.forEach(col => {
            if (['leave_limit', 'idle_timeout_seconds'].includes(col.Field)) {
                console.log(`  ${col.Field}: ${col.Type} ${col.Null === 'NO' ? 'NOT NULL' : ''} ${col.Key ? `(${col.Key})` : ''} ${col.Default ? `DEFAULT ${col.Default}` : ''}`);
            }
        });

        const [attemptsCols] = await connection.execute('DESCRIBE attempts');
        console.log('\nattempts table columns (new):');
        attemptsCols.forEach(col => {
            if (col.Field === 'submit_reason') {
                console.log(`  ${col.Field}: ${col.Type} ${col.Null === 'NO' ? 'NOT NULL' : ''} ${col.Key ? `(${col.Key})` : ''} ${col.Default ? `DEFAULT ${col.Default}` : ''}`);
            }
        });

        if (await tableExists('attempt_events')) {
            const [eventCols] = await connection.execute('DESCRIBE attempt_events');
            console.log('\nattempt_events table structure:');
            eventCols.forEach(col => {
                console.log(`  ${col.Field}: ${col.Type} ${col.Null === 'NO' ? 'NOT NULL' : ''} ${col.Key ? `(${col.Key})` : ''} ${col.Default ? `DEFAULT ${col.Default}` : ''}`);
            });
        }

    } catch (err) {
        console.error('Migration failed:', err.message);
        process.exit(1);
    } finally {
        if (connection) connection.release();
        await pool.end();
    }
}

migrateExamRules();