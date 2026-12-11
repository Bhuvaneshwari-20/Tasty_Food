const svc = require('../services/batchLabService');
const wrap = require('../utils/asyncWrap');

exports.status = wrap((req) => svc.status(Number(req.params.batchId)));
exports.sample = wrap((req) => svc.confirmSample(req.params.detailId, req.body, req.user.id, req.ip));