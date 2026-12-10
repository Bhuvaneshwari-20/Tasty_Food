const svc = require('../services/packItemService');
const wrap = require('../utils/asyncWrap');
exports.list = wrap((req) => svc.list(req.query));
exports.create = wrap((req) => svc.create(req.body, req.user.id, req.ip), 201);
exports.receive = wrap((req) => svc.receive(req.body, req.user.id, req.ip), 201);
exports.history = wrap((req) => svc.history(req.params.id));