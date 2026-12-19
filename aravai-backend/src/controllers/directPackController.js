const svc = require('../services/directPackService');
const wrap = require('../utils/asyncWrap');

exports.config = wrap(() => svc.config());
exports.setConfig = wrap((req) => svc.setConfig(req.params.materialId, req.body || {}, req.user.id, req.ip));
exports.eligible = wrap((req) => svc.eligible(req.params.materialId));
exports.list = wrap((req) => svc.list(req.query));
exports.get = wrap((req) => svc.get(req.params.id));
exports.create = wrap((req) => svc.create(req.body || {}, req.user.id, req.ip), 201);
