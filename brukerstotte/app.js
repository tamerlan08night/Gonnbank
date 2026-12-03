// app.js
// Hovedfilen for webserveren til brukerstøttesystemet (GrønnBank AS).
// Håndterer innlogging, registrering, sesjoner og administrasjon av saker.

// Importerer Express-rammeverket for å lage webserver og ruter.
const express = require('express');

// Importerer express-session for å huske innloggede brukere i nettleseren.
const session = require('express-session');

// Importerer innebygd crypto-modul for sikker sammenligning av passord-hasher.
const crypto = require('crypto');

// Importerer database og passord-hashing fra db.js.
const { db, hashPassword } = require('./db');

// Oppretter Express-applikasjonen.
const app = express();

// Portnummer og nettverksadresse som serveren lytter på.
const PORT = 8080;
const HOST = '0.0.0.0';

// Enkel sesjonslagring i SQLite slik at innloggingen overlever omstart av serveren.
class SqliteSessionStore extends session.Store {
    // Henter en lagret sesjon basert på sesjons-ID (sid).
    get(sid, callback) {
        const now = Date.now();
        db.get(
            'SELECT sess FROM sessions WHERE sid = ? AND expired > ?',
            [sid, now],
            (err, row) => {
                if (err) return callback(err);
                if (!row) return callback(null, null);
                try {
                    const data = JSON.parse(row.sess);
                    return callback(null, data);
                } catch (parseErr) {
                    return callback(parseErr);
                }
            }
        );
    }

    // Lagrer eller oppdaterer en sesjon i SQLite.
    set(sid, sess, callback) {
        const maxAge = sess.cookie && sess.cookie.maxAge ? sess.cookie.maxAge : 30 * 24 * 60 * 60 * 1000;
        const expired = Date.now() + maxAge;
        const serialized = JSON.stringify(sess);

        db.run(
            `INSERT INTO sessions (sid, sess, expired) VALUES (?, ?, ?)
                ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expired = excluded.expired`,
            [sid, serialized, expired],
            (err) => {
                if (callback) callback(err);
            }
        );
    }

    // Sletter en sesjon ved utlogging.
    destroy(sid, callback) {
        db.run('DELETE FROM sessions WHERE sid = ?', [sid], (err) => {
            if (callback) callback(err);
        });
    }
}

// Hjelpefunksjon som kontrollerer om innskrevet passord matcher lagret hash i databasen.
function verifyPassword(password, storedHash) {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    const [salt, originalHash] = parts;
    const derivedKey = crypto.scryptSync(password, salt, 64);
    const originalKey = Buffer.from(originalHash, 'hex');
    if (derivedKey.length !== originalKey.length) return false;
    return crypto.timingSafeEqual(derivedKey, originalKey);
}

// Setter EJS som malmotor for HTML-sider.
app.set('view engine', 'ejs');

// Gjør det mulig å lese data sendt inn fra HTML-skjemaer.
app.use(express.urlencoded({ extended: true }));

// Konfigurerer sesjonshåndtering med lang levetid (30 dager) lagret i SQLite.
app.use(
    session({
        store: new SqliteSessionStore(),
        secret: process.env.SESSION_SECRET || 'gronnbank-hemmelig-nokkel-endre-i-drift',
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            maxAge: 30 * 24 * 60 * 60 * 1000 // 30 dager i millisekunder
        }
    })
);

// Gjør innlogget bruker tilgjengelig i alle EJS-maler automatisk.
app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    next();
});

// Hjelpefunksjon som formaterer SQLite-datoer til lesbart norsk format.
app.locals.formatDato = (datoTekst) => {
    if (!datoTekst) return '—';
    const dato = new Date(datoTekst.replace(' ', 'T') + 'Z');
    if (Number.isNaN(dato.getTime())) return datoTekst;
    return dato.toLocaleString('nb-NO', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
};

// Middleware som krever at brukeren er innlogget før tilgang til saker gis.
function requireLogin(req, res, next) {
    if (!req.session.user) {
        return res.redirect('/login');
    }
    next();
}

// ---------------------------------------------------------------
// Rute: GET /login
// Viser innloggingssiden.
// ---------------------------------------------------------------
app.get('/login', (req, res) => {
    // Hvis brukeren allerede er logget inn, sendes vedkommende direkte til forsiden.
    if (req.session.user) {
        return res.redirect('/');
    }
    res.render('login', { error: null });
});

// ---------------------------------------------------------------
// Rute: POST /login
// Behandler innlogging med brukernavn og passord.
// ---------------------------------------------------------------
app.post('/login', (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.render('login', { error: 'Fyll inn både brukernavn og passord.' });
    }

    const cleanUsername = username.trim();

    db.get('SELECT * FROM users WHERE username = ?', [cleanUsername], (err, user) => {
        if (err) {
            console.error('Feil ved oppslag av bruker:', err.message);
            return res.status(500).send('Intern serverfeil');
        }

        // Sjekker at brukeren finnes og at passordet stemmer.
        if (!user || !verifyPassword(password, user.password_hash)) {
            return res.render('login', { error: 'Feil brukernavn eller passord.' });
        }

        // Lagrer brukerinfo i sesjonen slik at brukeren forblir innlogget.
        req.session.user = {
            id: user.id,
            username: user.username,
            role: user.role
        };

        res.redirect('/');
    });
});

