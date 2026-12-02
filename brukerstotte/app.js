// app.js
// Hovedfilen for webserveren til brukerstøttesystemet (GrønnBank AS).
// Håndterer visning, oppretting, redigering og lukking av saker, samt datoer.

// Importerer Express-rammeverket for å lage webserver og ruter.
const express = require('express');

// Importerer databasetilkoblingen fra db.js.
const db = require('./db');

// Oppretter selve Express-applikasjonen.
const app = express();

// Portnummeret som nettsiden kjører på.
const PORT = 8080;

// Lytter på alle nettverksgrensesnitt (0.0.0.0) slik at andre maskiner i nettverket kan nå serveren.
const HOST = '0.0.0.0';

// Setter EJS som malmotor (template engine) for å vise dynamiske HTML-sider.
app.set('view engine', 'ejs');

// Gjør at serveren kan lese data som sendes inn fra HTML-skjemaer (POST-forespørsler).
app.use(express.urlencoded({ extended: true }));

// Hjelpefunksjon som gjør dato og klokkeslett fra SQLite penere å lese i nettleseren.
// Eksempel: "2026-12-02 10:15:00" -> "02.12.2026 kl. 10:15"
app.locals.formatDato = (datoTekst) => {
    // Returnerer strek hvis dato ikke finnes (for eksempel når saken ikke er lukket ennå).
    if (!datoTekst) return '—';

    // Gjør tekststrengen om til et JavaScript Date-objekt i UTC.
    const dato = new Date(datoTekst.replace(' ', 'T') + 'Z');

    // Hvis datoen ikke kan tolkes, returneres originalteksten slik den er.
    if (Number.isNaN(dato.getTime())) return datoTekst;

    // Formaterer dato og klokkeslett etter norsk tidsformat.
    return dato.toLocaleString('nb-NO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
};

// ---------------------------------------------------------------
// Rute: GET /
// Henter alle saker fra databasen og viser dem på forsiden (nyeste først).
// ---------------------------------------------------------------
app.get('/', (req, res) => {
    // Spør databasen etter alle rader i tabellen "saker", sortert etter nyeste først.
    db.all('SELECT * FROM saker ORDER BY created_at DESC', [], (err, rows) => {
        if (err) {
            // Logger feilen og sender HTTP 500 hvis noe går galt med databasen.
            console.error('Feil ved henting av saker:', err.message);
            return res.status(500).send('Intern serverfeil');
        }
        // Sender listen med saker (rows) til malen views/index.ejs og viser siden.
        res.render('index', { saker: rows });
    });
});

// ---------------------------------------------------------------
// Rute: GET /new
// Viser skjemaet for å registrere en ny sak.
// ---------------------------------------------------------------
app.get('/new', (req, res) => {
    // Viser HTML-siden views/new.ejs.
    res.render('new');
});

// ---------------------------------------------------------------
// Rute: POST /new
// Tar imot data fra skjemaet og lagrer en ny sak i databasen.
// Alle nye saker får automatisk status 'Ny' og opprettelsesdato nå.
// ---------------------------------------------------------------
app.post('/new', (req, res) => {
    // Henter ut navn, tittel og beskrivelse som brukeren skrev inn i skjemaet.
    const { author_name, title, description } = req.body;

    // Sjekker at tittel ikke er tom. Hvis den er tom, sendes feilmelding (HTTP 400).
    if (!title || title.trim() === '') {
        return res.status(400).send('Tittel er påkrevd');
    }

    // Fjerner ekstra mellomrom rundt navnet, eller bruker 'Ukjent' hvis feltet er tomt.
    const author = (author_name && author_name.trim() !== '')
        ? author_name.trim()
        : 'Ukjent';

    // Setter den nye saken inn i tabellen "saker" med status 'Ny'.
    // Kolonnen created_at fylles automatisk ut av databasen.
    db.run(
        'INSERT INTO saker (author_name, title, description, status) VALUES (?, ?, ?, ?)',
        [author, title.trim(), description || '', 'Ny'],
        (err) => {
            if (err) {
                // Logger feilen og returnerer HTTP 500 hvis lagringen feiler.
                console.error('Feil ved lagring av ny sak:', err.message);
                return res.status(500).send('Intern serverfeil');
            }
            // Sender brukeren tilbake til forsiden etter at saken er lagret.
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Rute: GET /edit/:id
// Henter én bestemt sak basert på ID og viser redigeringsskjemaet.
// ---------------------------------------------------------------
app.get('/edit/:id', (req, res) => {
    // Henter sakens ID fra nettadressen (for eksempel /edit/3 -> id = 3).
    const id = req.params.id;

    // Søker opp saken i databasen med riktig ID.
    db.get('SELECT * FROM saker WHERE id = ?', [id], (err, row) => {
        if (err) {
            console.error('Feil ved henting av sak:', err.message);
            return res.status(500).send('Intern serverfeil');
        }
        // Hvis ingen sak har denne ID-en, sendes HTTP 404 (ikke funnet).
        if (!row) {
            return res.status(404).send('Sak ikke funnet');
        }
        // Viser redigeringssiden views/edit.ejs med dataene for denne saken.
        res.render('edit', { sak: row });
    });
});

// ---------------------------------------------------------------
// Rute: POST /edit/:id
// Oppdaterer en sak i databasen.
// Hvis saken allerede er 'Lukket', tillates ikke endring av tittel eller beskrivelse.
// ---------------------------------------------------------------
app.post('/edit/:id', (req, res) => {
    // Henter sakens ID fra nettadressen.
    const id = req.params.id;

    // Henter nye verdier fra redigeringsskjemaet.
    const { title, description, status } = req.body;

    // Henter først eksisterende sak fra databasen for å sjekke nåværende status.
    db.get('SELECT * FROM saker WHERE id = ?', [id], (err, existing) => {
        if (err) {
            console.error('Feil ved oppslag av sak:', err.message);
            return res.status(500).send('Intern serverfeil');
        }
        if (!existing) {
            return res.status(404).send('Sak ikke funnet');
        }

        // Sjekker om saken allerede har status 'Lukket'.
        const wasClosed = existing.status === 'Lukket';

        // Bestemmer hvilken status saken skal ha etter lagring.
        const nextStatus = status || existing.status;

        // Bestemmer verdien for closed_at:
        // - Hvis saken endres til 'Lukket' nå, settes tidspunktet til nå.
        // - Hvis saken allerede var 'Lukket' og fortsatt er 'Lukket', beholdes gammel dato.
        // - Hvis saken åpnes igjen ('Ny' eller 'Under arbeid'), settes closed_at til null.
        const shouldSetClosedNow = nextStatus === 'Lukket' && !wasClosed;
        const shouldClearClosed = nextStatus !== 'Lukket';

        if (wasClosed) {
            // Når saken allerede er lukket, låses tittel og beskrivelse mot endring.
            if (shouldClearClosed) {
                // Hvis saken åpnes igjen, nullstilles closed_at.
                db.run(
                    'UPDATE saker SET status = ?, closed_at = NULL WHERE id = ?',
                    [nextStatus, id],
                    (updateErr) => {
                        if (updateErr) {
                            console.error('Feil ved gjenåpning av sak:', updateErr.message);
                            return res.status(500).send('Intern serverfeil');
                        }
                        res.redirect('/');
                    }
                );
            } else {
                // Beholder eksisterende status og closed_at uten å røre tekstfeltene.
                res.redirect('/');
            }
            return;
        }

        // Hvis saken ikke er lukket fra før, sjekker vi at tittel er fylt ut.
        if (!title || title.trim() === '') {
            return res.status(400).send('Tittel er påkrevd');
        }

        if (shouldSetClosedNow) {
            // Oppdaterer tekst og setter closed_at til nåværende tidspunkt når saken lukkes.
            db.run(
                'UPDATE saker SET title = ?, description = ?, status = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ?',
                [title.trim(), description || '', nextStatus, id],
                (updateErr) => {
                    if (updateErr) {
                        console.error('Feil ved oppdatering og lukking av sak:', updateErr.message);
                        return res.status(500).send('Intern serverfeil');
                    }
                    res.redirect('/');
                }
            );
        } else {
            // Oppdaterer tittel, beskrivelse og status for en åpen sak.
            db.run(
                'UPDATE saker SET title = ?, description = ?, status = ? WHERE id = ?',
                [title.trim(), description || '', nextStatus, id],
                (updateErr) => {
                    if (updateErr) {
                        console.error('Feil ved oppdatering av sak:', updateErr.message);
                        return res.status(500).send('Intern serverfeil');
                    }
                    res.redirect('/');
                }
            );
        }
    });
});

// ---------------------------------------------------------------
// Rute: POST /close/:id
// Hurtigknapp for å lukke en sak direkte fra forsiden (setter status til 'Lukket'
// og lagrer tidspunktet i closed_at).
// ---------------------------------------------------------------
app.post('/close/:id', (req, res) => {
    // Henter sakens ID fra nettadressen.
    const id = req.params.id;

    // Setter status til 'Lukket' og registrerer nåværende tidspunkt i closed_at.
    db.run(
        'UPDATE saker SET status = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['Lukket', id],
        (err) => {
            if (err) {
                console.error('Feil ved lukking av sak:', err.message);
                return res.status(500).send('Intern serverfeil');
            }
            // Går tilbake til oversikten på forsiden.
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Starter webserveren og lytter etter forespørsler på valgt port og IP.
// ---------------------------------------------------------------
app.listen(PORT, HOST, () => {
    console.log(`Brukerstøttesystem kjører på http://${HOST}:${PORT}`);
});