// Migration script for attempt_events table
// Creates the table if it doesn't exist using existing db config
// Run with: npm run migrate:events

const pool = require('../config/db');

async function migrateAttemptEvents() {
    let connection;

    try {
        console.log('Running migration: attempt_events table...');

        // Get connection from pool
        connection = await pool.getConnection();

        // Create attempt_events table
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS attempt_events (
                event_id INT AUTO_INCREMENT PRIMARY KEY,
                attempt_id INT NOT NULL,
                event_type ENUM('left_page') NOT NULL,
                away_seconds INT NOT NULL,
                occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (attempt_id) REFERENCES attempts(attempt_id) ON DELETE CASCADE,
                INDEX idx_attempt_events_attempt (attempt_id)
            )
        `);

        console.log('✓ attempt_events table created (or already exists)');

        // Verify table exists
        const [tables] = await connection.execute(
            "SHOW TABLES LIKE 'attempt_events'"
        );

        if (tables.length > 0) {
            console.log('✓ Table verified in database');

            // Show table structure
            const [columns] = await connection.execute('DESCRIBE attempt_events');
            console.log('\nTable structure:');
            columns.forEach(col => {
                console.log(`  ${col.Field}: ${col.Type} ${col.Null === 'NO' ? 'NOT NULL' : ''} ${col.Key ? `(${col.Key})` : ''} ${col.Default ? `DEFAULT ${col.Default}` : ''}`);
            });
        }

    } catch (err) {
        console.error('Migration failed:', err.message);
        process.exit(1);
    } finally {
        if (connection) {
            connection.release();
        }
        await pool.end();
    }
}

// Run the migration
migrateAttemptEvents();