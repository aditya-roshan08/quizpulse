// Demo data seed script - creates 3 demo tests with 5 questions each
// Uses existing database connection from config/db.js and .env values
// Safe to run multiple times: checks if test with same title exists before inserting

const pool = require('../config/db');

// Demo test data
const demoTests = [
    {
        title: 'DBMS Fundamentals',
        subject: 'DBMS',
        duration_min: 15,
        questions: [
            {
                question_text: 'Which constraint ensures that every value in a column is unique and not NULL?',
                opt_a: 'UNIQUE',
                opt_b: 'PRIMARY KEY',
                opt_c: 'FOREIGN KEY',
                opt_d: 'CHECK',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which normal form removes partial dependency on a composite key?',
                opt_a: '1NF',
                opt_b: '2NF',
                opt_c: '3NF',
                opt_d: 'BCNF',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which SQL command removes all rows from a table but keeps its structure, and cannot be used with a WHERE clause?',
                opt_a: 'DELETE',
                opt_b: 'DROP',
                opt_c: 'TRUNCATE',
                opt_d: 'ALTER',
                correct_option: 'C',
                marks: 1
            },
            {
                question_text: 'In ACID properties, what does Isolation ensure?',
                opt_a: 'Data stays saved after a crash',
                opt_b: 'Concurrent transactions do not interfere with each other',
                opt_c: 'A transaction is completed fully or not at all',
                opt_d: 'Data always satisfies the table constraints',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which join returns all rows from the left table and the matching rows from the right table?',
                opt_a: 'INNER JOIN',
                opt_b: 'LEFT JOIN',
                opt_c: 'CROSS JOIN',
                opt_d: 'SELF JOIN',
                correct_option: 'B',
                marks: 1
            }
        ]
    },
    {
        title: 'HTML and CSS Basics',
        subject: 'Web Tech',
        duration_min: 10,
        questions: [
            {
                question_text: 'Which HTML tag creates a hyperlink?',
                opt_a: '<link>',
                opt_b: '<a>',
                opt_c: '<href>',
                opt_d: '<url>',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which CSS property changes the color of text?',
                opt_a: 'font-color',
                opt_b: 'color',
                opt_c: 'text-color',
                opt_d: 'foreground',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which CSS layout module is designed for one-dimensional layouts (a row or a column)?',
                opt_a: 'Grid',
                opt_b: 'Flexbox',
                opt_c: 'Float',
                opt_d: 'Table',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'What is the purpose of the viewport meta tag?',
                opt_a: 'To improve search engine ranking',
                opt_b: 'To scale the page correctly on mobile screens',
                opt_c: 'To load the page faster',
                opt_d: 'To cache the page',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which HTML5 element is meant for the main navigation links of a page?',
                opt_a: '<nav>',
                opt_b: '<menu>',
                opt_c: '<header>',
                opt_d: '<aside>',
                correct_option: 'A',
                marks: 1
            }
        ]
    },
    {
        title: 'React Fundamentals',
        subject: 'React',
        duration_min: 10,
        questions: [
            {
                question_text: 'Which hook manages state in a function component?',
                opt_a: 'useEffect',
                opt_b: 'useState',
                opt_c: 'useRef',
                opt_d: 'useMemo',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'What does JSX stand for?',
                opt_a: 'JavaScript XML',
                opt_b: 'Java Syntax Extension',
                opt_c: 'JSON XML',
                opt_d: 'JavaScript Extra',
                correct_option: 'A',
                marks: 1
            },
            {
                question_text: 'How is data passed from a parent component to a child component?',
                opt_a: 'Using state',
                opt_b: 'Using props',
                opt_c: 'Using refs',
                opt_d: 'Using keys',
                correct_option: 'B',
                marks: 1
            },
            {
                question_text: 'Which hook is used to run side effects after a component renders?',
                opt_a: 'useState',
                opt_b: 'useContext',
                opt_c: 'useEffect',
                opt_d: 'useReducer',
                correct_option: 'C',
                marks: 1
            },
            {
                question_text: 'What is the purpose of the key prop when rendering a list?',
                opt_a: 'To style each item',
                opt_b: 'To help React identify which items changed',
                opt_c: 'To pass data to child components',
                opt_d: 'To make items clickable',
                correct_option: 'B',
                marks: 1
            }
        ]
    }
];

async function seedDemoData() {
    let connection;

    try {
        // Get connection from pool
        connection = await pool.getConnection();

        // Find first admin user
        const [admins] = await connection.execute(
            'SELECT user_id FROM users WHERE role = ? LIMIT 1',
            ['admin']
        );

        if (admins.length === 0) {
            console.log('No admin user found. Please create an admin user first.');
            return;
        }

        const adminId = admins[0].user_id;
        console.log(`Found admin user (ID: ${adminId})`);

        let createdCount = 0;
        let skippedCount = 0;

        // Process each demo test
        for (const test of demoTests) {
            // Check if test with same title already exists
            const [existing] = await connection.execute(
                'SELECT test_id FROM tests WHERE title = ?',
                [test.title]
            );

            if (existing.length > 0) {
                console.log(`"${test.title}" already exists, skipped`);
                skippedCount++;
                continue;
            }

            // Insert test
            const [testResult] = await connection.execute(
                'INSERT INTO tests (title, subject, duration_min, created_by) VALUES (?, ?, ?, ?)',
                [test.title, test.subject, test.duration_min, adminId]
            );

            const testId = testResult.insertId;

            // Insert questions for this test
            for (const q of test.questions) {
                await connection.execute(
                    `INSERT INTO questions (test_id, question_text, opt_a, opt_b, opt_c, opt_d, correct_option, marks)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                    [testId, q.question_text, q.opt_a, q.opt_b, q.opt_c, q.opt_d, q.correct_option, q.marks]
                );
            }

            console.log(`Created "${test.title}" with ${test.questions.length} questions.`);
            createdCount++;
        }

        // Summary
        console.log('\n--- Seed Summary ---');
        console.log(`Tests created: ${createdCount}`);
        console.log(`Tests skipped (already exist): ${skippedCount}`);

    } catch (err) {
        console.error('Error seeding demo data:', err.message);
    } finally {
        // Release connection and close pool
        if (connection) {
            connection.release();
        }
        await pool.end();
    }
}

// Run the seed function
seedDemoData();