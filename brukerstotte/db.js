// db.js
// Denne filen oppretter og kobler til SQLite-databasen for brukerstøttesystemet.

// Importerer sqlite3-biblioteket for å kunne jobbe med databasen.
const sqlite3 = require('sqlite3').verbose();

// Åpner (eller lager) databasefilen "brukerstotte.db" i samme mappe som prosjektet.
const db = new sqlite3.Database('./brukerstotte.db', (err) => {
    if (err) {
        // Skriver ut feilmelding i konsollen hvis tilkoblingen mislykkes.
        console.error('Kunne ikke koble til databasen:', err.message);
    } else {
        // Bekrefter at tilkoblingen til databasen fungerer.
        console.log('Koblet til SQLite-databasen.');
    }
});

// Kjører SQL-kommandoene i rekkefølge slik at tabellen er klar før den brukes.
db.serialize(() => {
    // Lager tabellen "saker" hvis den ikke finnes fra før.
    // Kolonner:
    // - id: unikt nummer for hver sak (øker automatisk)
    // - author_name: navnet på personen som opprettet saken
    // - title: kort overskrift på problemet
    // - description: detaljert beskrivelse av problemet
    // - status: status på saken ('Ny', 'Under arbeid', 'Lukket')
    // - created_at: dato og klokkeslett da saken ble opprettet
    // - closed_at: dato og klokkeslett da saken ble lukket (NULL så lenge saken er åpen)
    db.run(`
      CREATE TABLE IF NOT EXISTS saker (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        author_name TEXT NOT NULL DEFAULT 'Ukjent',
        title TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'Ny',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        closed_at TEXT
      )
    `);

    // Oppdaterer en eksisterende database ved å legge til kolonnen "author_name" hvis den mangler.
    db.run(
        "ALTER TABLE saker ADD COLUMN author_name TEXT NOT NULL DEFAULT 'Ukjent'",
        (err) => {
            // Ignorerer feilen hvis kolonnen allerede finnes i tabellen.
            if (err && !err.message.includes('duplicate column name')) {
                console.error('Kunne ikke legge til author_name:', err.message);
            }
        }
    );

    // Oppdaterer en eksisterende database ved å legge til kolonnen "closed_at" hvis den mangler.
    db.run(
        "ALTER TABLE saker ADD COLUMN closed_at TEXT",
        (err) => {
            // Ignorerer feilen hvis kolonnen allerede finnes i tabellen.
            if (err && !err.message.includes('duplicate column name')) {
                console.error('Kunne ikke legge til closed_at:', err.message);
            }
        }
    );
});

// Eksporterer databasetilkoblingen slik at app.js kan bruke den.
module.exports = db;