require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.use(helmet());
// CORS_ORIGINS=http://10.0.250.146:8081,https://erp.example.com  -> only these web origins may call the API.
// Not set -> every origin (the old behaviour; the phone app does not use CORS at all).
const origins = String(process.env.CORS_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
app.use(cors(origins.length ? { origin: origins } : undefined));
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.use(express.json({ limit: '1mb' }));
app.use(morgan('dev'));
app.get('/api/v1/health', async (req, res) => {
  try { await require('./config/db').pool.query('SELECT 1'); res.json({ success: true, status: 'ok', db: 'ok' }); }
  catch (e) { res.status(503).json({ success: false, status: 'degraded', db: 'unreachable' }); }
});
app.use('/api/v1', require('./routes'));
app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use(errorHandler);

module.exports = app;
