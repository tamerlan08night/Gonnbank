// db.js
// Denne filen oppretter og kobler til SQLite-databasen for brukerstøttesystemet.

// Importerer sqlite3-biblioteket for å jobbe med databasen.
const sqlite3 = require('sqlite3').verbose();

// Importerer innebygd crypto-modul for sikker hashing av passord.
const crypto = require('crypto');

// Åpner (eller lager) databasefilen "brukerstotte.db" i prosjektmappen.
const db = new sqlite3.Database('./brukerstotte.db', (err) => {
    if (err) {
        // Skriver ut feilmelding hvis tilkoblingen til databasen feiler.
        console.error('Kunne ikke koble til databasen:', err.message);
    } else {
        // Bekrefter tilkobling til databasen.
        console.log('Koblet til SQLite-databasen.');
    }
});

// Hjelpefunksjon som lager et tilfeldig salt og hasher passordet med scrypt.
function hashPassword(password) {
    // Lager 16 tilfeldige bytes som salt.
    const salt = crypto.randomBytes(16).toString('hex');
    // Lager en 64-byte hash av passord og salt.
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    // Returnerer salt og hash samlet med kolon som skilletegn.
    return `${salt}:${hash}`;
}

// Kjører databaseoppsettet i rekkefølge.
db.serialize(() => {
    // Tabell for brukerkontoer (én admin-konto og vanlige brukerkontoer).
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
                                             id INTEGER PRIMARY KEY AUTOINCREMENT,
                                             username TEXT NOT NULL UNIQUE,
                                             password_hash TEXT NOT NULL,
                                             role TEXT NOT NULL DEFAULT 'user',
                                             created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Tabell for lagring av innloggingsøkter i databasen (slik at brukeren ikke logges ut ved omstart).
    db.run(`
        CREATE TABLE IF NOT EXISTS sessions (
                                                sid TEXT PRIMARY KEY,
                                                sess TEXT NOT NULL,
                                                expired INTEGER NOT NULL
        )
    `);

    // Tabell for saker (tickets) med forfatter, prioritet, datoer og status.
    db.run(`
        CREATE TABLE IF NOT EXISTS saker (
                                             id INTEGER PRIMARY KEY AUTOINCREMENT,
                                             author_name TEXT NOT NULL DEFAULT 'Ukjent',
                                             title TEXT NOT NULL,
                                             description TEXT,
                                             status TEXT NOT NULL DEFAULT 'Ny',
                                             priority TEXT NOT NULL DEFAULT 'Middels',
                                             created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                                             closed_at TEXT
        )
    `);

    // Sikker oppdatering av eksisterende saker-tabell hvis author_name mangler.
    db.run(
        "ALTER TABLE saker ADD COLUMN author_name TEXT NOT NULL DEFAULT 'Ukjent'",
        (err) => {
            if (err && !err.message.includes('duplicate column name')) {
                console.error('Kunne ikke legge til author_name:', err.message);
            }
        }
    );

    // Sikker oppdatering av eksisterende saker-tabell hvis priority mangler.
    db.run(
        "ALTER TABLE saker ADD COLUMN priority TEXT NOT NULL DEFAULT 'Middels'",
        (err) => {
            if (err && !err.message.includes('duplicate column name')) {
                console.error('Kunne ikke legge til priority:', err.message);
            }
        }
    );

    // Sikker oppdatering av eksisterende saker-tabell hvis closed_at mangler.
    db.run(
        "ALTER TABLE saker ADD COLUMN closed_at TEXT",
        (err) => {
            if (err && !err.message.includes('duplicate column name')) {
                console.error('Kunne ikke legge til closed_at:', err.message);
            }
        }
    );

    // Oppretter én fast administrator-konto hvis den ikke finnes fra før.
    // Passordet kan overstyres med miljøvariabelen ADMIN_PASSWORD.
    const adminUsername = 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin1234!';
    const adminHash = hashPassword(adminPassword);

    db.run(
        `INSERT OR IGNORE INTO users (username, password_hash, role) VALUES (?, ?, 'admin')`,
        [adminUsername, adminHash],
        (err) => {
            if (err) {
                console.error('Kunne ikke opprette admin-konto:', err.message);
            }
        }
    );
});

// Eksporterer både databaseobjektet og passord-hjelpefunksjonen.
module.exports = { db, hashPassword };