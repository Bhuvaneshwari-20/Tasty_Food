# Aravai Backend

> **Current setup (Dec 2026): read `../DEVELOPER-HANDOVER.md` first.**
> The old `aravai_migration_v*.sql` files below no longer exist and are not needed: on every start the API runs
> `src/utils/ensure*.js`, which adds the newer tables / columns itself. Import `../aravai_schema.sql` once
> (it holds the base tables), copy `.env.example` to `.env`, then `npm install && npm run dev`.
> The notes below are kept only as history of Phase 1.

## Phase 1 (history)
1. `mysql -u root -p < aravai_schema.sql`
2. `mysql -u root -p < aravai_migration_v2.sql`   (only on a DB created from schema v1)
3. `mysql -u root -p < aravai_migration_v3.sql`   (adds the Material / Vendor / Indent / Quotation / PO / Stock columns; safe to re-run)
3b. `mysql -u root -p < aravai_migration_v4.sql` then `mysql -u root -p < aravai_migration_v5.sql`   (v5 = receipt / product / recipe / batch start / batching; safe to re-run)
4. `cp .env.example .env` and edit DB + JWT_SECRET
5. `npm install && npm run seed && npm run dev`   (run `npm run seed` again after v5: it adds the new role permissions)
6. Test: POST /api/v1/auth/login {"username":"admin","password":"Admin@123"}
Change the admin password after first login.

## What migration v3 adds
- Material: `material_specifications` table (many specs per material)
- Vendor: ref_no, account_name, opening_balance, account_group, md_name, landline, sms, place, street, city, state, pin_code, pan_no, bank_name, bank_branch, bank_account_no, ifsc_code + `vendor_materials` (materials supplied)
- Indent: account_type, order_type (master); category_id, specification, specification_remarks, material_units, issued_qty, available_qty (auto), items_to_purchase (auto)
- Quotation: is_best_vendor, pdf_path (master); unit, required_qty, disc_percent, disc_amount, remark, is_best_price, is_chosen (details)
- Purchase Order: account_type, subject, po_type, purchase_type, advance_amount, payment_days, standard_terms, additional_terms (master); category_id, unit, gross_amount, discount_percent, discount_amount (details)
- Stock (material_stock_transactions): specification, functional_qty, non_functional_qty, indent_id, grn_no, issue_type

## Migration v5 + APIs: Material receipt -> Batching
- Material: `default_filter_stages` (Coriander = 3). Recipe: `default_filter_stages` (overrides the material default when > 0)
- Batch: `FILTERING` stage, `ON_HOLD` status, `active_lock` (UNIQUE) = only one active batch; hold keeps the lock
- `batching_details` unique (batch, material) = a material is weighed once per batch

| Step | Endpoint | Permission |
|---|---|---|
| A1 Material receipt | `POST /stock/receipts` {material_id, vendor_id, reference_no, quantity, txn_date} | stock:create |
| A3 Issue / correction | `POST /stock/issues`, `POST /stock/adjustments` | stock:create / edit |
| A2 Material Card | `GET /stock/card/:materialId?from&to&order` | stock:view |
| A3 Low stock | `GET /stock/low-stock` (receipt / issue / batching responses also carry `low_stock_alert`) | stock:view |
| B4 Product + packs + MRP | `POST /products`, `PUT /products/:id`, `POST /products/:id/packs`, `PUT /products/:id/packs/:packId` | product:* |
| B4/B5 Recipe | `POST /recipes` (new version; ingredients must add up to base qty), `GET /recipes`, `PATCH /recipes/:id/status` | recipe:* |
| C6 Start batch | `POST /batches` {product_id, recipe_id, planned_qty_kg}; `GET /batches/active` | batching:create / view |
| C7 Batching | `POST /batches/:id/batching` {material_id, no_of_bags, weight_per_bag, weighed_qty, done_by?, checked_by}; `POST /batches/:id/batching/complete` | batching:create / edit |
| Hold / resume | `PATCH /batches/:id/hold` {reason}, `PATCH /batches/:id/resume` | batching:approve |
| History | `GET /batches/:id` (header + recipe plan + what was weighed, by whom) | batching:view |

## Purchase: Indent -> Quotation (optional) -> PO -> GRN -> Vendor Payment
Schema is added automatically at start-up by `src/utils/ensurePurchase.js` (safe to re-run). All under `/api/v1/purchase`.
Permission modules: `indent`, `quotation`, `purchase_order`, `grn`, `vendor_payment` (`approve` = approve / reject). Admin has all of them.

| Step | Endpoints | Rules |
|---|---|---|
| Indent (Raw Material / Company Machine / Other) | `GET/POST /indents`, `PUT /indents/:id`, `PATCH /indents/:id/decision {approve, remarks}`, `/cancel`, `/close` | PENDING -> APPROVED / REJECTED. Edit only while pending or rejected. Raw material lines use the material's stock unit |
| Quotation (optional) | `GET/POST /quotations`, `PUT /quotations/:id`, `PATCH /quotations/:id/decision`, `/cancel`, `GET /indents/:id/comparison` | Only for an approved indent; one per vendor per indent; approve = selected vendor |
| Purchase order | `GET/POST /orders`, `PUT /orders/:id`, `PATCH /orders/:id/decision`, `/cancel`, `/close` | From an approved quotation or direct from the indent (`quotation_id` optional). Qty <= what is still pending on the indent line. Close = short close (rest goes back to the indent) |
| GRN | `GET/POST /grns`, `PATCH /grns/:id/cancel` | Only on an approved PO; many GRNs per PO; received = accepted + rejected; accepted <= pending. Raw material: accepted qty goes into stock (`postTxn`, reference PO + GRN). Cancel takes the stock back out |
| Vendor payment | `GET/POST /payments`, `GET /payments/vendor/:vendorId`, `PATCH /payments/:id/cancel` | ADVANCE (before any GRN) / PARTIAL / FINAL (= outstanding). Never more than outstanding. Status UNPAID / PARTIALLY_PAID / PAID |
| Dropdowns / KPIs | `GET /lookups`, `GET /summary` | Any purchase right is enough (staff need no master rights) |

