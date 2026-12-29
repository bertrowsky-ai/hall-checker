'use strict';

const { onRequest } = require('firebase-functions/v2/https');
const { normalizeOptions, generateAvailability, DEFAULT_URL } = require('./importer.js');

exports.updateAvailability = onRequest(
  {
    cors: true,
    region: 'europe-west1',
    memory: '512MiB',
    timeoutSeconds: 540
  },
  async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).send('');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    try {
      const q = req.query || {};
      const roomsRaw = q.rooms;
      const rooms = Array.isArray(roomsRaw)
        ? roomsRaw
        : roomsRaw ? String(roomsRaw).split(',') : undefined;
      const opts = normalizeOptions({
        months: q.months,
        from: q.from,
        to: q.to,
        rooms,
        url: q.url || DEFAULT_URL
      });
      if (opts.months.length > 24) {
        res.status(400).json({ error: 'Maximum 24 months per request.' });
        return;
      }
      const data = await generateAvailability(opts);
      res.json(data);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  }
);
