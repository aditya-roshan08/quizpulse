-- QuizPulse Database Schema
-- Run this in MySQL to create all tables

CREATE DATABASE IF NOT EXISTS quizpulse;
USE quizpulse;

-- Users table
CREATE TABLE IF NOT EXISTS users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('student', 'admin') NOT NULL DEFAULT 'student',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Tests table
CREATE TABLE IF NOT EXISTS tests (
    test_id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    subject VARCHAR(100) NOT NULL,
    duration_min INT NOT NULL,
    created_by INT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    leave_limit INT NOT NULL DEFAULT 1 COMMENT 'Number of times a student may leave the test page before auto-submit (0=warn only, 1=submit immediately, etc.)',
    idle_timeout_seconds INT NOT NULL DEFAULT 120 COMMENT 'Seconds without activity before auto-submit (0=off)',
    FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE CASCADE
);

-- Questions table
CREATE TABLE IF NOT EXISTS questions (
    q_id INT AUTO_INCREMENT PRIMARY KEY,
    test_id INT NOT NULL,
    question_text TEXT NOT NULL,
    opt_a VARCHAR(500) NOT NULL,
    opt_b VARCHAR(500) NOT NULL,
    opt_c VARCHAR(500) NOT NULL,
    opt_d VARCHAR(500) NOT NULL,
    correct_option ENUM('A', 'B', 'C', 'D') NOT NULL,
    marks INT NOT NULL DEFAULT 1,
    FOREIGN KEY (test_id) REFERENCES tests(test_id) ON DELETE CASCADE
);

-- Attempts table
CREATE TABLE IF NOT EXISTS attempts (
    attempt_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    test_id INT NOT NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NULL,
    score DECIMAL(10, 2) DEFAULT 0,
    submit_reason ENUM('manual','time_up','left_page','idle') NULL COMMENT 'Why the attempt was submitted',
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    FOREIGN KEY (test_id) REFERENCES tests(test_id) ON DELETE CASCADE
);

-- Answers table
CREATE TABLE IF NOT EXISTS answers (
    answer_id INT AUTO_INCREMENT PRIMARY KEY,
    attempt_id INT NOT NULL,
    q_id INT NOT NULL,
    selected_option ENUM('A', 'B', 'C', 'D') NULL,
    is_marked BOOLEAN DEFAULT FALSE,
    FOREIGN KEY (attempt_id) REFERENCES attempts(attempt_id) ON DELETE CASCADE,
    FOREIGN KEY (q_id) REFERENCES questions(q_id) ON DELETE CASCADE,
    UNIQUE KEY uq_attempt_question (attempt_id, q_id)
);

-- Attempt Events table (for tracking tab switches / page leaves / idle events)
CREATE TABLE IF NOT EXISTS attempt_events (
    event_id INT AUTO_INCREMENT PRIMARY KEY,
    attempt_id INT NOT NULL,
    event_type ENUM('left_page','idle_warning','idle_timeout') NOT NULL,
    away_seconds INT NOT NULL DEFAULT 0,
    occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (attempt_id) REFERENCES attempts(attempt_id) ON DELETE CASCADE,
    INDEX idx_attempt_events_attempt (attempt_id)
);