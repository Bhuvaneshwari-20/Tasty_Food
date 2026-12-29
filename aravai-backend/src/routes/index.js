const router = require('express').Router();
router.use('/auth', require('./auth'));
router.use('/accounts', require('./accounts'));
router.use('/meta', require('./meta'));
router.use('/material-categories', require('./materialCategories'));
router.use('/materials', require('./materials'));
router.use('/vendors', require('./vendors'));
router.use('/roasting', require('./roasting'));
router.use('/filtering', require('./filtering'));
router.use('/tracking', require('./tracking'));
router.use('/material-overview', require('./materialOverview'));
router.use('/stock', require('./stock'));
router.use('/grams', require('./grams'));
router.use('/products', require('./products'));
router.use('/recipes', require('./recipes'));
// weighing photo routes first: /batches/:id/weight-images/:imageId/file accepts ?token= (for <Image>), but routes/batches.js runs authenticate on everything under /batches before it
router.use(require('./batchWeightImage.routes'));
router.use('/batches', require('./batches'));
router.use('/machines', require('./machines'));
router.use('/blending', require('./blending'));
router.use('/packing', require('./packing'));
router.use('/direct-packing', require('./directPacking'));   // purchased, lab-approved material packed straight into Finished Goods
router.use('/bundling', require('./bundling'));
router.use('/prebatch', require('./prebatch'));

router.use('/packing-items', require('./packItemRoutes'));
router.use('/job-work', require('./jobWorkRoutes'));
router.use('/grinding', require('./grinding'));
router.use('/mesh', require('./mesh'));
router.use('/terms', require('./terms'));

router.use('/notifications', require('./notifications'));
router.use('/purchase', require('./purchase'));
router.use('/purchase-docs', require('./purchaseDocs'));
router.use('/lab-tests', require('./labTests'));
router.use('/sales', require('./sales'));
router.use('/stalls', require('./stalls'));
router.use('/wastage', require('./wastage'));
router.use('/register-reports', require('./registerReports'));
router.use('/dashboard', require('./dashboard'));
router.use('/batch-lab', require('./batchLab'));
router.use('/lab-samples', require('./labSamples'));
router.use('/lab-approvals', require('./labApprovals'));
module.exports = router;