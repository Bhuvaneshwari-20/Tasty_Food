const svc = require('../services/packItemService');
const wrap = require('../utils/asyncWrap');
exports.list = wrap((req) => svc.list(req.query));
exports.create = wrap((req) => svc.create(req.body, req.user.id, req.ip), 201);
exports.update = wrap((req) => svc.update(req.params.id, req.body, req.user.id, req.ip));
exports.receive = wrap((req) => svc.receive(req.body, req.user.id, req.ip), 201);
exports.history = wrap((req) => svc.history(req.params.id));
exports.sealList = wrap(() => svc.sealList());
exports.sealCreate = wrap((req) => svc.sealCreate(req.body, req.user.id, req.ip), 201);
