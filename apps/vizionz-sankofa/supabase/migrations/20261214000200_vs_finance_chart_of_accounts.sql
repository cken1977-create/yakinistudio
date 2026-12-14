-- VIZIONZ SANKOFA · Accounting Phase 0 (2/2) · Starting chart of accounts
--
-- A standard nonprofit chart of accounts that follows Form 990 Part VIII
-- (revenue), Part IX (functional expenses) and Part X (balance sheet). Each
-- expense is split program / management / fundraising when it is entered
-- (Phase 1); default_functional_class is only a starting suggestion.
-- Holding accounts (is_holding = true) must be empty before a month can close.
-- Bank-specific cash sub-accounts (1010-<last4>) are added with the bank
-- accounts in the data load, not here.
--
-- Additive and safe to run more than once: existing accounts are left alone,
-- so later edits by the bookkeeper are never overwritten.

INSERT INTO public.vs_fin_accounts
  (code, name, account_type, normal_balance, subtype, form_990_ref, default_functional_class, is_holding, description)
VALUES
  ('1010', 'Cash - operating checking', 'asset', 'debit', 'cash', 'Part X line 1', NULL, false, 'One sub-account per bank account (1010-<last 4 digits>).'),
  ('1050', 'Petty cash', 'asset', 'debit', 'cash', 'Part X line 1', NULL, false, NULL),
  ('1100', 'Grants receivable', 'asset', 'debit', 'receivable', 'Part X line 3', NULL, false, 'Requisitions and reimbursements billed to funders but not yet paid.'),
  ('1110', 'Contributions receivable', 'asset', 'debit', 'receivable', 'Part X line 3', NULL, false, 'Pledges from donors.'),
  ('1150', 'Due from officer', 'asset', 'debit', 'due_from_officer', 'Part X line 5', NULL, true, 'Money moved to an officer or personal account that is not yet documented as payroll, reimbursement or an approved advance. Shows on every report until cleared.'),
  ('1160', 'Officer and employee advances (board approved)', 'asset', 'debit', 'advance', 'Part X line 5', NULL, false, 'Advances with board approval on file, tracked to repayment.'),
  ('1190', 'Transfer - destination unknown', 'asset', 'debit', 'transfer_holding', NULL, NULL, true, 'Money sent to an account that has not been identified yet. Blocks month close until the receiving account is named.'),
  ('1200', 'Prepaid expenses', 'asset', 'debit', 'prepaid', 'Part X line 9', NULL, false, NULL),
  ('1300', 'Deposits paid', 'asset', 'debit', 'deposit', 'Part X line 9', NULL, false, 'Refundable deposits Vizionz Sankofa itself paid (not client rent deposits, which are client assistance).'),
  ('1500', 'Equipment', 'asset', 'debit', 'fixed_asset', 'Part X line 10a', NULL, false, NULL),
  ('1510', 'Accumulated depreciation', 'asset', 'credit', 'contra', 'Part X line 10b', NULL, false, NULL),
  ('2000', 'Accounts payable', 'liability', 'credit', 'payable', 'Part X line 17', NULL, false, NULL),
  ('2100', 'Accrued payroll', 'liability', 'credit', 'accrued', 'Part X line 17', NULL, false, NULL),
  ('2110', 'Payroll taxes payable', 'liability', 'credit', 'accrued', 'Part X line 17', NULL, false, NULL),
  ('2200', 'Refundable advances', 'liability', 'credit', 'deferred', 'Part X line 21', NULL, false, 'Grant money received before it was earned.'),
  ('2300', 'Due to officer (reimbursements owed)', 'liability', 'credit', 'due_to_officer', 'Part X line 22', NULL, false, NULL),
  ('2400', 'Loans payable', 'liability', 'credit', 'loan', 'Part X line 23', NULL, false, NULL),
  ('2900', 'Suspense - uncoded bank activity', 'liability', 'credit', 'suspense', NULL, NULL, true, 'Bank lines not yet coded to an account, fund and budget line. Blocks month close.'),
  ('3000', 'Net assets without donor restrictions', 'net_assets', 'credit', 'unrestricted', 'Part X line 27', NULL, false, NULL),
  ('3100', 'Net assets with donor restrictions', 'net_assets', 'credit', 'restricted', 'Part X line 28', NULL, false, NULL),
  ('3900', 'Opening balance - to be allocated', 'net_assets', 'credit', 'opening', NULL, NULL, true, 'Temporary account used only while opening balances are set up; must be zero after setup.'),
  ('4000', 'Government grants', 'revenue', 'credit', 'grant', 'Part VIII line 1e', NULL, false, NULL),
  ('4010', 'Government contracts - fee for service', 'revenue', 'credit', 'program_service', 'Part VIII line 2', NULL, false, 'Hourly or unit billing under a government contract.'),
  ('4100', 'Foundation and corporate grants', 'revenue', 'credit', 'grant', 'Part VIII line 1f', NULL, false, NULL),
  ('4200', 'Individual contributions', 'revenue', 'credit', 'contribution', 'Part VIII line 1f', NULL, false, NULL),
  ('4210', 'Special events (gross)', 'revenue', 'credit', 'event', 'Part VIII line 8a', NULL, false, NULL),
  ('4300', 'In-kind contributions', 'revenue', 'credit', 'in_kind', 'Part VIII line 1g', NULL, false, NULL),
  ('4400', 'Program service fees', 'revenue', 'credit', 'program_service', 'Part VIII line 2', NULL, false, NULL),
  ('4500', 'Interest income', 'revenue', 'credit', 'investment', 'Part VIII line 3', NULL, false, NULL),
  ('4900', 'Other income', 'revenue', 'credit', 'other', 'Part VIII line 11', NULL, false, NULL),
  ('4950', 'Net assets released from restriction', 'revenue', 'credit', 'release', NULL, NULL, false, 'Internal reclassification when allowable costs post against a restricted fund.'),
  ('5000', 'Salaries and wages', 'expense', 'debit', 'personnel', 'Part IX line 7', NULL, false, NULL),
  ('5010', 'Officer compensation', 'expense', 'debit', 'personnel', 'Part IX line 5', 'management', false, NULL),
  ('5100', 'Payroll taxes', 'expense', 'debit', 'personnel', 'Part IX line 10', NULL, false, NULL),
  ('5110', 'Employee benefits', 'expense', 'debit', 'personnel', 'Part IX line 9', NULL, false, NULL),
  ('5200', 'Contract services - other', 'expense', 'debit', 'professional', 'Part IX line 11g', NULL, false, NULL),
  ('5210', 'Accounting fees', 'expense', 'debit', 'professional', 'Part IX line 11c', 'management', false, NULL),
  ('5220', 'Legal fees', 'expense', 'debit', 'professional', 'Part IX line 11b', 'management', false, NULL),
  ('5300', 'Advertising and promotion', 'expense', 'debit', 'operations', 'Part IX line 12', NULL, false, NULL),
  ('5400', 'Office expenses and supplies', 'expense', 'debit', 'operations', 'Part IX line 13', NULL, false, NULL),
  ('5410', 'Information technology and software', 'expense', 'debit', 'operations', 'Part IX line 14', NULL, false, NULL),
  ('5500', 'Occupancy (rent, storage, utilities)', 'expense', 'debit', 'operations', 'Part IX line 16', NULL, false, NULL),
  ('5600', 'Travel', 'expense', 'debit', 'operations', 'Part IX line 17', NULL, false, NULL),
  ('5610', 'Conferences, conventions and meetings', 'expense', 'debit', 'operations', 'Part IX line 19', NULL, false, NULL),
  ('5700', 'Insurance', 'expense', 'debit', 'operations', 'Part IX line 23', NULL, false, NULL),
  ('5800', 'Client assistance - rent and deposits', 'expense', 'debit', 'client_assistance', 'Part IX line 2', 'program', false, 'Rent and deposits paid to landlords for participants.'),
  ('5810', 'Client assistance - other', 'expense', 'debit', 'client_assistance', 'Part IX line 2', 'program', false, 'Other direct help paid for or to participants.'),
  ('5900', 'Bank fees', 'expense', 'debit', 'operations', 'Part IX line 24', 'management', false, NULL),
  ('5910', 'Government fees and licenses', 'expense', 'debit', 'operations', 'Part IX line 24', 'management', false, NULL),
  ('5920', 'Depreciation', 'expense', 'debit', 'operations', 'Part IX line 22', NULL, false, NULL),
  ('5990', 'Other expenses', 'expense', 'debit', 'operations', 'Part IX line 24', NULL, false, NULL)
ON CONFLICT (code) DO NOTHING;
