// /api/v1/lab-tests  -  configuration, test requests, results, retest, QC approval
// Permission modules: lab_config, lab_test, qc ('approve' on qc = approve / reject tested quantity).
// Fixed paths are declared BEFORE the /:id routes.
const router = require('express').Router();
const c = require('../controllers/labTestController');
const { authenticate, authorize, authorizeAny } = require('../middleware/auth');

router.use(authenticate);
router.get('/lookups', authorizeAny(['lab_config', 'lab_test', 'qc'], 'view'), c.lookups);

// Configuration
router.get('/configs', authorizeAny(['lab_config', 'lab_test'], 'view'), c.listConfigs);
router.post('/configs', authorize('lab_config', 'create'), c.createConfig);
router.get('/configs/:id', authorizeAny(['lab_config', 'lab_test'], 'view'), c.getConfig);
router.put('/configs/:id', authorize('lab_config', 'edit'), c.updateConfig);
// Raw material final QC (GRN lines of tested materials)
router.get('/grn-qc', authorizeAny(['qc', 'lab_test'], 'view'), c.grnQcList);
router.post('/grn-lines/:lineId/qc-approve', authorize('qc', 'approve'), c.grnQcApprove);
router.post('/grn-lines/:lineId/qc-reject', authorize('qc', 'approve'), c.grnQcReject);
// Tests
router.get('/', authorizeAny(['lab_test', 'qc'], 'view'), c.list);
router.post('/raw-material', authorize('lab_test', 'create'), c.createRawMaterial);
router.get('/material-tests/:materialId', authorizeAny(['lab_config', 'lab_test'], 'view'), c.getMaterialTests);
router.put('/material-tests/:materialId', authorize('lab_config', 'edit'), c.setMaterialTests);
router.put('/:id/selection', authorize('lab_test', 'create'), c.setSelection);
router.get('/:id', authorizeAny(['lab_test', 'qc'], 'view'), c.get);
router.put('/:id/results', authorize('lab_test', 'create'), c.saveResults);
router.post('/:id/retest', authorize('lab_test', 'edit'), c.retest);
router.post('/:id/qc-approve', authorize('qc', 'approve'), c.qcApprove);
router.post('/:id/qc-reject', authorize('qc', 'approve'), c.qcReject);
// Test requirements per material / product (admin toggles)
router.get('/requirements/:stage/:refId', authorizeAny(['lab_config', 'lab_test'], 'view'), c.getRequirements);
router.put('/requirements/:stage/:refId', authorize('lab_config', 'edit'), c.setRequirements);
module.exports = router;