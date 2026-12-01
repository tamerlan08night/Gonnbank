// app.js
// Main application server for the brukerstøtte system.
// Provides CRUD operations for support cases (saker):
//   - List all cases
//   - Create a new case
//   - Edit an existing case (title, description, status)
//   - Close a case (set status to 'Lukket')

const express = require('express');
const db = require('./db');

const app = express();
const PORT = 8080;
const HOST = '0.0.0.0'; // Listen on all interfaces so the VM is reachable from the network.

// Configure EJS as the view engine.
app.set('view engine', 'ejs');

// Parse URL-encoded bodies (from HTML forms).
app.use(express.urlencoded({ extended: true }));

// ---------------------------------------------------------------
// Route: GET /
// Display a list of all cases, newest first.
// ---------------------------------------------------------------
app.get('/', (req, res) => {
    db.all('SELECT * FROM saker ORDER BY created_at DESC', [], (err, rows) => {
        if (err) {
            console.error('Query failed:', err.message);
            return res.status(500).send('Internal server error');
        }
        res.render('index', { saker: rows });
    });
});

// ---------------------------------------------------------------
// Route: GET /new
// Render the form for creating a new case.
// ---------------------------------------------------------------
app.get('/new', (req, res) => {
    res.render('new');
});

// ---------------------------------------------------------------
// Route: POST /new
// Handle form submission and insert a new case into the database.
// New cases always start with status 'Ny'.
// ---------------------------------------------------------------
app.post('/new', (req, res) => {
    const { title, description } = req.body;

    if (!title || title.trim() === '') {
        return res.status(400).send('Title is required');
    }

    db.run(
        'INSERT INTO saker (title, description, status) VALUES (?, ?, ?)',
        [title.trim(), description || '', 'Ny'],
        (err) => {
            if (err) {
                console.error('Insert failed:', err.message);
                return res.status(500).send('Internal server error');
            }
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Route: GET /edit/:id
// Render the edit form for an existing case.
// ---------------------------------------------------------------
app.get('/edit/:id', (req, res) => {
    const id = req.params.id;

    db.get('SELECT * FROM saker WHERE id = ?', [id], (err, row) => {
        if (err) {
            console.error('Query failed:', err.message);
            return res.status(500).send('Internal server error');
        }
        if (!row) {
            return res.status(404).send('Sak ikke funnet');
        }
        res.render('edit', { sak: row });
    });
});

// ---------------------------------------------------------------
// Route: POST /edit/:id
// Update an existing case (title, description, status).
// ---------------------------------------------------------------
app.post('/edit/:id', (req, res) => {
    const id = req.params.id;
    const { title, description, status } = req.body;

    if (!title || title.trim() === '') {
        return res.status(400).send('Title is required');
    }

    db.run(
        'UPDATE saker SET title = ?, description = ?, status = ? WHERE id = ?',
        [title.trim(), description || '', status, id],
        (err) => {
            if (err) {
                console.error('Update failed:', err.message);
                return res.status(500).send('Internal server error');
            }
            res.redirect('/');
        }
    );
});

// ---------------------------------------------------------------
// Route: POST /close/:id
// Close a case by setting its status to 'Lukket'.
// Kept as a separate endpoint so the UI can offer a one-click "Lukk" button.
// ---------------------------------------------------------------
app.post('/close/:id', (req, res) => {
    const id = req.params.id;

    db.run('UPDATE saker SET status = ? WHERE id = ?', ['Lukket', id], (err) => {
        if (err) {
            console.error('Close failed:', err.message);
            return res.status(500).send('Internal server error');
        }
        res.redirect('/');
    });
});

// ---------------------------------------------------------------
// Start the HTTP server.
// ---------------------------------------------------------------
app.listen(PORT, HOST, () => {
    console.log(`Brukerstøttesystem kjører på http://${HOST}:${PORT}`);
});