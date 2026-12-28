const wrap = require('../utils/asyncWrap');
const lookup = require('../services/purchaseLookupService');
const indent = require('../services/indentService');
const quotation = require('../services/quotationService');
const po = require('../services/purchaseOrderService');
const grn = require('../services/grnService');
const pay = require('../services/vendorPaymentService');

exports.lookups = wrap(() => lookup.lookups());
exports.summary = wrap(() => lookup.summary());
exports.nextNo = wrap((req) => lookup.nextNo(req.params.series));

// one set of handlers per document: list / get / create / update / decide (approve-reject) / cancel / close
const handlers = (svc) => ({
  list: wrap((req) => svc.list(req.query)),
  get: wrap((req) => svc.getById(req.params.id)),
  create: wrap((req) => svc.create(req.body, req.user.id, req.ip), 201),
  update: svc.update && wrap((req) => svc.update(req.params.id, req.body, req.user.id, req.ip)),
  decide: svc.decide && wrap((req) => svc.decide(req.params.id, req.body, req.user.id, req.ip)),
  cancel: wrap((req) => svc.cancel(req.params.id, req.body, req.user.id, req.ip)),
  close: svc.close && wrap((req) => svc.close(req.params.id, req.body, req.user.id, req.ip)),
});

exports.indent = {
  ...handlers(indent),
  update: wrap((req) => indent.update(req.params.id, req.body, req.user, req.ip)), // requester-only rule needs the role
  comparison: wrap((req) => indent.comparison(req.params.id)),
  award: wrap((req) => quotation.award(req.params.id, req.body, req.user.id, req.ip)),
  reEditRequest: wrap((req) => indent.reEditRequest(req.params.id, req.body, req.user, req.ip)),
  reEditDecision: wrap((req) => indent.reEditDecision(req.params.id, req.body, req.user.id, req.ip)),
};
exports.quotation = { ...handlers(quotation), email: wrap((req) => quotation.email(req.params.id, req.body)) };
exports.po = { ...handlers(po), tracker: wrap((req) => po.tracker(req.query)), email: wrap((req) => po.email(req.params.id, req.user.id)) };
exports.grn = { ...handlers(grn), report: wrap((req) => grn.report(req.query)) };
exports.payment = { ...handlers(pay), approval: wrap((req) => pay.decide(req.params.id, req.body, req.user, req.ip)), vendorSummary: wrap((req) => pay.vendorSummary(req.params.vendorId)) };
