// src/routes/auth.js
const router = require('express').Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth'); // adjust path/name if different

// Public
router.post('/login', authController.login);

// Logged-in users
router.get('/me', authenticate, authController.me);
router.post('/change-password', authenticate, authController.changePassword);

// NOTE: creating / listing users lives only in /accounts (Super Admin -> Admins, Admin -> staff).
// The old open GET/POST /auth/users let ANY logged-in user create an account with any role, so they were removed.

module.exports = router;