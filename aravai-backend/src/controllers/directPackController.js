const svc = require('../services/directPackService');
const wrap = require('../utils/asyncWrap');

exports.config = wrap(() => svc.config());
exports.eligible = wrap((req) => svc.eligible(req.params.materialId, req.query.product_id));
exports.list = wrap((req) => svc.list(req.query));
exports.get = wrap((req) => svc.get(req.params.id));
exports.create = wrap((req) => svc.create(req.body || {}, req.user.id, req.ip), 201);