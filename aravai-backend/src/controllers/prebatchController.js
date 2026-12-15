const svc = require('../services/prebatchService');
const wrap = require('../utils/asyncWrap');

exports.list = wrap((req) => svc.listPlans(req.query));
exports.create = wrap((req) => svc.createPlan(req.body, req.user.id, req.ip), 201);
exports.get = wrap((req) => svc.getPlan(req.params.id));
exports.lots = wrap((req) => svc.listLots(req.query));
exports.reallocate = wrap((req) => svc.reallocate(req.params.itemId, req.body, req.user.id, req.ip));
exports.cancel = wrap((req) => svc.cancelPlan(req.params.id, req.body, req.user.id, req.ip));
exports.approve = wrap((req) => svc.approveTest(req.params.testId, req.body, req.user.id, req.ip));
exports.reject = wrap((req) => svc.rejectTest(req.params.testId, req.body, req.user.id, req.ip));
exports.invalidate = wrap((req) => svc.invalidateLot(req.params.lotId, req.body, req.user.id, req.ip));
exports.sample = wrap((req) => svc.confirmSample(req.params.allocId, req.body, req.user.id, req.ip));
exports.samples = wrap((req) => svc.listSamples(req.params.id));
exports.requiredMaterials = wrap((req) => svc.requiredMaterials(req.query));