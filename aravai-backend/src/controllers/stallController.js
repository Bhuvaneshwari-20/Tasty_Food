// /api/v1/stalls - thin layer: read the request, call stallService, send { success, data }
const wrap = require('../utils/asyncWrap');
const svc = require('../services/stallService');

exports.list = wrap((req) => svc.list(req.query, req.user));
exports.listReturns = wrap((req) => svc.listReturns(req.query, req.user));
exports.listPayments = wrap((req) => svc.listPayments(req.query, req.user));
exports.decidePayment = wrap((req) => svc.decidePayment(req.params.id, req.body, req.user, req.ip));
exports.get = wrap((req) => svc.getById(req.params.id, req.user));
exports.create = wrap((req) => svc.create(req.body, req.user, req.ip), 201);
exports.update = wrap((req) => svc.update(req.params.id, req.body, req.user, req.ip));
exports.issue = wrap((req) => svc.issue(req.params.id, req.body, req.user, req.ip), 201);
exports.editIssue = wrap((req) => svc.editIssue(req.params.id, req.params.issueId, req.body, req.user, req.ip));
exports.setDiscount = wrap((req) => svc.setDiscount(req.params.id, req.params.entryId, req.body, req.user, req.ip));
exports.sales = wrap((req) => svc.sales(req.params.id, req.body, req.user, req.ip), 201);
exports.addPayment = wrap((req) => svc.addPayment(req.params.id, req.body, req.user, req.ip), 201);
exports.returnStock = wrap((req) => svc.returnStock(req.params.id, req.body, req.user, req.ip), 201);
exports.close = wrap((req) => svc.close(req.params.id, req.body, req.user, req.ip));
exports.cancel = wrap((req) => svc.cancel(req.params.id, req.body, req.user, req.ip));
exports.summary = wrap((req) => svc.summary(req.query, req.user));