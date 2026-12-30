const wrap = require('../utils/asyncWrap');
const AppError = require('../utils/AppError');
const report = require('../services/salesReportService');
const customer = require('../services/customerService');
const order = require('../services/salesOrderService');
const production = require('../services/productionRequestService');
const invoice = require('../services/salesInvoiceService');
const receipt = require('../services/customerReceiptService');
const fg = require('../services/finishedGoodsService');
const returns = require('../services/salesReturnService');
const dispatch = require('../services/salesDispatchService');
const tracking = require('../services/orderTrackingService');
const custReport = require('../services/customerReportService');

exports.lookups = wrap(() => report.lookups());
exports.summary = wrap(() => report.summary());
exports.report = wrap((req) => report.report(req.query, req.user));
exports.stockFlow = wrap((req) => report.stockFlow(req.query, req.user));
exports.orderDispatch = wrap((req) => report.orderDispatch(req.query));
exports.customerSales = wrap((req) => custReport.customerSales(req.query));
exports.freeRules = { list: wrap((req) => custReport.freeRules(req.query)), save: wrap((req) => custReport.saveFreeRules(req.body, req.user.id, req.ip)) };
exports.batchNeed = wrap((req) => order.batchNeed(req.query.product_id));
exports.orderTracking = { list: wrap((req) => tracking.list(req.query)), get: wrap((req) => tracking.detail(req.params.id)) };
exports.dashboard = wrap((req) => report.dashboard(req.query, req.user));

const handlers = (svc) => ({
  list: wrap((req) => svc.list(req.query)),
  get: wrap((req) => svc.getById(req.params.id)),
  create: wrap((req) => svc.create(req.body, req.user.id, req.ip), 201),
  update: svc.update && wrap((req) => svc.update(req.params.id, req.body, req.user.id, req.ip)),
  decide: svc.decide && wrap((req) => svc.decide(req.params.id, req.body, req.user.id, req.ip)),
  cancel: svc.cancel && wrap((req) => svc.cancel(req.params.id, req.body, req.user.id, req.ip)),
  close: svc.close && wrap((req) => svc.close(req.params.id, req.body, req.user.id, req.ip)),
});

exports.customer = { ...handlers(customer), dues: wrap((req) => receipt.dues(req.params.id)) };
// accept / invoice get the whole user: a credit limit override needs the user's rights
exports.order = { ...handlers(order), decide: wrap((req) => order.decide(req.params.id, req.body, req.user, req.ip)) };
exports.production = {
  ...handlers(production),
  raiseIndent: wrap((req) => production.raiseIndent(req.params.id, req.body, req.user, req.ip), 201),
  openForProduct: wrap((req) => production.openForProduct(req.query.product_id)),
  readiness: wrap((req) => production.readiness(req.params.id, req.query)),
};
exports.invoice = {
  ...handlers(invoice),
  create: wrap((req) => invoice.create(req.body, req.user, req.ip), 201),
  nextNo: wrap(() => invoice.nextNo()),
};
exports.receipt = handlers(receipt);
exports.fg = {
  list: wrap((req) => fg.list(req.query)),
  ledger: wrap((req) => fg.ledger(req.params.rateId, req.query)),
  opening: wrap((req) => fg.addOpening(req.body, req.user.id, req.ip), 201),
};
exports.returns = {
  ...handlers(returns),
  invoices: wrap((req) => returns.returnableInvoices(req.query)),
  settle: wrap((req) => returns.settle(req.params.id, req.body, req.user.id, req.ip)),
};
exports.dispatch = {
  ...handlers(dispatch),
  pending: wrap((req) => dispatch.pendingInvoices(req.query)),
  status: wrap((req) => dispatch.setStatus(req.params.id, req.body, req.user.id, req.ip)),
  receive: wrap((req) => dispatch.receiveProduct(req.params.id, req.body, req.user.id, req.ip)),
  eway: wrap((req) => dispatch.setEway(req.params.id, req.body, req.user.id, req.ip)),
  photo: wrap((req) => dispatch.setPhoto(req.params.id, req.params.kind, req.file, req.user.id, req.ip), 201),
  photoFile: async (req, res, next) => {
    try {
      const file = await dispatch.photoFile(req.params.id, req.params.kind);
      res.set('Cross-Origin-Resource-Policy', 'cross-origin');   // the web build runs on another port
      res.set('Cache-Control', 'private, no-cache');             // a photo can be replaced
      res.type('image/jpeg').sendFile(file, (e) => { if (e && !res.headersSent) next(new AppError('Photo not found', 404)); });
    } catch (e) { next(e); }
  },
};
