-- Seed data load for auth schema 
BEGIN;

-- =====================
-- clients
-- =====================
INSERT INTO auth."clients" ("client_id", "client_name", "created_dt", "updated_dt", "client_code", "contact_email")
VALUES
  (1, 'Mass TCS', '2025-10-30 16:23:22.960915', '2025-11-06 18:07:34', 'masstcs', 'director@masstcs.com'),
  (2, 'UMMS', '2025-11-05 16:42:24.862891', '2025-11-06 18:07:34', 'umms', 'director@umms.com'),
  (3, 'admin', '2025-11-18 20:26:23', '2025-11-18 20:26:23', 'admin', 'rks150203@gmail.com')
ON CONFLICT ("client_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.clients', 'client_id'), (SELECT COALESCE(MAX(client_id), 1) FROM auth."clients"), true);

-- =====================
-- facility
-- =====================
INSERT INTO auth."facility" ("facility_id", "facility_code", "facility_name", "facility_type", "facility_address", "client_id", "created_dt", "updated_dt", "updated_by")
VALUES
  (1, 'HQ', 'Health Quest', 'Facility', '100 Tech Park Dr, Columbus, OH', 1, '2025-11-06 12:14:05', '2025-11-06 12:14:05', 'seed'),
  (2, 'MPEAST', 'Medical Practice East', 'Facility', '200 Storage Way, Columbus, OH', 1, '2025-11-06 12:14:05', '2025-11-06 12:14:05', 'seed'),
  (3, 'SHARON', 'Sharon', 'Facility', '12 Wellness Ave, Boston, MA', 2, '2025-11-06 12:14:05', '2025-11-06 12:14:05', 'seed'),
  (4, 'NDH', 'North Dutchess Hospital', NULL, '100 Tech Park Dr, Columbus, OH', 2, '2025-11-06 12:14:05', '2025-11-06 12:14:05', 'seed')
ON CONFLICT ("facility_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.facility', 'facility_id'), (SELECT COALESCE(MAX(facility_id), 1) FROM auth."facility"), true);

-- =====================
-- client_modules
-- =====================
INSERT INTO auth."client_modules" ("client_id", "module_name", "licensed", "updated_dt", "client_module_id", "license_startdate", "license_enddate", "auto_renew")
VALUES
  (1, 'RxAsset', TRUE, '2025-10-30 16:23:27.281749', 1, NULL, NULL, TRUE),
  (1, 'RxAdmin', TRUE, '2025-11-05 19:11:31.317701', 2, NULL, NULL, TRUE),
  (1, 'RxCatalog', TRUE, '2025-11-05 19:11:31.317701', 3, NULL, NULL, TRUE),
  (1, 'RxPlan', TRUE, '2025-10-30 16:23:27.281749', 4, NULL, NULL, TRUE),
  (2, 'RxAdmin', FALSE, '2025-11-05 19:11:31.317701', 5, NULL, NULL, TRUE),
  (2, 'RxAssets', TRUE, '2025-11-05 19:11:31.317701', 6, NULL, NULL, TRUE),
  (2, 'RxPlan', TRUE, '2025-11-05 19:11:31.317701', 7, NULL, NULL, TRUE),
  (3, 'RxAdmin', TRUE, '2025-11-18 20:58:27.831562', 8, NULL, NULL, TRUE),
  (3, 'RxAssets', TRUE, '2025-11-18 20:58:27.831562', 9, NULL, NULL, TRUE),
  (3, 'RxPlan', FALSE, '2025-11-18 20:58:27.831562', 10, NULL, NULL, TRUE)
ON CONFLICT ("client_module_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.client_modules', 'client_module_id'), (SELECT COALESCE(MAX(client_module_id), 1) FROM auth."client_modules"), true);

-- =====================
-- modules
-- =====================
INSERT INTO auth."modules" ("module_id", "module_name", "display_name", "description", "is_active", "icon", "color", "display_order")
VALUES
  (1, 'RxAdmin', 'Rx Admin', 'User and client administration module', TRUE, 'users', '#3B82F6', 10),
  (2, 'RxAsset', 'Rx Asset', 'Asset tracking and management', TRUE, 'box', '#22C55E', 20),
  (3, 'RxCatalog', 'Rx Catalog', 'Product catalog management', TRUE, 'book', '#A855F7', 30),
  (4, 'RxPlan', 'Rx Plan', 'Planning and scheduling', TRUE, 'calendar', '#F97316', 40)
ON CONFLICT ("module_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.modules', 'module_id'), (SELECT COALESCE(MAX(module_id), 1) FROM auth."modules"), true);

-- =====================
-- users
-- =====================
INSERT INTO auth."users" ("user_id", "client_id", "email", "password_hash", "password_set_dt", "is_active", "mfa_enabled", "mfa_totp_secret", "updated_by", "created_dt", "updated_dt", "failed_attempts", "locked_until", "password_changed_at")
VALUES
  (1, 1, 'director@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:37.591638', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'seed', '2025-11-06 12:10:38', '2025-12-08 11:36:08', 0, NULL, '2026-02-03 14:23:59'),
  (2, 1, 'manager.hq@masstcs.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:37.591638', TRUE, TRUE, '6RT2B2E5T6HFIYQRBH2ADVFFAMHSHZ2J', 'seed', '2025-11-06 12:10:38', '2025-11-13 16:42:55', 0, NULL, '2026-02-03 14:23:59'),
  (3, 1, 'manager.mpeast@masstcs.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:37.591638', TRUE, TRUE, 'AHYHHGWN73P4MXXION5KFY4L2YXB4TJY', 'seed', '2025-11-06 12:10:38', '2025-11-17 14:41:54', 0, NULL, '2026-02-03 14:23:59'),
  (4, 1, 'technician.mpeast@masstcs.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:37.591638', TRUE, TRUE, 'HPCJV6NFRKJMZOGE2HU5AGAHF23W2KYN', 'seed', '2025-11-06 12:10:38', '2025-11-14 16:27:41', 0, NULL, '2026-02-03 14:23:59'),
  (5, 1, 'technician.hq@masstcs.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:37.591638', TRUE, FALSE, NULL, 'seed', '2025-11-06 12:10:38', '2025-11-06 12:10:38', 0, NULL, '2026-02-03 14:23:59'),
  (6, 2, 'director@umms.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:44.967841', TRUE, TRUE, 'YD625EFEV7U3O6DAGSCYB75KAXUB2NET', 'seed', '2025-11-06 12:10:45', '2025-12-08 18:10:09', 0, NULL, '2026-02-03 14:23:59'),
  (7, 2, 'manager.ndh@umms.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:44.967841', TRUE, FALSE, 'TIS754LOOQH3BSSZRS7A3H62MGAQXEK2', 'seed', '2025-11-06 12:10:45', '2025-12-08 18:18:40', 0, NULL, '2026-02-03 14:23:59'),
  (8, 2, 'manager.sharon@umms.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:44.967841', TRUE, FALSE, NULL, 'seed', '2025-11-06 12:10:45', '2025-11-06 12:10:45', 0, NULL, '2026-02-03 14:23:59'),
  (9, 2, 'technician.ndh@umms.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:44.967841', TRUE, FALSE, NULL, 'seed', '2025-11-06 12:10:45', '2025-11-06 12:10:45', 0, NULL, '2026-02-03 14:23:59'),
  (10, 2, 'technician.sharon@umms.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-06 12:10:44.967841', TRUE, FALSE, NULL, 'seed', '2025-11-06 12:10:45', '2025-11-06 12:10:45', 0, NULL, '2026-02-03 14:23:59'),
  (11, 3, 'rks150203@gmail.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-11-18 13:51:48.016059', TRUE, TRUE, 'AEDG2UX7I2Q3R7YTAUDCYR2KVQTETDGO', 'seed', '2025-11-18 13:51:48', '2025-11-18 20:40:41', 0, NULL, '2026-02-03 14:23:59'),
  (12, 1, 'test@masstcs.com', '$2a$06$h1CZq7qmrynosmOmNKhSNOCBC9ynxRV0.fBqIKY7cZjlKBIOdVRAW', '2025-12-05 11:35:47.635066', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'seed', '2025-12-05 11:35:48', '2025-12-05 11:35:48', 0, NULL, '2026-02-03 14:23:59'),
  (17, 1, 'test4@masstcs.com', '$2a$06$ZEnd.ros.pmTQefWRUzH5eNMZa9x0vwdc.tT3sCCWC1N5HDl.POL2', '2025-12-08 12:01:48.896509', TRUE, FALSE, NULL, 'admin', '2025-12-08 12:01:49', '2025-12-08 12:01:49', 0, NULL, '2026-02-03 14:23:59'),
  (47, 1, 'director1@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-09 11:25:23.005204', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'seed', '2025-12-09 11:25:23', '2025-12-09 11:25:23', 0, NULL, '2026-02-03 14:23:59'),
  (101, 1, 'santosh@test.com', '$2b$12$K4UzKT3EBXGuiJhC/uWpSO4S9CbA8eTRC7j9C9/kRdNSiSd2b.1Ka', '2025-12-08 11:37:48.222818', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'seed', '2025-12-08 11:37:48', '2025-12-08 10:39:19', 0, NULL, '2026-02-03 14:23:59'),
  (121, 1, 'testnss@masstcs.com', '$2b$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-08 10:53:01.924077', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'admin', '2025-12-08 10:53:02', '2025-12-08 10:55:01', 0, NULL, '2026-02-03 14:23:59'),
  (123, 1, 'director@masstech.com', '$2b$12$TObfNCYfamlZ5EZWhGlopeQ0zUVqxtqBz/VcZI.Rjh4aPVvHNUPmi', '2025-12-09 11:29:35.405634', TRUE, TRUE, 'TM3VEHHPAMLERCIBJZQATOAILXZFT62Z', 'seed', '2025-12-09 11:29:35', '2025-12-09 12:01:40', 0, NULL, '2026-02-03 14:23:59'),
  (126, 1, 'ashley.test2@umms.com', '$2b$12$5fOicxqO3UiGd9E253ISqeTGUR7wyGlGVko1d7e4B8.dwoHAhld0G', '2025-12-22 21:35:16.447964', TRUE, FALSE, NULL, NULL, '2025-12-22 21:35:16', '2025-12-22 21:35:16', 0, NULL, '2026-02-03 14:23:59'),
  (128, 1, 'ashley.test3@umms.com', '$2b$12$IbEdXAk8iq0bugV6DMalZu8iEocCcj2s6cxxdkooZLsQ3xXeNaaI.', '2025-12-22 21:37:26.845057', TRUE, FALSE, NULL, NULL, '2025-12-22 21:37:27', '2025-12-22 21:37:27', 0, NULL, '2026-02-03 14:23:59'),
  (130, 1, 'bppamala@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 10:33:52.710837', TRUE, TRUE, 'F5YRJCHPUUWFOWJTCJ3QTYIPBFPQPU2N', NULL, '2025-12-23 10:33:53', '2025-12-23 10:47:10', 0, NULL, '2026-02-03 14:23:59'),
  (131, 1, 'ekotapuri@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 10:36:52.521578', TRUE, FALSE, 'OBOPHHCBBS5YRU74G5IUF6X54WBY2AY6', NULL, '2025-12-23 10:36:53', '2025-12-23 10:47:18', 0, NULL, '2026-02-03 14:23:59'),
  (132, 1, 'maconner@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 10:37:13.146632', TRUE, TRUE, 'VSMBRQ4LAADZ3S27JM4SB4GXX4MDX4Y4', 'maconner@masstcs.com', '2025-12-23 10:37:13', '2026-01-19 15:31:26', 0, NULL, '2026-02-03 14:23:59'),
  (133, 1, 'rdummala@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 10:41:45.794808', TRUE, TRUE, 'TNCIX3DAFLX7PJ7X5SVXHJBS4BL37HGL', NULL, '2025-12-23 10:41:46', '2025-12-23 10:45:41', 0, NULL, '2026-02-03 14:23:59'),
  (134, 1, 'strpadala@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 12:36:47.990608', TRUE, TRUE, 'HSY3ASSEKDGCYBR2JZKQV3VWC6INFS3K', NULL, '2025-12-23 12:36:48', '2025-12-23 12:42:18', 0, NULL, '2026-02-03 14:23:59'),
  (135, 1, 'ssbpudi@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 12:37:35.488718', TRUE, TRUE, 'V3ZT4ATUDAJ3X2ZTNVKO6FFTIEIOL35G', 'ssbpudi@masstcs.com', '2025-12-23 12:37:35', '2026-01-13 17:44:54', 0, NULL, '2026-02-03 14:23:59'),
  (136, 1, 'apparisapogu@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 12:38:16.315446', TRUE, TRUE, '3YUMVGFP3EZG7PDQFEB2GJK4MURDVZSR', NULL, '2025-12-23 12:38:16', '2026-01-05 16:19:20', 0, NULL, '2026-02-03 14:23:59'),
  (137, 1, 'mxavierselvan@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 12:40:02.853303', TRUE, TRUE, 'PBMB7OL4EB5HBZG2ZZZTHWNDX4YHG4BH', NULL, '2025-12-23 12:40:03', '2026-01-08 15:52:51', 0, NULL, '2026-02-03 14:23:59'),
  (138, 1, 'ssnelavala@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2025-12-23 12:41:11.056976', TRUE, TRUE, 'EFXADMKKRXGNMFUWMZIWL7INWUNBWO6E', NULL, '2025-12-23 12:41:11', '2025-12-24 10:39:16', 0, NULL, '2026-02-03 14:23:59'),
  (139, 1, 'ashley.test4@umms.com', '$2b$12$L18yF9NDFnJf4E5GVqqif.WDB/vmbf3art6nnenXsu3sMIRGNM/a2', '2025-12-23 19:21:47.41581', TRUE, TRUE, '65C2HUIUGA5POJLIYV4N7VR5DVPWJAJE', NULL, '2025-12-23 19:21:47', '2025-12-29 20:51:38', 0, NULL, '2026-02-03 14:23:59'),
  (140, 1, 'dbsubramani@masstcs.com', '$2b$12$AE9wMOEgoE.Pk9DlTfr/TO/U19Qlc0/8IJYgoYsQw9clYNHSF075m', '2026-01-14 11:49:05.206123', TRUE, TRUE, 'MW5J2OPEJYL2JULEEXUKX27TRFFLPDFT', 'dbsubramani@masstcs.com', '2026-01-08 16:08:06', '2026-01-14 11:50:24', 0, NULL, '2026-02-03 14:23:59'),
  (141, 1, 'ssyalla@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2026-01-08 16:08:24.423394', TRUE, TRUE, 'JZ5ELZZOC76VOZFPJAUH4QVE5NOOPFFK', NULL, '2026-01-08 16:08:24', '2026-01-19 01:40:44', 0, NULL, '2026-02-03 14:23:59'),
  (142, 1, 'sdeekollu@masstcs.com', '$2a$12$zK17GLDstbCfbeSuu4gzxebhYeap.i/QdvgMNxu.NR5yWEUe5dFoG', '2026-01-08 16:13:45.946686', TRUE, FALSE, NULL, NULL, '2026-01-08 16:13:46', '2026-01-08 16:13:46', 0, NULL, '2026-02-03 14:23:59')
ON CONFLICT ("user_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.users', 'user_id'), (SELECT COALESCE(MAX(user_id), 1) FROM auth."users"), true);

-- =====================
-- license_allocation
-- =====================
-- Mass TCS (client_id=1) licenses for director@masstcs.com (user_id=1)
INSERT INTO auth."license_allocation" ("license_id", "client_id", "module_id", "license_code", "license_type", "facility_id", "user_id", "license_start_date", "license_end_date", "license_status", "updated_by")
VALUES
  -- Director - Full access to all modules, org-wide (no facility_id - works across all facilities)
  (1, 1, 1, 'FAP-1-1-1', 'Full', NULL, 1, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (2, 1, 2, 'FAP-1-2-1', 'Full', NULL, 1, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (3, 1, 3, 'FAP-1-3-1', 'Full', NULL, 1, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (4, 1, 4, 'FAP-1-4-1', 'Full', NULL, 1, '2025-10-01', '2026-12-31', 'active', 'seed'),
  
  -- Manager HQ (user_id=2) - Full access to modules at HQ facility
  (5, 1, 1, 'FAP-1-1-2', 'Full', 1, 2, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (6, 1, 2, 'FAP-1-2-2', 'Full', 1, 2, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (7, 1, 4, 'FAP-1-4-2', 'Full', 1, 2, '2025-10-01', '2026-12-31', 'active', 'seed'),
  
  -- Manager MPEAST (user_id=3) - Full access at MPEAST facility
  (8, 1, 1, 'FAP-1-1-3', 'Full', 2, 3, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (9, 1, 2, 'FAP-1-2-3', 'Full', 2, 3, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (10, 1, 4, 'FAP-1-4-3', 'Full', 2, 3, '2025-10-01', '2026-12-31', 'active', 'seed'),
  
  -- Technician MPEAST (user_id=4) - ReadOnly access at MPEAST
  (11, 1, 2, 'ROP-1-2-4', 'ReadOnly', 2, 4, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (12, 1, 4, 'ROP-1-4-4', 'ReadOnly', 2, 4, '2025-10-01', '2026-12-31', 'active', 'seed'),
  
  -- Technician HQ (user_id=5) - ReadOnly access at HQ
  (13, 1, 2, 'ROP-1-2-5', 'ReadOnly', 1, 5, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (14, 1, 4, 'ROP-1-4-5', 'ReadOnly', 1, 5, '2025-10-01', '2026-12-31', 'active', 'seed'),
  
  -- UMMS (client_id=2) licenses for director@umms.com (user_id=6)
  (15, 2, 2, 'FAP-2-2-6', 'Full', NULL, 6, '2025-11-01', '2026-12-31', 'active', 'seed'),
  (16, 2, 4, 'FAP-2-4-6', 'Full', NULL, 6, '2025-11-01', '2026-12-31', 'active', 'seed'),
  
  -- Manager NDH (user_id=7)
  (17, 2, 2, 'FAP-2-2-7', 'Full', 4, 7, '2025-11-01', '2026-12-31', 'active', 'seed'),
  (18, 2, 4, 'FAP-2-4-7', 'Full', 4, 7, '2025-11-01', '2026-12-31', 'active', 'seed'),
  
  -- Manager Sharon (user_id=8)
  (19, 2, 2, 'FAP-2-2-8', 'Full', 3, 8, '2025-11-01', '2026-12-31', 'active', 'seed'),
  (20, 2, 4, 'FAP-2-4-8', 'Full', 3, 8, '2025-11-01', '2026-12-31', 'active', 'seed'),
  
  -- Admin client (client_id=3) for rks150203@gmail.com (user_id=11)
  (21, 3, 1, 'FAP-3-1-11', 'Full', NULL, 11, '2025-11-01', '2026-12-31', 'active', 'seed'),
  (22, 3, 2, 'FAP-3-2-11', 'Full', NULL, 11, '2025-11-01', '2026-12-31', 'active', 'seed'),

  -- Additional licenses for testing - Full access to all modules for user_ids of masstcs client (client_id=1)
  (23, 1, 1, 'FAP-130-1-1', 'Full', NULL, 130, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (24, 1, 2, 'FAP-130-2-1', 'Full', NULL, 130, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (25, 1, 3, 'FAP-130-3-1', 'Full', NULL, 130, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (26, 1, 4, 'FAP-130-4-1', 'Full', NULL, 130, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (27, 1, 1, 'FAP-131-1-1', 'Full', NULL, 131, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (28, 1, 2, 'FAP-131-2-1', 'Full', NULL, 131, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (29, 1, 3, 'FAP-131-3-1', 'Full', NULL, 131, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (30, 1, 4, 'FAP-131-4-1', 'Full', NULL, 131, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (31, 1, 1, 'FAP-132-1-1', 'Full', NULL, 132, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (32, 1, 2, 'FAP-132-2-1', 'Full', NULL, 132, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (33, 1, 3, 'FAP-132-3-1', 'Full', NULL, 132, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (34, 1, 4, 'FAP-132-4-1', 'Full', NULL, 132, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (35, 1, 1, 'FAP-133-1-1', 'Full', NULL, 133, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (36, 1, 2, 'FAP-133-2-1', 'Full', NULL, 133, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (37, 1, 3, 'FAP-133-3-1', 'Full', NULL, 133, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (38, 1, 4, 'FAP-133-4-1', 'Full', NULL, 133, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (39, 1, 1, 'FAP-134-1-1', 'Full', NULL, 134, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (40, 1, 2, 'FAP-134-2-1', 'Full', NULL, 134, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (41, 1, 3, 'FAP-134-3-1', 'Full', NULL, 134, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (42, 1, 4, 'FAP-134-4-1', 'Full', NULL, 134, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (43, 1, 1, 'FAP-135-1-1', 'Full', NULL, 135, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (44, 1, 2, 'FAP-135-2-1', 'Full', NULL, 135, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (45, 1, 3, 'FAP-135-3-1', 'Full', NULL, 135, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (46, 1, 4, 'FAP-135-4-1', 'Full', NULL, 135, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (47, 1, 1, 'FAP-136-1-1', 'Full', NULL, 136, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (48, 1, 2, 'FAP-136-2-1', 'Full', NULL, 136, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (49, 1, 3, 'FAP-136-3-1', 'Full', NULL, 136, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (50, 1, 4, 'FAP-136-4-1', 'Full', NULL, 136, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (51, 1, 1, 'FAP-137-1-1', 'Full', NULL, 137, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (52, 1, 2, 'FAP-137-2-1', 'Full', NULL, 137, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (53, 1, 3, 'FAP-137-3-1', 'Full', NULL, 137, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (54, 1, 4, 'FAP-137-4-1', 'Full', NULL, 137, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (55, 1, 1, 'FAP-138-1-1', 'Full', NULL, 138, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (56, 1, 2, 'FAP-138-2-1', 'Full', NULL, 138, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (57, 1, 3, 'FAP-138-3-1', 'Full', NULL, 138, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (58, 1, 4, 'FAP-138-4-1', 'Full', NULL, 138, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (59, 1, 1, 'FAP-139-1-1', 'Full', NULL, 139, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (60, 1, 2, 'FAP-139-2-1', 'Full', NULL, 139, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (61, 1, 3, 'FAP-139-3-1', 'Full', NULL, 139, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (62, 1, 4, 'FAP-139-4-1', 'Full', NULL, 139, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (63, 1, 1, 'FAP-140-1-1', 'Full', NULL, 140, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (64, 1, 2, 'FAP-140-2-1', 'Full', NULL, 140, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (65, 1, 3, 'FAP-140-3-1', 'Full', NULL, 140, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (66, 1, 4, 'FAP-140-4-1', 'Full', NULL, 140, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (67, 1, 1, 'FAP-141-1-1', 'Full', NULL, 141, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (68, 1, 2, 'FAP-141-2-1', 'Full', NULL, 141, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (69, 1, 3, 'FAP-141-3-1', 'Full', NULL, 141, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (70, 1, 4, 'FAP-141-4-1', 'Full', NULL, 141, '2025-10-01', '2026-12-31', 'active', 'seed'),

  (71, 1, 1, 'FAP-142-1-1', 'Full', NULL, 142, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (72, 1, 2, 'FAP-142-2-1', 'Full', NULL, 142, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (73, 1, 3, 'FAP-142-3-1', 'Full', NULL, 142, '2025-10-01', '2026-12-31', 'active', 'seed'),
  (74, 1, 4, 'FAP-142-4-1', 'Full', NULL, 142, '2025-10-01', '2026-12-31', 'active', 'seed')
ON CONFLICT ("license_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.license_allocation', 'license_id'), (SELECT COALESCE(MAX(license_id), 1) FROM auth."license_allocation"), true);

-- =====================
-- password_reset
-- =====================
INSERT INTO auth."password_reset" ("reset_id", "user_id", "token_hash", "created_dt", "expires_dt", "used_dt", "updated_by", "updated_dt", "token_type")
VALUES
  (1, 140, '448740fd05318defcc4ae51a78f9aa0494663f426c4675d9b6813b52e94c2f2e', '2026-01-14 11:47:34', '2026-01-14 17:17:31.350939', '2026-01-14 11:49:05.206123', NULL, '2026-01-14 11:49:05', 'forgot'),
  (2, 132, '745c585248ebb043044be37810a6eb3880fe9a557838bbe325015f6e92bbb068', '2026-01-19 14:44:55', '2026-01-19 20:14:52.255261', NULL, NULL, '2026-01-19 14:44:55', 'forgot'),
  (3, 137, '64e7509d4f547ef65d381d9667b20f772fd5bc1bd45774f2f3be131aadd8a761', '2026-01-19 15:22:39', '2026-01-19 20:52:36.49494', NULL, NULL, '2026-01-19 15:22:39', 'forgot')
ON CONFLICT ("reset_id") DO NOTHING;
SELECT setval(pg_get_serial_sequence('auth.password_reset', 'reset_id'), (SELECT COALESCE(MAX(reset_id), 1) FROM auth."password_reset"), true);
COMMIT;