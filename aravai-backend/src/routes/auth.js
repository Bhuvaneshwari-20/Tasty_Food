// src/routes/auth.js
const router = require('express').Router();
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/auth'); // adjust path/name if different

// Public
router.post('/login', authController.login);

// Logged-in users
router.get('/me', authenticate, authController.me);
router.post('/change-password', authenticate, authController.changePassword);

// User management (you probably want admin-only here, see note below)
router.get('/users', authenticate, authController.listUsers);
router.post('/users', authenticate, authController.createUser);

module.exports = router;