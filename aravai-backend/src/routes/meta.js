// Small read-only lookups any signed-in user may need (company block for printouts).
const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { company } = require('../utils/company');

router.get('/company', authenticate, (req, res) => res.json({ data: company() }));

module.exports = router;
