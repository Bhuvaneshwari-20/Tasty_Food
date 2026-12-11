const svc = require('../services/labSampleService');
const wrap = require('../utils/asyncWrap');
exports.list = wrap((req) => svc.listSamples(req.query));
exports.create = wrap((req) => svc.createSample(req.body, req.user.id, req.ip), 201);
exports.moisture = wrap((req) => svc.saveMoisture(req.params.id, req.body, req.user.id, req.ip));
exports.measure = wrap((req) => svc.saveMeasure(req.params.id, req.params.type, req.body, req.user.id, req.ip));
exports.sieveDefaults = wrap((req) => svc.sieveDefaults(req.query.product_id));
exports.approve = wrap((req) => svc.decideTest(req.params.id, req.body, req.user.id, req.ip, true));
exports.reject = wrap((req) => svc.decideTest(req.params.id, req.body, req.user.id, req.ip, false));