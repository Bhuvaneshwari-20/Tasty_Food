const svc = require('../services/dashboardService');
const wrap = require('../utils/asyncWrap');

exports.today = wrap(() => svc.today());

const factory = require('../services/factoryDashboardService');
exports.main = wrap((req) => factory.main(req.query, req.user));