// db.js
// Database initialization for the brukerstøtte (support ticket) system.
// Uses SQLite for simplicity: no separate DB server is required, and the
// file-based database is sufficient for the branch's data volume.

const sqlite3 = require('sqlite3').verbose();

// Open (or create) the SQLite database file in the project directory.
const db = new sqlite3.Database('./brukerstotte.db', (err) => {
    if (err) {
        console.error('Database connection failed:', err.message);
    } else {
        console.log('Connected to SQLite database.');
    }
});

// Create the "saker" (cases) table if it does not already exist.
// Status values: 'Ny', 'Under arbeid', 'Lukket'.
db.run(`
  CREATE TABLE IF NOT EXISTS saker (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'Ny',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

module.exports = db;