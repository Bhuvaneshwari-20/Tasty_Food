const svc = require('../services/labTestService');
const wrap = require('../utils/asyncWrap');
const grn = require('../services/grnService');

exports.lookups = wrap(() => svc.lookups());
exports.listConfigs = wrap((req) => svc.listConfigs(req.query));
exports.getConfig = wrap((req) => svc.getConfig(req.params.id));
exports.createConfig = wrap((req) => svc.createConfig(req.body, req.user.id, req.ip), 201);
exports.updateConfig = wrap((req) => svc.updateConfig(req.params.id, req.body, req.user.id, req.ip));
exports.list = wrap((req) => svc.list(req.query));
exports.get = wrap((req) => svc.get(req.params.id));
exports.createRawMaterial = wrap((req) => svc.createRawMaterial(req.body, req.user.id, req.ip), 201);
exports.saveResults = wrap((req) => svc.saveResults(req.params.id, req.body, req.user.id, req.ip));
exports.retest = wrap((req) => svc.retest(req.params.id, req.body, req.user.id, req.ip), 201);
exports.qcApprove = wrap((req) => svc.qcApprove(req.params.id, req.body, req.user.id, req.ip));
exports.qcReject = wrap((req) => svc.qcReject(req.params.id, req.body, req.user.id, req.ip));
exports.grnQcList = wrap((req) => grn.qcList(req.query));
exports.grnQcApprove = wrap((req) => grn.qcDecide(req.params.lineId, req.body, req.user.id, req.ip, true));
exports.grnQcReject = wrap((req) => grn.qcDecide(req.params.lineId, req.body, req.user.id, req.ip, false));