// ---------------------------------------------------------------
// Rute: GET /register
// Viser registreringsskjema for nye vanlige brukere.
// ---------------------------------------------------------------
app.get('/register', (req, res) => {
    if (req.session.user) {
        return res.redirect('/');
    }
    res.render('register', { error: null });
});

// ---------------------------------------------------------------
// Rute: POST /register
// Oppretter en ny vanlig brukerkonto (rolle blir alltid 'user').
// ---------------------------------------------------------------
app.post('/register', (req, res) => {
    const { username, password, confirmPassword } = req.body;
    const cleanUsername = (username || '').trim();

    if (!cleanUsername || cleanUsername.length < 2) {
        return res.render('register', { error: 'Brukernavnet må være minst 2 tegn.' });
    }

    // Hindrer at vanlige brukere registrerer seg som 'admin'.
    if (cleanUsername.toLowerCase() === 'admin') {
        return res.render('register', { error: 'Brukernavnet «admin» er reservert.' });
    }

    if (!password || password.length < 4) {
        return res.render('register', { error: 'Passordet må være minst 4 tegn.' });
    }

    if (password !== confirmPassword) {
        return res.render('register', { error: 'Passordene er ikke like.' });
    }

    const passwordHash = hashPassword(password);

    // Oppretter kontoen med fast rolle 'user'.
    db.run(
        `INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'user')`,
        [cleanUsername, passwordHash],
        function (err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.render('register', { error: 'Dette brukernavnet er allerede i bruk.' });
                }
                console.error('Feil ved registrering av bruker:', err.message);
                return res.status(500).send('Intern serverfeil');
            }

            // Logger inn den nye brukeren automatisk etter registrering.
            req.session.user = {
                id: this.lastID,
                username: cleanUsername,
                role: 'user'
            };

            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Rute: POST /logout
// Logger ut brukeren og sletter sesjonen.
// ---------------------------------------------------------------
app.post('/logout', (req, res) => {
    req.session.destroy(() => {
        res.redirect('/login');
    });
});

// ---------------------------------------------------------------
// Rute: GET /
// Viser oversikt over saker med støtte for høy-prioritetsfilter,
// sortering ovenfra og ned etter prioritet og søk på tittel eller forfatter.
// ---------------------------------------------------------------
app.get('/', requireLogin, (req, res) => {
    const selectedPriority = req.query.priority === 'Høy' ? 'Høy' : 'Alle';
    const sortByPriorityDesc = req.query.sort === 'priority_desc';
    const searchQuery = (req.query.q || '').trim();

    const whereClauses = [];
    const params = [];

    // Filtrerer på høy prioritet hvis brukeren har valgt dette.
    if (selectedPriority === 'Høy') {
        whereClauses.push("priority = 'Høy'");
    }

    // Søker i både sakens tittel og navnet på den som opprettet saken.
    if (searchQuery !== '') {
        whereClauses.push('(LOWER(title) LIKE LOWER(?) OR LOWER(author_name) LIKE LOWER(?))');
        const pattern = `%${searchQuery}%`;
        params.push(pattern, pattern);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Sorterer fra høyest til lavest prioritet (Høy -> Middels -> Lav) når sort=priority_desc er aktivt.
    const orderBySql = sortByPriorityDesc
        ? "ORDER BY CASE priority WHEN 'Høy' THEN 1 WHEN 'Middels' THEN 2 WHEN 'Lav' THEN 3 ELSE 4 END ASC, created_at DESC"
        : 'ORDER BY created_at DESC';

    const query = `SELECT * FROM saker ${whereSql} ${orderBySql}`;

    db.all(query, params, (err, rows) => {
        if (err) {
            console.error('Feil ved henting av saker:', err.message);
            return res.status(500).send('Intern serverfeil');
        }

        // Teller hvor mange saker som har høy prioritet for rask oversikt i verktøylinjen.
        db.get("SELECT COUNT(*) AS count FROM saker WHERE priority = 'Høy'", [], (countErr, countRow) => {
            if (countErr) {
                console.error('Feil ved telling av saker med høy prioritet:', countErr.message);
                return res.status(500).send('Intern serverfeil');
            }

            res.render('index', {
                saker: rows,
                selectedPriority,
                sortByPriorityDesc,
                searchQuery,
                highPriorityCount: countRow ? countRow.count : 0
            });
        });
    });
});

// ---------------------------------------------------------------
// Rute: GET /new
// Viser skjema for å opprette ny sak.
// ---------------------------------------------------------------
app.get('/new', requireLogin, (req, res) => {
    res.render('new');
});

// ---------------------------------------------------------------
// Rute: POST /new
// Lagrer ny sak i databasen med innlogget brukers navn som forfatter
// og standard prioritet 'Middels' (kun admin kan sette høy prioritet).
// ---------------------------------------------------------------
app.post('/new', requireLogin, (req, res) => {
    const { title, description } = req.body;

    if (!title || title.trim() === '') {
        return res.status(400).send('Tittel er påkrevd');
    }

    // Bruker navnet til den innloggede kontoen som forfatter.
    const author = req.session.user.username;

    // Vanlige brukere får automatisk 'Middels' ved opprettelse.
    const defaultPriority = 'Middels';

    db.run(
        'INSERT INTO saker (author_name, title, description, status, priority) VALUES (?, ?, ?, ?, ?)',
        [author, title.trim(), description || '', 'Ny', defaultPriority],
        (err) => {
            if (err) {
                console.error('Feil ved lagring av ny sak:', err.message);
                return res.status(500).send('Intern serverfeil');
            }
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Rute: GET /edit/:id
// Viser detaljer og redigeringsskjema for én sak.
// ---------------------------------------------------------------
app.get('/edit/:id', requireLogin, (req, res) => {
    const id = req.params.id;

    db.get('SELECT * FROM saker WHERE id = ?', [id], (err, row) => {
        if (err) {
            console.error('Feil ved henting av sak:', err.message);
            return res.status(500).send('Intern serverfeil');
        }
        if (!row) {
            return res.status(404).send('Sak ikke funnet');
        }
        res.render('edit', { sak: row });
    });
});

// ---------------------------------------------------------------
// Rute: POST /edit/:id
// Oppdaterer en åpen sak. Lukkede saker ('Lukket') kan ikke endres.
// Kun 'admin' har lov til å endre prioritet på saken.
// ---------------------------------------------------------------
app.post('/edit/:id', requireLogin, (req, res) => {
    const id = req.params.id;
    const { title, description, status, priority } = req.body;
    const isAdmin = req.session.user && req.session.user.role === 'admin';

    db.get('SELECT * FROM saker WHERE id = ?', [id], (err, existing) => {
        if (err) {
            console.error('Feil ved oppslag av sak:', err.message);
            return res.status(500).send('Intern serverfeil');
        }
        if (!existing) {
            return res.status(404).send('Sak ikke funnet');
        }

        // Lukkede saker er endelige og kan ikke endres eller gjenåpnes.
        if (existing.status === 'Lukket') {
            return res.redirect('/');
        }

        if (!title || title.trim() === '') {
            return res.status(400).send('Tittel er påkrevd');
        }

        const allowedStatuses = ['Ny', 'Under arbeid', 'Lukket'];
        const nextStatus = allowedStatuses.includes(status) ? status : existing.status;

        // Kun administrator kan endre prioritet; vanlige brukere beholder eksisterende prioritet.
        const allowedPriorities = ['Lav', 'Middels', 'Høy'];
        const nextPriority = isAdmin && allowedPriorities.includes(priority)
            ? priority
            : (existing.priority || 'Middels');

        if (nextStatus === 'Lukket') {
            db.run(
                'UPDATE saker SET title = ?, description = ?, status = ?, priority = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ?',
                [title.trim(), description || '', nextStatus, nextPriority, id],
                (updateErr) => {
                    if (updateErr) {
                        console.error('Feil ved lukking av sak:', updateErr.message);
                        return res.status(500).send('Intern serverfeil');
                    }
                    res.redirect('/');
                }
            );
        } else {
            db.run(
                'UPDATE saker SET title = ?, description = ?, status = ?, priority = ? WHERE id = ?',
                [title.trim(), description || '', nextStatus, nextPriority, id],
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
// Hurtigknapp for å lukke en sak direkte fra oversikten.
// ---------------------------------------------------------------
app.post('/close/:id', requireLogin, (req, res) => {
    const id = req.params.id;

    db.run(
        'UPDATE saker SET status = ?, closed_at = CURRENT_TIMESTAMP WHERE id = ?',
        ['Lukket', id],
        (err) => {
            if (err) {
                console.error('Feil ved lukking av sak:', err.message);
                return res.status(500).send('Intern serverfeil');
            }
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Starter webserveren.
// ---------------------------------------------------------------
app.listen(PORT, HOST, () => {
    console.log(`Brukerstøttesystem kjører på http://${HOST}:${PORT}`);
});