## Sales: Order -> (stock?) Invoice | (short) Production Request -> (ingredients short) Indent -> Receipt
Schema is added automatically at start-up by `src/utils/ensureSales.js` (safe to re-run). All under `/api/v1/sales`.
Permission modules: `customer`, `sales_order` (`approve` = accept / reject), `production_request`, `sales_invoice`, `customer_receipt`, `finished_goods`, `profit_report`.
New role "Sales Department" (customers, orders + accept, invoices, receipts). Admin has all; the profit report is Admin / Super Admin only by default.

| Step | Endpoints | Rules |
|---|---|---|
| Customer | `GET/POST /customers`, `PUT /customers/:id`, `GET /customers/:id/dues` | GSTIN checked; tax type INTRA (CGST+SGST) / INTER (IGST); credit days; opening balance |
| Sales order | `GET/POST /orders`, `PUT /orders/:id`, `PATCH /orders/:id/decision`, `/cancel`, `/close` | Packets per pack size; rate before GST (default MRP without GST). After accepting, each line shows in-stock / short packets and kg |
| Production request | `GET/POST /production` (`{order_id, items:[{product_id, planned_kg}]}` or `{product_id, planned_kg}`), `PUT /production/:id`, `/cancel`, `POST /production/:id/indent` | Recipe qty = kg of material per 1 kg of product. Stage: NO_RECIPE / SHORT / WAITING_MATERIAL / READY / IN_PRODUCTION / COMPLETED. Raise indent = Raw Material indent for the shortage. New Batch sends `production_request_id` to link the batch |
| Invoice | `GET/POST /invoices`, `PATCH /invoices/:id/cancel` | Only accepted orders; packets <= pending and <= finished goods stock; picked oldest batch first (opening stock first). Cost of the packets is stored per line. Cancel = packets back to stock (not while receipts exist) |
| Receipt | `GET/POST /receipts`, `PATCH /receipts/:id/cancel` | Against an invoice or the opening balance; never more than outstanding; non-cash needs a reference |
| Finished goods | `GET /finished-goods`, `GET /finished-goods/:rateId/ledger`, `POST /finished-goods/opening` | Opening stock = packets made before the system, with cost per packet |
| Report | `GET /report?from&to`, `GET /summary`, `GET /lookups` | Sales (taxable) - cost of goods sold = profit / loss; spend (GRN value, vendor payments), cash, receivable / payable, stock values, by product / customer / vendor / material, 12-month trend |

## Users & Access (Super Admin)
Schema added at start-up by `src/utils/ensureAccess.js`: `users.custom_access` + `user_permissions` (one row per user + module).
Every permission check goes through `src/utils/access.js`: Super Admin = all; `custom_access = 1` = the person's own rows; Admin following the role = `ADMIN_ACCESS`; others = `role_permissions` of their role.
The list of screens / rights / approvals offered in the UI is `src/utils/accessCatalog.js` (any right gives View; `needs` = modules whose View is added automatically because the screen reads them).

| What | Endpoint (all `/api/v1/accounts`, Super Admin only unless noted) |
|---|---|
| All accounts (except Super Admins) with access summary | `GET /` (Admin: only the staff they created) |
| One account + rights | `GET /:id` |
| Add / edit | `POST /`, `PUT /:id` `{full_name, username, password, mobile, email, role_id, access: {mode: 'ROLE' \| 'CUSTOM', permissions: {module: {view, create, edit, delete, approve}}}}` |
| Activate / deactivate | `PATCH /:id/active` |
| Approvals board | `GET /approvals`, `PATCH /:id/permission {module, action, value}` (a role-following person is moved to own access with the same rights) |
| Roles | `GET /roles`, `POST /roles`, `PUT /roles/:id`, `DELETE /roles/:id` (Admin role rights are fixed; a role in use cannot be deleted) |
| Editor data | `GET /catalog` |

Costing: `materials.avg_cost` = moving average purchase cost without GST (GRN sets it; stock without a GRN price uses Material Master `purchase_rate`).
Every stock movement stores `unit_cost`. Packet cost = batch material cost / good packed kg x pack kg + pouch + packing cost.

Rules enforced: stock never below 0; receipt/issue/batching change stock only through one transaction function; duplicate invoice (vendor + invoice + material) and double weighing are rejected;
batching only while batch is IN_PROGRESS and in BATCHING stage; "Checked by" must differ from "Done by"; complete batching only after every recipe ingredient is weighed;
after completion the batch moves to FILTERING with `current_output_kg` = total weighed (the input of the next stage) and keeps the lock.
