
const express = require('express');
const { randomUUID } = require('node:crypto');
const router = express.Router();

const {
  register,
  login,
  logout,
  me,
  getProfile
} = require('../controllers/authController');

const { authenticate } = require('../middleware/auth');

// Sentinel AI security telemetry (test account only)
let pendingEvents = 0;

function sentinelTelemetry(req, res, next) {
  const url = process.env.SENTINEL_INGEST_URL;
  const key = process.env.SENTINEL_INGEST_KEY;
  const testEmail = process.env.SENTINEL_TEST_EMAIL
    ?.trim().toLowerCase();

  const email = String(req.body?.email || '')
    .trim().toLowerCase();

  if (!url || !key || !testEmail || email !== testEmail) {
    return next();
  }

  res.once('finish', async () => {
    const status = res.statusCode;

    if (status !== 200 && status !== 401) return;

    if (pendingEvents >= 8) {
      console.warn('[Sentinel] Telemetry capacity reached');
      return;
    }

    const success = status === 200;

    const event = {
      schema_version: '1.0',
      event_id: randomUUID(),
      occurred_at: new Date().toISOString(),
      type: success
        ? 'authentication.success'
        : 'authentication.failure',
      outcome: success ? 'success' : 'failure',
      actor: {
        id: 'voxora-test-user',
        type: 'user'
      },
      resource: {
        id: '/api/auth/login',
        type: 'endpoint'
      },
      attributes: {
        source: 'voxora',
        synthetic: true,
        http_status: status
      }
    };

    pendingEvents++;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({ events: [event] }),
        signal: AbortSignal.timeout(75000)
      });

      if (response.status === 202) {
        console.log('[Sentinel] Event accepted:', event.event_id);
      } else {
        console.warn('[Sentinel] Delivery failed:', response.status);
      }
    } catch {
      console.warn('[Sentinel] Connection unavailable');
    } finally {
      pendingEvents--;
    }
  });

  next();
}

router.post('/register', register);
router.post('/login', sentinelTelemetry, login);
router.post('/logout', authenticate, logout);
router.get('/profile', authenticate, getProfile);
router.get('/me', authenticate, me);

module.exports = router;
