const svc = require('../services/dashboardService');
const wrap = require('../utils/asyncWrap');

exports.today = wrap(() => svc.today());

exports.todayList = wrap((req) => svc.todayList(req.params.type));


const factory = require('../services/factoryDashboardService');
exports.main = wrap((req) => factory.main(req.query, req.user));