// /api/v1/lab-tests  -  configuration, test requests, results, retest, QC approval
// Permission modules: lab_config, lab_test, qc ('approve' on qc = approve / reject tested quantity).
// Fixed paths are declared BEFORE the /:id routes.
const router = require('express').Router();
const c = require('../controllers/labTestController');
const { authenticate, authorize, authorizeAny } = require('../middleware/auth');
const { allowed } = require('../utils/access');
const AppError = require('../utils/AppError');
// any lab test right lets the request in; the test's own module right is checked in the service
const LAB = ['lab_test', 'lab_raw', 'lab_pre_cooking', 'lab_pre_moisture', 'lab_post_batch_moisture', 'lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'];
// GRN raw-material QC: the old QC right, or the Raw Material Lab Test Approve / Reject right
const rawQc = (action) => async (req, res, next) => {
  try {
    if ((await allowed(req.user, 'qc', 'approve')) || (await allowed(req.user, 'lab_raw', action))) return next();
    throw new AppError('You do not have permission for this action', 403);
  } catch (e) { next(e); }
};

router.use(authenticate);
router.get('/lookups', authorizeAny(['lab_config', 'qc', ...LAB], 'view'), c.lookups);

// Configuration
router.get('/configs', authorizeAny(['lab_config', ...LAB], 'view'), c.listConfigs);
router.post('/configs', authorize('lab_config', 'create'), c.createConfig);
router.get('/configs/:id', authorizeAny(['lab_config', ...LAB], 'view'), c.getConfig);
router.put('/configs/:id', authorize('lab_config', 'edit'), c.updateConfig);
// Raw material final QC (GRN lines of tested materials)
router.get('/grn-qc', authorizeAny(['qc', ...LAB], 'view'), c.grnQcList);
router.post('/grn-lines/:lineId/qc-approve', rawQc('approve'), c.grnQcApprove);
router.post('/grn-lines/:lineId/qc-reject', rawQc('reject'), c.grnQcReject);
// Tests
router.get('/', authorizeAny(['qc', ...LAB], 'view'), c.list);
router.post('/raw-material', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.createRawMaterial);
router.get('/material-tests/:materialId', authorizeAny(['lab_config', ...LAB], 'view'), c.getMaterialTests);
router.put('/material-tests/:materialId', authorize('lab_config', 'edit'), c.setMaterialTests);
router.get('/excel/template', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.excelTemplate);
router.post('/excel/preview', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.excelPreview);
// Excel of Pre Sensory / Post Sensory / Moisture Test: any lab Enter right opens it, the right of each test is checked row by row
router.get('/process-excel/:process/template', authorizeAny(LAB, 'create'), c.processTemplate);
router.post('/process-excel/:process/preview', authorizeAny(LAB, 'create'), c.processPreview);
router.post('/process-excel/:process/import', authorizeAny(LAB, 'create'), c.processImport);
router.get('/process-excel/:process/history', authorizeAny(LAB, 'view'), c.processHistory);
router.put('/:id/selection', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.setSelection);
router.get('/:id', authorizeAny(['qc', ...LAB], 'view'), c.get);
router.post('/:id/sample', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.takeSample);
router.put('/:id/results', authorizeAny(LAB, 'create'), c.saveResults);
router.post('/:id/retest', authorizeAny(LAB, 'edit'), c.retest);
router.post('/:id/qc-approve', authorize('qc', 'approve'), c.qcApprove);
router.post('/:id/qc-reject', authorize('qc', 'approve'), c.qcReject);
// Test requirements per material / product (admin toggles)
router.get('/requirements/:stage/:refId', authorizeAny(['lab_config', ...LAB], 'view'), c.getRequirements);
router.put('/requirements/:stage/:refId', authorize('lab_config', 'edit'), c.setRequirements);
router.post('/excel/import', authorizeAny(['lab_test', 'lab_raw'], 'create'), c.excelImport);
router.get('/excel/history', authorizeAny(['lab_test', 'lab_raw'], 'view'), c.excelHistory);
module.exports = router;