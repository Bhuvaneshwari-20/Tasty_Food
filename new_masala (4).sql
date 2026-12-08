-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Dec 04, 2026 at 11:46 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `new_masala`
--

-- --------------------------------------------------------

--
-- Table structure for table `audit_logs`
--

CREATE TABLE `audit_logs` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED DEFAULT NULL,
  `action` enum('CREATE','UPDATE','DELETE','APPROVE','LOGIN','STATUS_CHANGE','REJECT','CANCEL','CLOSE') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `table_name` varchar(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `record_id` varchar(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `old_values` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `new_values` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `ip_address` varchar(45) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `audit_logs`
--

INSERT INTO `audit_logs` (`id`, `user_id`, `action`, `table_name`, `record_id`, `old_values`, `new_values`, `ip_address`, `created_at`) VALUES
(1, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-19 09:07:35'),
(2, 2, 'CREATE', 'materials', '1', NULL, '{\"id\":1,\"material_code\":\"TEST123\",\"material_name\":\"test\",\"sku\":\"TEST123\",\"place\":null,\"category_id\":1,\"unit\":\"GRAM\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:38:31\",\"updated_at\":\"2026-11-19 14:38:31\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:08:31'),
(3, 2, 'CREATE', 'materials', '2', NULL, '{\"id\":2,\"material_code\":\"IDLY-11111\",\"material_name\":\"idlly\",\"sku\":\"IDLY-11111\",\"place\":null,\"category_id\":1,\"unit\":\"KG\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:59:18\",\"updated_at\":\"2026-11-19 14:59:18\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:29:18'),
(4, 2, 'UPDATE', 'materials', '2', '{\"id\":2,\"material_code\":\"IDLY-11111\",\"material_name\":\"idlly\",\"sku\":\"IDLY-11111\",\"place\":null,\"category_id\":1,\"unit\":\"KG\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:59:18\",\"updated_at\":\"2026-11-19 14:59:18\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '{\"id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idlly\",\"sku\":\"IDLY-10000\",\"place\":null,\"category_id\":1,\"unit\":\"KG\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:59:18\",\"updated_at\":\"2026-11-19 14:59:39\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:29:39'),
(5, 2, 'UPDATE', 'materials', '2', '{\"id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idlly\",\"sku\":\"IDLY-10000\",\"place\":null,\"category_id\":1,\"unit\":\"KG\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:59:18\",\"updated_at\":\"2026-11-19 14:59:39\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '{\"id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\",\"sku\":\"IDLY-10000\",\"place\":null,\"category_id\":1,\"unit\":\"GRAM\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 14:59:18\",\"updated_at\":\"2026-11-19 14:59:46\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:29:46'),
(6, 2, 'DELETE', 'materials', '1', '{\"id\":1,\"material_code\":\"TEST123\",\"material_name\":\"test\"}', NULL, '::ffff:10.0.250.222', '2026-11-19 09:29:54'),
(7, 2, 'CREATE', 'materials', '3', NULL, '{\"id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"sku\":\"POPUP-\",\"place\":null,\"category_id\":1,\"unit\":\"KG\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 15:00:25\",\"updated_at\":\"2026-11-19 15:00:25\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:30:25'),
(8, 1, 'CREATE', 'materials', '4', NULL, '{\"id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"sku\":\"TT\",\"place\":null,\"category_id\":1,\"unit\":\"GRAM\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 15:05:47\",\"updated_at\":\"2026-11-19 15:05:47\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 09:35:47'),
(9, 2, 'CREATE', 'materials', '5', NULL, '{\"id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"sku\":\"TES\",\"place\":null,\"category_id\":1,\"unit\":\"GRAM\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 15:09:43\",\"updated_at\":\"2026-11-19 15:09:43\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:39:43'),
(10, 2, 'CREATE', 'machine_types', '7', NULL, '{\"name\":\"mixer\"}', '::ffff:10.0.250.222', '2026-11-19 09:40:39'),
(11, 1, 'CREATE', 'product_master', '1', NULL, '{\"id\":1,\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 15:13:42\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-19 09:43:42'),
(12, 1, 'CREATE', 'recipe_master', '1', NULL, '{\"id\":1,\"recipe_no\":\"RCP-2026-0001\",\"product_id\":1,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 15:16:37\",\"remarks\":null,\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"created_by_name\":\"System Admin\",\"ingredients\":[{\"id\":1,\"material_id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":2,\"material_id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":3,\"material_id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":4,\"material_id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-19 09:46:37'),
(13, 2, 'CREATE', 'recipe_master', '2', '{\"id\":1,\"recipe_no\":\"RCP-2026-0001\",\"product_id\":1,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 15:16:37\",\"remarks\":null,\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"created_by_name\":\"System Admin\",\"ingredients\":[{\"id\":1,\"material_id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":2,\"material_id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":3,\"material_id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":4,\"material_id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}]}', '{\"id\":2,\"recipe_no\":\"RCP-2026-0001-V2\",\"product_id\":1,\"version_no\":2,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 15:16:49\",\"remarks\":\"Removed: idllyaa\",\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":5,\"material_id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":6,\"material_id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":7,\"material_id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}],\"changes\":{\"added\":[],\"removed\":[\"idllyaa\"],\"qty\":[]}}', '::ffff:10.0.250.222', '2026-11-19 09:46:49'),
(14, 2, 'CREATE', 'vendors', '1', NULL, '{\"id\":1,\"vendor_code\":\"VEN-001\",\"vendor_name\":\"test\",\"ref_no\":null,\"account_name\":null,\"opening_balance\":0,\"account_group\":null,\"contact_person\":\"Kishore Vengatesan\",\"md_name\":null,\"mobile\":\"9952146365\",\"landline\":null,\"sms\":null,\"email\":null,\"address\":\"No 2/379 Mel Thinnappatti ,Thinnapatti(PO) ,Kadayamapatti(TK) ,Salem(DT)\",\"place\":null,\"street\":\"No 2/379 Mel Thinnappatti ,Thinnapatti(PO) ,Kadayamapatti(TK) ,Salem(DT)\",\"city\":\"SALEM\",\"state\":\"Tamil Nadu\",\"district\":null,\"pin_code\":\"636305\",\"gst_number\":null,\"pan_no\":null,\"bank_name\":null,\"bank_branch\":null,\"bank_account_no\":null,\"ifsc_code\":null,\"payment_terms\":null,\"status\":\"ACTIVE\",\"created_at\":\"2026-11-19 15:17:05\",\"materials\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:47:06'),
(15, 2, 'STATUS_CHANGE', 'vendors', '1', '{\"status\":\"ACTIVE\"}', '{\"status\":\"INACTIVE\"}', '::ffff:10.0.250.222', '2026-11-19 09:47:25'),
(16, 2, 'STATUS_CHANGE', 'vendors', '1', '{\"status\":\"INACTIVE\"}', '{\"status\":\"ACTIVE\"}', '::ffff:10.0.250.222', '2026-11-19 09:47:28'),
(17, 2, 'CREATE', 'pack_sizes', '1', NULL, '{\"id\":1,\"weight_grams\":10,\"is_active\":true,\"used_count\":0,\"label\":\"10 GM\"}', '::ffff:10.0.250.222', '2026-11-19 09:48:54'),
(18, 2, 'CREATE', 'product_packing_rates', '1', NULL, '{\"weight_grams\":10,\"packing_size_label\":\"10 GM\",\"sku_code\":\"PRD001-10G\",\"mrp\":150,\"effective_from\":\"2026-11-19\",\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0}', '::ffff:10.0.250.222', '2026-11-19 09:48:54'),
(19, 2, 'CREATE', 'pack_sizes', '2', NULL, '{\"id\":2,\"weight_grams\":10000,\"is_active\":true,\"used_count\":0,\"label\":\"10 KG\"}', '::ffff:10.0.250.222', '2026-11-19 09:50:49'),
(20, 2, 'CREATE', 'product_packing_rates', '2', NULL, '{\"weight_grams\":10000,\"packing_size_label\":\"10 KG\",\"sku_code\":\"PRD001-10000G\",\"mrp\":150,\"effective_from\":\"2026-11-19\",\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0}', '::ffff:10.0.250.222', '2026-11-19 09:50:50'),
(21, 2, 'CREATE', 'pack_sizes', '3', NULL, '{\"id\":3,\"weight_grams\":15,\"is_active\":true,\"used_count\":0,\"label\":\"15 GM\"}', '::ffff:10.0.250.222', '2026-11-19 09:51:03'),
(22, 2, 'CREATE', 'product_packing_rates', '3', NULL, '{\"weight_grams\":15,\"packing_size_label\":\"15 GM\",\"sku_code\":\"PRD001-15G\",\"mrp\":150,\"effective_from\":\"2026-11-19\",\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0}', '::ffff:10.0.250.222', '2026-11-19 09:51:04'),
(23, 2, 'CREATE', 'machine_master', '1', NULL, '{\"machine_code\":\"MAC-001\",\"qr_token\":\"163eea9e472a7bfd27ae6b6e307250f8\",\"machine_name\":\"test\",\"machine_type\":\"GRINDING\",\"manufacturer\":\"test\",\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":1,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null}', '::ffff:10.0.250.222', '2026-11-19 09:52:09'),
(24, 2, 'UPDATE', 'machine_master', '1', '{\"id\":1,\"machine_code\":\"MAC-001\",\"machine_name\":\"test\",\"machine_type\":\"GRINDING\",\"manufacturer\":\"test\",\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":1,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null,\"created_at\":\"2026-11-19 15:22:09\",\"qr_token\":\"163eea9e472a7bfd27ae6b6e307250f8\",\"tare_weight_kg\":null,\"operator_name\":\"System Admin\",\"machine_type_name\":\"Grinding\"}', '{\"machine_name\":\"test\",\"machine_type\":\"BLENDING\",\"manufacturer\":\"test\",\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":1,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null}', '::ffff:10.0.250.222', '2026-11-19 09:52:31'),
(25, 2, 'UPDATE', 'machine_master', '1', '{\"id\":1,\"machine_code\":\"MAC-001\",\"machine_name\":\"test\",\"machine_type\":\"BLENDING\",\"manufacturer\":\"test\",\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":1,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null,\"created_at\":\"2026-11-19 15:22:09\",\"qr_token\":\"163eea9e472a7bfd27ae6b6e307250f8\",\"tare_weight_kg\":null,\"operator_name\":\"System Admin\",\"machine_type_name\":\"Blending\"}', '{\"machine_name\":\"test\",\"machine_type\":\"WEIGHING\",\"manufacturer\":\"test\",\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":1,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null}', '::ffff:10.0.250.222', '2026-11-19 09:53:04'),
(26, 2, 'CREATE', 'recipe_master', '3', '{\"id\":2,\"recipe_no\":\"RCP-2026-0001-V2\",\"product_id\":1,\"version_no\":2,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 15:16:49\",\"remarks\":\"Removed: idllyaa\",\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":5,\"material_id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":6,\"material_id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":7,\"material_id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}]}', '{\"id\":3,\"recipe_no\":\"RCP-2026-0001-V3\",\"product_id\":1,\"version_no\":3,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 15:23:23\",\"remarks\":\"Added: idllyaa\",\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":8,\"material_id\":4,\"material_code\":\"TT\",\"material_name\":\"test\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":9,\"material_id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":10,\"material_id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0},{\"id\":11,\"material_id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}],\"changes\":{\"added\":[\"idllyaa\"],\"removed\":[],\"qty\":[]}}', '::ffff:10.0.250.222', '2026-11-19 09:53:23'),
(27, 2, 'UPDATE', 'vendors', '1', '{\"id\":1,\"vendor_code\":\"VEN-001\",\"vendor_name\":\"test\",\"ref_no\":null,\"account_name\":null,\"opening_balance\":0,\"account_group\":null,\"contact_person\":\"Kishore Vengatesan\",\"md_name\":null,\"mobile\":\"9952146365\",\"landline\":null,\"sms\":null,\"email\":null,\"address\":\"No 2/379 Mel Thinnappatti ,Thinnapatti(PO) ,Kadayamapatti(TK) ,Salem(DT)\",\"place\":null,\"street\":\"No 2/379 Mel Thinnappatti ,Thinnapatti(PO) ,Kadayamapatti(TK) ,Salem(DT)\",\"city\":\"SALEM\",\"state\":\"Tamil Nadu\",\"district\":null,\"pin_code\":\"636305\",\"gst_number\":null,\"pan_no\":null,\"bank_name\":null,\"bank_branch\":null,\"bank_account_no\":null,\"ifsc_code\":null,\"payment_terms\":null,\"status\":\"ACTIVE\",\"created_at\":\"2026-11-19 15:17:05\",\"materials\":[]}', '{\"id\":1,\"vendor_code\":\"VEN-001\",\"vendor_name\":\"test\",\"ref_no\":null,\"account_name\":null,\"opening_balance\":0,\"account_group\":null,\"contact_person\":null,\"md_name\":null,\"mobile\":\"8888888888\",\"landline\":null,\"sms\":null,\"email\":null,\"address\":null,\"place\":null,\"street\":null,\"city\":null,\"state\":null,\"district\":null,\"pin_code\":null,\"gst_number\":null,\"pan_no\":null,\"bank_name\":null,\"bank_branch\":null,\"bank_account_no\":null,\"ifsc_code\":null,\"payment_terms\":null,\"status\":\"ACTIVE\",\"created_at\":\"2026-11-19 15:17:05\",\"materials\":[]}', '::ffff:10.0.250.222', '2026-11-19 09:55:14'),
(28, 1, 'DELETE', 'recipe_master', '1', '{\"product_id\":1,\"product_name\":\"chicken masala\",\"versions\":[{\"id\":1,\"recipe_no\":\"RCP-2026-0001\",\"version_no\":1},{\"id\":2,\"recipe_no\":\"RCP-2026-0001-V2\",\"version_no\":2},{\"id\":3,\"recipe_no\":\"RCP-2026-0001-V3\",\"version_no\":3}]}', NULL, '::ffff:10.0.250.146', '2026-11-19 09:56:25'),
(29, 1, 'DELETE', 'product_master', '1', '{\"id\":1,\"product_code\":\"PRD001\",\"product_name\":\"chicken masala\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 15:13:42\",\"packs\":[{\"id\":1,\"product_id\":1,\"sku_code\":\"PRD001-10G\",\"packing_size_label\":\"10 GM\",\"weight_grams\":10,\"mrp\":150,\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0,\"price_per_kg\":15000,\"is_active\":true,\"mrp_from\":\"2026-11-19\",\"next_mrp\":null,\"mrp_history\":[{\"id\":1,\"mrp\":150,\"effective_from\":\"2026-11-19\",\"effective_to\":null,\"status\":\"CURRENT\"}]},{\"id\":3,\"product_id\":1,\"sku_code\":\"PRD001-15G\",\"packing_size_label\":\"15 GM\",\"weight_grams\":15,\"mrp\":150,\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0,\"price_per_kg\":10000,\"is_active\":true,\"mrp_from\":\"2026-11-19\",\"next_mrp\":null,\"mrp_history\":[{\"id\":3,\"mrp\":150,\"effective_from\":\"2026-11-19\",\"effective_to\":null,\"status\":\"CURRENT\"}]},{\"id\":2,\"product_id\":1,\"sku_code\":\"PRD001-10000G\",\"packing_size_label\":\"10 KG\",\"weight_grams\":10000,\"mrp\":150,\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0,\"price_per_kg\":15,\"is_active\":true,\"mrp_from\":\"2026-11-19\",\"next_mrp\":null,\"mrp_history\":[{\"id\":2,\"mrp\":150,\"effective_from\":\"2026-11-19\",\"effective_to\":null,\"status\":\"CURRENT\"}]}]}', '{\"deleted_recipe_versions\":0}', '::ffff:10.0.250.146', '2026-11-19 09:58:36'),
(30, 1, 'CREATE', 'product_master', '2', NULL, '{\"id\":2,\"product_code\":\"PRD002\",\"product_name\":\"ree\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 15:28:42\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-19 09:58:42'),
(31, 1, 'CREATE', 'recipe_master', '4', NULL, '{\"id\":4,\"recipe_no\":\"RCP-2026-0002\",\"product_id\":2,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 15:28:42\",\"remarks\":null,\"product_code\":\"PRD002\",\"product_name\":\"ree\",\"created_by_name\":\"System Admin\",\"ingredients\":[{\"id\":12,\"material_id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":0,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-19 09:58:42'),
(32, 1, 'DELETE', 'product_master', '2', '{\"id\":2,\"product_code\":\"PRD002\",\"product_name\":\"ree\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 15:28:42\",\"packs\":[]}', '{\"deleted_recipe_versions\":1}', '::ffff:10.0.250.146', '2026-11-19 09:58:43'),
(33, 1, 'DELETE', 'materials', '5', '{\"id\":5,\"material_code\":\"TES\",\"material_name\":\"testss\"}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:22:53'),
(34, 1, 'DELETE', 'materials', '4', '{\"id\":4,\"material_code\":\"TT\",\"material_name\":\"test\"}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:22:55'),
(35, 1, 'DELETE', 'materials', '3', '{\"id\":3,\"material_code\":\"POPUP-\",\"material_name\":\"powerful\"}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:22:57'),
(36, 1, 'DELETE', 'materials', '2', '{\"id\":2,\"material_code\":\"IDLY-10000\",\"material_name\":\"idllyaa\"}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:22:58'),
(37, 1, 'CREATE', 'materials', '6', NULL, '{\"id\":6,\"material_code\":\"123\",\"material_name\":\"test\",\"sku\":\"123\",\"place\":null,\"category_id\":1,\"unit\":\"GRAM\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 15:53:05\",\"updated_at\":\"2026-11-19 15:53:05\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:23:05'),
(38, 1, 'CREATE', 'materials', '7', NULL, '{\"id\":7,\"material_code\":\"AS\",\"material_name\":\"test2\",\"sku\":\"AS\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:00:03\",\"updated_at\":\"2026-11-19 16:00:03\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:30:03'),
(39, 1, 'CREATE', 'material_stock_transactions', '1', NULL, '{\"type\":\"INWARD\",\"material_id\":6,\"vendor_id\":1,\"reference_no\":\"TEST\",\"qty\":120,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.146', '2026-11-19 10:30:36'),
(40, 1, 'CREATE', 'material_stock_transactions', '2', NULL, '{\"type\":\"INWARD\",\"material_id\":7,\"vendor_id\":1,\"reference_no\":\"21\",\"qty\":123,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.146', '2026-11-19 10:32:14'),
(41, 1, 'UPDATE', 'material_stock_transactions', '1', '{\"vendor_id\":1,\"reference_no\":\"TEST\",\"qty\":120,\"date\":\"2026-11-19\",\"remarks\":\"test\"}', '{\"vendor_id\":1,\"reference_no\":\"TEST\",\"qty\":10,\"date\":\"2026-11-19\",\"remarks\":\"test\"}', '::ffff:10.0.250.146', '2026-11-19 10:34:41'),
(42, 1, 'DELETE', 'materials', '6', '{\"id\":6,\"material_code\":\"123\",\"material_name\":\"test\",\"unit\":\"KG\",\"current_stock\":10,\"deleted_stock_entries\":1}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:38:30'),
(43, 1, 'DELETE', 'materials', '7', '{\"id\":7,\"material_code\":\"AS\",\"material_name\":\"test2\",\"unit\":\"GRAM\",\"current_stock\":123,\"deleted_stock_entries\":1}', NULL, '::ffff:10.0.250.146', '2026-11-19 10:38:32'),
(44, 1, 'CREATE', 'materials', '8', NULL, '{\"id\":8,\"material_code\":\"AST\",\"material_name\":\"salt\",\"sku\":\"AST\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:09:02\",\"updated_at\":\"2026-11-19 16:09:02\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:39:02'),
(45, 1, 'CREATE', 'materials', '9', NULL, '{\"id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"sku\":\"CUM\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:09:12\",\"updated_at\":\"2026-11-19 16:09:12\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:39:12'),
(46, 1, 'UPDATE', 'materials', '8', '{\"id\":8,\"material_code\":\"AST\",\"material_name\":\"salt\",\"sku\":\"AST\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:09:02\",\"updated_at\":\"2026-11-19 16:09:02\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '{\"id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"sku\":\"AST\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:09:02\",\"updated_at\":\"2026-11-19 16:09:17\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:39:17'),
(47, 1, 'CREATE', 'materials', '10', NULL, '{\"id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"sku\":\"AST\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:09:25\",\"updated_at\":\"2026-11-19 16:09:25\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:39:25'),
(48, 1, 'CREATE', 'material_stock_transactions', '3', NULL, '{\"type\":\"INWARD\",\"material_id\":10,\"vendor_id\":1,\"reference_no\":\"ter\",\"qty\":150,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.146', '2026-11-19 10:41:56'),
(49, 1, 'CREATE', 'material_stock_transactions', '4', NULL, '{\"type\":\"INWARD\",\"material_id\":9,\"vendor_id\":1,\"reference_no\":\"test\",\"qty\":123,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.146', '2026-11-19 10:42:17'),
(50, 1, 'CREATE', 'material_stock_transactions', '5', NULL, '{\"type\":\"INWARD\",\"material_id\":8,\"vendor_id\":1,\"reference_no\":\"gdf\",\"qty\":123,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.146', '2026-11-19 10:42:29'),
(51, 1, 'CREATE', 'product_master', '3', NULL, '{\"id\":3,\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 16:13:45\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-19 10:43:45'),
(52, 1, 'CREATE', 'recipe_master', '5', NULL, '{\"id\":5,\"recipe_no\":\"RCP-2026-0003\",\"product_id\":3,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:13:45\",\"remarks\":null,\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"System Admin\",\"ingredients\":[{\"id\":13,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":14,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":15,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-19 10:43:45'),
(53, 1, 'CREATE', 'pack_sizes', '4', NULL, '{\"id\":4,\"weight_grams\":50,\"is_active\":true,\"used_count\":0,\"label\":\"50 GM\"}', '::ffff:10.0.250.146', '2026-11-19 10:45:11'),
(54, 1, 'CREATE', 'product_packing_rates', '4', NULL, '{\"weight_grams\":50,\"packing_size_label\":\"50 GM\",\"sku_code\":\"PRD003-50G\",\"mrp\":1000,\"effective_from\":\"2026-11-19\",\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0}', '::ffff:10.0.250.146', '2026-11-19 10:45:11'),
(55, 2, 'CREATE', 'materials', '11', NULL, '{\"id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"sku\":\"TTTTTTTTTT\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 16:23:46\",\"updated_at\":\"2026-11-19 16:23:46\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.222', '2026-11-19 10:53:46'),
(56, 2, 'CREATE', 'material_stock_transactions', '6', NULL, '{\"type\":\"INWARD\",\"material_id\":11,\"vendor_id\":1,\"reference_no\":\"test\",\"qty\":1500,\"date\":\"2026-11-19\"}', '::ffff:10.0.250.222', '2026-11-19 10:54:44'),
(57, 2, 'CREATE', 'recipe_master', '6', '{\"id\":5,\"recipe_no\":\"RCP-2026-0003\",\"product_id\":3,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-11-19 16:13:45\",\"remarks\":null,\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"System Admin\",\"ingredients\":[{\"id\":13,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":14,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":15,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}]}', '{\"id\":6,\"recipe_no\":\"RCP-2026-0003-V2\",\"product_id\":3,\"version_no\":2,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 16:25:32\",\"remarks\":\"Added: tttt\",\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":16,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":17,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":18,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":19,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":1500,\"default_filter_stages\":0}],\"changes\":{\"added\":[\"tttt\"],\"removed\":[],\"qty\":[]}}', '::ffff:10.0.250.222', '2026-11-19 10:55:32'),
(58, 2, 'CREATE', 'recipe_master', '7', '{\"id\":6,\"recipe_no\":\"RCP-2026-0003-V2\",\"product_id\":3,\"version_no\":2,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 16:25:32\",\"remarks\":\"Added: tttt\",\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":16,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":17,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":18,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":19,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":1500,\"default_filter_stages\":0}]}', '{\"id\":7,\"recipe_no\":\"RCP-2026-0003-V3\",\"product_id\":3,\"version_no\":3,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 16:25:39\",\"remarks\":\"Removed: tttt\",\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":20,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":21,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":22,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}],\"changes\":{\"added\":[],\"removed\":[\"tttt\"],\"qty\":[]}}', '::ffff:10.0.250.222', '2026-11-19 10:55:39'),
(59, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-19 10:59:35'),
(61, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-20 08:59:06'),
(62, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-20 09:51:05'),
(63, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 10:32:34'),
(64, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 11:14:06'),
(65, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 11:15:35'),
(66, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 11:15:46'),
(67, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 11:21:45'),
(68, 8, 'LOGIN', 'users', '8', NULL, NULL, '::ffff:10.0.250.146', '2026-11-20 11:23:02'),
(69, 8, 'CREATE', 'recipe_master', '8', '{\"id\":7,\"recipe_no\":\"RCP-2026-0003-V3\",\"product_id\":3,\"version_no\":3,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-19 16:25:39\",\"remarks\":\"Removed: tttt\",\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":20,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":138,\"default_filter_stages\":0},{\"id\":21,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":112,\"default_filter_stages\":0},{\"id\":22,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}]}', '{\"id\":8,\"recipe_no\":\"RCP-2026-0003-V4\",\"product_id\":3,\"version_no\":4,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":8,\"created_at\":\"2026-11-20 17:10:16\",\"remarks\":\"Added: tttt\",\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"created_by_name\":\"user\",\"ingredients\":[{\"id\":23,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":138,\"default_filter_stages\":0},{\"id\":24,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":112,\"default_filter_stages\":0},{\"id\":25,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":26,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":1500,\"default_filter_stages\":0}],\"changes\":{\"added\":[\"tttt\"],\"removed\":[],\"qty\":[]}}', '::ffff:10.0.250.146', '2026-11-20 11:40:16'),
(71, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-20 12:03:22'),
(72, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 02:49:05'),
(73, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-21 02:51:25'),
(74, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 03:20:35'),
(75, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 03:21:01'),
(77, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 04:03:49'),
(78, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 04:04:34'),
(79, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.82', '2026-11-21 05:01:44'),
(105, 2, 'CREATE', 'materials', '12', NULL, '{\"id\":12,\"material_code\":\"SA\",\"material_name\":\"sangavi\",\"sku\":\"SA\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-21 15:20:10\",\"updated_at\":\"2026-11-21 15:20:10\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-21 09:50:10'),
(106, 2, 'CREATE', 'material_stock_transactions', '14', NULL, '{\"type\":\"INWARD\",\"material_id\":12,\"vendor_id\":1,\"reference_no\":\"das\",\"qty\":10000,\"date\":\"2026-11-21\"}', '::ffff:10.0.250.146', '2026-11-21 09:51:04'),
(109, 2, 'CREATE', 'machine_types', '9', NULL, '{\"name\":\"weight\"}', '::ffff:10.0.250.146', '2026-11-21 09:58:03'),
(110, 2, 'CREATE', 'machine_master', '2', NULL, '{\"machine_code\":\"MAC-002\",\"qr_token\":\"86f1a48f2e827805c71a8099fa946836\",\"machine_name\":\"sa\",\"machine_type\":\"WEIGHT\",\"manufacturer\":\"asd\",\"capacity\":12,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"2010-01-01\",\"last_maintenance_date\":\"2011-02-20\",\"next_maintenance_date\":\"2012-07-07\",\"operator_id\":1,\"location\":\"sdfsdf\",\"model_no\":\"123\",\"serial_no\":\"122\",\"calibration_due_date\":null,\"maintenance_interval_days\":120,\"remarks\":\"sdf\"}', '::ffff:10.0.250.146', '2026-11-21 09:59:20'),
(111, 2, 'CREATE', 'materials', '13', NULL, '{\"id\":13,\"material_code\":\"DAS\",\"material_name\":\"d\",\"sku\":\"DAS\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-21 15:34:50\",\"updated_at\":\"2026-11-21 15:34:50\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-21 10:04:50'),
(112, 2, 'DELETE', 'materials', '13', '{\"id\":13,\"material_code\":\"DAS\",\"material_name\":\"d\",\"unit\":\"\",\"current_stock\":0,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-21 10:05:05'),
(115, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.82', '2026-11-21 10:14:36'),
(116, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.82', '2026-11-21 10:15:55'),
(117, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.82', '2026-11-21 10:19:13'),
(118, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.82', '2026-11-21 10:21:08'),
(119, 2, 'STATUS_CHANGE', 'machine_master', '1', '{\"status\":\"ACTIVE\"}', '{\"status\":\"INACTIVE\"}', '::ffff:10.0.250.146', '2026-11-21 10:23:01'),
(120, 2, 'UPDATE', 'machine_master', '2', '{\"id\":2,\"machine_code\":\"MAC-002\",\"machine_name\":\"sa\",\"machine_type\":\"WEIGHT\",\"manufacturer\":\"asd\",\"capacity\":12,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"2010-01-01\",\"last_maintenance_date\":\"2011-02-20\",\"next_maintenance_date\":\"2012-07-07\",\"operator_id\":1,\"location\":\"sdfsdf\",\"model_no\":\"123\",\"serial_no\":\"122\",\"calibration_due_date\":null,\"maintenance_interval_days\":120,\"remarks\":\"sdf\",\"created_at\":\"2026-11-21 15:29:20\",\"qr_token\":\"86f1a48f2e827805c71a8099fa946836\",\"tare_weight_kg\":null,\"operator_name\":\"System Admin\",\"machine_type_name\":\"weight\"}', '{\"machine_name\":\"sa\",\"machine_type\":\"WEIGHT\",\"manufacturer\":\"asd\",\"capacity\":12,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"2010-01-01\",\"last_maintenance_date\":\"2011-02-20\",\"next_maintenance_date\":\"2012-07-07\",\"operator_id\":1,\"location\":\"sdfsdf\",\"model_no\":\"123\",\"serial_no\":\"122\",\"calibration_due_date\":null,\"maintenance_interval_days\":120,\"remarks\":\"sdf\"}', '::ffff:10.0.250.146', '2026-11-21 10:25:09'),
(121, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 10:27:08'),
(122, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-21 10:27:20'),
(126, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 03:14:52'),
(127, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 03:15:34'),
(129, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.222', '2026-11-23 03:35:03'),
(130, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 03:38:12'),
(131, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 04:04:12'),
(136, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 04:14:16'),
(148, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 05:33:06'),
(154, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 06:23:06'),
(159, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 06:26:48'),
(160, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 06:27:40'),
(163, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.62', '2026-11-23 07:19:38'),
(167, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 07:28:26'),
(168, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 07:44:29'),
(169, 2, 'CREATE', 'machine_master', '3', NULL, '{\"machine_code\":\"MAC-003\",\"qr_token\":\"81f9ca8f67d0af3060c47d7726f3d040\",\"machine_name\":\"testf\",\"machine_type\":\"FILTERING\",\"manufacturer\":null,\"capacity\":null,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":null,\"last_maintenance_date\":null,\"next_maintenance_date\":null,\"operator_id\":null,\"location\":null,\"model_no\":null,\"serial_no\":null,\"calibration_due_date\":null,\"maintenance_interval_days\":null,\"remarks\":null}', '::ffff:10.0.250.146', '2026-11-23 07:45:54'),
(171, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 08:10:32'),
(172, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 08:11:10'),
(174, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 08:14:13'),
(177, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 08:30:33'),
(178, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 08:33:18'),
(179, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 08:34:16'),
(180, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 08:43:53'),
(182, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 08:55:51'),
(183, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 08:55:55'),
(184, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:18:07'),
(185, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:18:21'),
(186, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:18:33'),
(187, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:18:57'),
(188, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:19:10'),
(189, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:20:47'),
(190, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:20:55'),
(191, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:21:53'),
(192, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:23:55'),
(193, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:24:01'),
(194, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:24:15'),
(195, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:24:28'),
(196, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:24:37'),
(197, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:26:12'),
(198, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 09:31:18'),
(199, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 09:43:18'),
(200, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 09:46:34'),
(201, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:06:34'),
(202, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:07:47'),
(203, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:13:42'),
(204, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 10:31:23'),
(205, 8, 'LOGIN', 'users', '8', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:53:26'),
(206, 8, 'LOGIN', 'users', '8', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:55:06'),
(207, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 10:57:10'),
(208, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 10:57:39'),
(209, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 11:00:36'),
(210, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.2.154', '2026-11-23 11:04:09'),
(212, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 11:19:32'),
(213, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-23 11:22:16'),
(214, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.0.230', '2026-11-23 11:27:37'),
(218, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.0.230', '2026-11-23 11:43:45'),
(220, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-24 03:17:23'),
(221, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-24 03:17:49'),
(222, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-24 03:32:43'),
(223, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 03:46:45'),
(224, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 04:04:45'),
(227, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 05:34:23'),
(233, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 06:19:39'),
(235, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 06:22:08'),
(237, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.1.209', '2026-11-24 07:22:15'),
(240, 13, 'LOGIN', 'users', '13', NULL, NULL, '::ffff:10.0.250.146', '2026-11-24 07:37:36'),
(241, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-24 09:33:51'),
(243, 2, 'CREATE', 'machine_types', '10', NULL, '{\"name\":\"rosting\"}', '::ffff:10.0.250.146', '2026-11-24 09:42:19'),
(244, 2, 'CREATE', 'machine_master', '4', NULL, '{\"machine_code\":\"MAC-004\",\"qr_token\":\"4f7affec7379beadf98d70acc2bb5585\",\"machine_name\":\"rosting\",\"machine_type\":\"ROSTING\",\"manufacturer\":\"tewst\",\"capacity\":22,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"1998-01-12\",\"last_maintenance_date\":\"1999-01-12\",\"next_maintenance_date\":\"2001-01-12\",\"operator_id\":1,\"location\":\"karur\",\"model_no\":\"21\",\"serial_no\":\"23\",\"calibration_due_date\":null,\"maintenance_interval_days\":15,\"remarks\":\"ff\"}', '::ffff:10.0.250.146', '2026-11-24 09:43:09'),
(247, 2, 'CREATE', 'machine_types', '11', NULL, '{\"name\":\"roasting\"}', '::ffff:10.0.250.146', '2026-11-24 09:45:25'),
(248, 2, 'UPDATE', 'machine_master', '4', '{\"id\":4,\"machine_code\":\"MAC-004\",\"machine_name\":\"rosting\",\"machine_type\":\"ROSTING\",\"manufacturer\":\"tewst\",\"capacity\":22,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"1998-01-12\",\"last_maintenance_date\":\"1999-01-12\",\"next_maintenance_date\":\"2001-01-12\",\"operator_id\":1,\"location\":\"karur\",\"model_no\":\"21\",\"serial_no\":\"23\",\"calibration_due_date\":null,\"maintenance_interval_days\":15,\"remarks\":\"ff\",\"created_at\":\"2026-11-24 15:13:09\",\"qr_token\":\"4f7affec7379beadf98d70acc2bb5585\",\"tare_weight_kg\":null,\"operator_name\":\"System Admin\",\"machine_type_name\":null}', '{\"machine_name\":\"rosting\",\"machine_type\":\"ROASTING\",\"manufacturer\":\"tewst\",\"capacity\":22,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"1998-01-12\",\"last_maintenance_date\":\"1999-01-12\",\"next_maintenance_date\":\"2001-01-12\",\"operator_id\":1,\"location\":\"karur\",\"model_no\":\"21\",\"serial_no\":\"23\",\"calibration_due_date\":null,\"maintenance_interval_days\":15,\"remarks\":\"ff\"}', '::ffff:10.0.250.146', '2026-11-24 09:45:26');
INSERT INTO `audit_logs` (`id`, `user_id`, `action`, `table_name`, `record_id`, `old_values`, `new_values`, `ip_address`, `created_at`) VALUES
(252, 2, 'DELETE', 'product_master', '3', '{\"id\":3,\"product_code\":\"PRD003\",\"product_name\":\"chicken\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-19 16:13:45\",\"packs\":[{\"id\":4,\"product_id\":3,\"sku_code\":\"PRD003-50G\",\"packing_size_label\":\"50 GM\",\"weight_grams\":50,\"mrp\":1000,\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0,\"price_per_kg\":20000,\"is_active\":true,\"mrp_from\":\"2026-11-19\",\"next_mrp\":null,\"mrp_history\":[{\"id\":4,\"mrp\":1000,\"effective_from\":\"2026-11-19\",\"effective_to\":null,\"status\":\"CURRENT\"}]}]}', '{\"deleted_recipe_versions\":4}', '::ffff:10.0.250.146', '2026-11-24 10:02:01'),
(253, 2, 'CREATE', 'product_master', '4', NULL, '{\"id\":4,\"product_code\":\"PRD004\",\"product_name\":\"chicken masala\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-24 15:32:16\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-24 10:02:16'),
(254, 2, 'CREATE', 'recipe_master', '13', NULL, '{\"id\":13,\"recipe_no\":\"RCP-2026-0004\",\"product_id\":4,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:32:16\",\"remarks\":null,\"product_code\":\"PRD004\",\"product_name\":\"chicken masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":27,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":28,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-24 10:02:16'),
(255, 2, 'CREATE', 'product_master', '5', NULL, '{\"id\":5,\"product_code\":\"PRD005\",\"product_name\":\"sambar masala\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-24 15:32:24\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-24 10:02:24'),
(256, 2, 'CREATE', 'recipe_master', '14', NULL, '{\"id\":14,\"recipe_no\":\"RCP-2026-0005\",\"product_id\":5,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:32:24\",\"remarks\":null,\"product_code\":\"PRD005\",\"product_name\":\"sambar masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":29,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":30,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-24 10:02:24'),
(257, 2, 'CREATE', 'product_master', '6', NULL, '{\"id\":6,\"product_code\":\"PRD006\",\"product_name\":\"idly poti\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-24 15:32:33\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-24 10:02:33'),
(258, 2, 'CREATE', 'recipe_master', '15', NULL, '{\"id\":15,\"recipe_no\":\"RCP-2026-0006\",\"product_id\":6,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:32:34\",\"remarks\":null,\"product_code\":\"PRD006\",\"product_name\":\"idly poti\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":31,\"material_id\":8,\"material_code\":\"AST\",\"material_name\":\"SALT\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":32,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-24 10:02:34'),
(259, 2, 'DELETE', 'materials', '12', '{\"id\":12,\"material_code\":\"SA\",\"material_name\":\"sangavi\",\"unit\":\"KG\",\"current_stock\":10000,\"deleted_stock_entries\":1}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:02:37'),
(260, 2, 'DELETE', 'materials', '23', '{\"id\":23,\"material_code\":\"MAT010\",\"material_name\":\"DRY GINGER\",\"unit\":\"KG\",\"current_stock\":60,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:43'),
(261, 2, 'DELETE', 'materials', '22', '{\"id\":22,\"material_code\":\"MAT009\",\"material_name\":\"CARDAMOM\",\"unit\":\"KG\",\"current_stock\":20,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:45'),
(262, 2, 'DELETE', 'materials', '21', '{\"id\":21,\"material_code\":\"MAT008\",\"material_name\":\"CLOVES\",\"unit\":\"KG\",\"current_stock\":30,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:47'),
(263, 2, 'DELETE', 'materials', '20', '{\"id\":20,\"material_code\":\"MAT007\",\"material_name\":\"CINNAMON\",\"unit\":\"KG\",\"current_stock\":40,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:50'),
(264, 2, 'DELETE', 'materials', '19', '{\"id\":19,\"material_code\":\"MAT006\",\"material_name\":\"FENNEL\",\"unit\":\"KG\",\"current_stock\":75,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:52'),
(265, 2, 'DELETE', 'materials', '18', '{\"id\":18,\"material_code\":\"MAT005\",\"material_name\":\"BLACK PEPPER\",\"unit\":\"KG\",\"current_stock\":50,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:54'),
(266, 2, 'DELETE', 'materials', '17', '{\"id\":17,\"material_code\":\"MAT004\",\"material_name\":\"CUMIN\",\"unit\":\"KG\",\"current_stock\":80,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:04:56'),
(267, 2, 'DELETE', 'materials', '16', '{\"id\":16,\"material_code\":\"MAT003\",\"material_name\":\"CORIANDER\",\"unit\":\"KG\",\"current_stock\":150,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:05:15'),
(268, 2, 'DELETE', 'materials', '15', '{\"id\":15,\"material_code\":\"MAT002\",\"material_name\":\"CHILLI\",\"unit\":\"KG\",\"current_stock\":200,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:05:18'),
(269, 2, 'DELETE', 'materials', '14', '{\"id\":14,\"material_code\":\"MAT001\",\"material_name\":\"TURMERIC\",\"unit\":\"KG\",\"current_stock\":100,\"deleted_stock_entries\":0}', NULL, '::ffff:10.0.250.146', '2026-11-24 10:05:20'),
(270, 2, 'CREATE', 'materials', '24', NULL, '{\"id\":24,\"material_code\":\"CLE\",\"material_name\":\"clove\",\"sku\":\"CLE\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:35:43\",\"updated_at\":\"2026-11-24 15:35:43\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.146', '2026-11-24 10:05:43'),
(271, 2, 'CREATE', 'material_stock_transactions', '15', NULL, '{\"type\":\"INWARD\",\"material_id\":24,\"vendor_id\":1,\"reference_no\":\"tes\",\"qty\":122,\"date\":\"2026-11-24\"}', '::ffff:10.0.250.146', '2026-11-24 10:06:01'),
(272, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.0.41', '2026-11-24 10:09:26'),
(273, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.0.41', '2026-11-24 10:15:30'),
(274, 2, 'CREATE', 'materials', '25', NULL, '{\"id\":25,\"material_code\":\"AAA\",\"material_name\":\"pepper2\",\"sku\":\"AAA\",\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:47:51\",\"updated_at\":\"2026-11-24 15:47:51\",\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:172.3.0.41', '2026-11-24 10:17:51'),
(275, 2, 'CREATE', 'product_master', '7', NULL, '{\"id\":7,\"product_code\":\"PRD007\",\"product_name\":\"chicken 65 masala\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-24 15:55:14\",\"packs\":[]}', '::ffff:172.3.0.41', '2026-11-24 10:25:14'),
(276, 2, 'CREATE', 'recipe_master', '16', NULL, '{\"id\":16,\"recipe_no\":\"RCP-2026-0007\",\"product_id\":7,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-24 15:55:15\",\"remarks\":null,\"product_code\":\"PRD007\",\"product_name\":\"chicken 65 masala\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":33,\"material_id\":10,\"material_code\":\"AST\",\"material_name\":\"GINGER\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":150,\"default_filter_stages\":0},{\"id\":34,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":35,\"material_id\":24,\"material_code\":\"CLE\",\"material_name\":\"clove\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"current_stock\":122,\"default_filter_stages\":0}]}', '::ffff:172.3.0.41', '2026-11-24 10:25:15'),
(277, 2, 'CREATE', 'batch_master', '1', NULL, '{\"batch_no\":\"BAT-2026-0001\",\"product_id\":7,\"recipe_id\":16,\"total_kg\":100,\"stage\":\"FILTERING\",\"roasting_mode\":\"AFTER_FILTERING\",\"process_mode\":\"SEQUENTIAL\",\"needs_filtering\":true,\"materials\":[{\"material_id\":10,\"bags\":1,\"perBag\":100,\"lines\":null,\"quantity_kg\":100,\"filter\":true,\"image_id\":null}],\"doneBy\":2,\"checkedBy\":null}', '::ffff:172.3.0.41', '2026-11-24 10:29:33'),
(278, 2, 'CREATE', 'process_sessions', '1', NULL, '{\"process\":\"FILTERING\",\"batch_id\":1,\"material_id\":10,\"machine_id\":3,\"start_time\":\"2026-11-24 16:02:00\",\"expected_minutes\":3,\"input_weight\":100}', '::ffff:172.3.0.41', '2026-11-24 10:32:13'),
(279, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.0.149', '2026-11-24 10:35:42'),
(280, 2, 'UPDATE', 'process_sessions', '1', '{\"status\":\"RUNNING\"}', '{\"status\":\"COMPLETED\",\"process\":\"FILTERING\",\"output_weight\":99,\"actual_end\":\"2026-11-24 16:14:09\",\"batch_moved\":{\"to\":\"ROASTING\"}}', '::ffff:172.3.0.41', '2026-11-24 10:44:09'),
(281, 2, 'UPDATE', 'process_sessions', '1', NULL, '{\"proceed_to_roasting\":true}', '::ffff:172.3.0.41', '2026-11-24 10:44:27'),
(282, 2, 'CREATE', 'process_sessions', '2', NULL, '{\"process\":\"ROASTING\",\"batch_id\":1,\"material_id\":10,\"machine_id\":4,\"start_time\":\"2026-11-24 16:18:00\",\"expected_minutes\":3,\"input_weight\":99}', '::ffff:172.3.0.41', '2026-11-24 10:47:10'),
(283, 2, 'UPDATE', 'batch_master', '1', '{\"current_stage\":\"ROASTING\",\"current_output_kg\":99}', '{\"current_stage\":\"GRINDING\",\"current_output_kg\":98}', '::ffff:172.3.0.41', '2026-11-24 10:51:20'),
(284, 2, 'UPDATE', 'process_sessions', '2', '{\"status\":\"RUNNING\"}', '{\"status\":\"COMPLETED\",\"process\":\"ROASTING\",\"output_weight\":98,\"actual_end\":\"2026-11-24 16:21:20\",\"batch_moved\":{\"to\":\"GRINDING\",\"weight_kg\":98}}', '::ffff:172.3.0.41', '2026-11-24 10:51:20'),
(285, 2, 'CREATE', 'machine_master', '5', NULL, '{\"machine_code\":\"MAC-005\",\"qr_token\":\"2b35d70e2ccd4052d6f86b4a3e8d149a\",\"machine_name\":\"rrr\",\"machine_type\":\"GRINDING\",\"manufacturer\":\"sa\",\"capacity\":21,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"1998-07-07\",\"last_maintenance_date\":\"1999-07-07\",\"next_maintenance_date\":\"2001-07-07\",\"operator_id\":1,\"location\":\"dsd\",\"model_no\":\"21212\",\"serial_no\":\"212\",\"calibration_due_date\":null,\"maintenance_interval_days\":12,\"remarks\":\"zx\"}', '::ffff:172.3.0.41', '2026-11-24 10:54:01'),
(286, 2, 'CREATE', 'process_sessions', '3', NULL, '{\"process\":\"GRINDING\",\"batch_id\":1,\"material_id\":10,\"machine_id\":5,\"start_time\":\"2026-11-24 16:43:00\",\"expected_minutes\":3,\"input_weight\":98}', '::ffff:172.3.0.41', '2026-11-24 11:11:32'),
(287, 2, 'CREATE', 'mesh_master', '1', NULL, '{\"mesh_size\":\"1.2\"}', '::ffff:172.3.0.41', '2026-11-24 11:12:57'),
(288, 2, 'UPDATE', 'batch_master', '1', '{\"current_stage\":\"GRINDING\",\"current_output_kg\":98}', '{\"current_stage\":\"BLENDING\",\"current_output_kg\":95}', '::ffff:172.3.0.41', '2026-11-24 11:12:59'),
(289, 2, 'UPDATE', 'process_sessions', '3', '{\"status\":\"RUNNING\"}', '{\"status\":\"COMPLETED\",\"process\":\"GRINDING\",\"output_weight\":95,\"actual_end\":\"2026-11-24 16:43:00\",\"batch_moved\":{\"to\":\"BLENDING\",\"weight_kg\":95}}', '::ffff:172.3.0.41', '2026-11-24 11:12:59'),
(290, 2, 'CREATE', 'machine_master', '6', NULL, '{\"machine_code\":\"MAC-006\",\"qr_token\":\"44190d35fe34cb658c970c62e43403c1\",\"machine_name\":\"blendingssss\",\"machine_type\":\"BLENDING\",\"manufacturer\":\"dsad\",\"capacity\":212,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"2001-01-01\",\"last_maintenance_date\":\"2001-01-01\",\"next_maintenance_date\":\"2005-01-01\",\"operator_id\":1,\"location\":\"kerrr\",\"model_no\":\"2312\",\"serial_no\":\"212\",\"calibration_due_date\":null,\"maintenance_interval_days\":21,\"remarks\":\"dsdsds\"}', '::ffff:172.3.0.41', '2026-11-24 11:14:04'),
(291, 2, 'CREATE', 'blending_sessions', '1', NULL, '{\"batch_id\":1,\"machine_id\":6,\"start_time\":\"2026-11-24 16:49:00\",\"expected_minutes\":3,\"input_weight\":95}', '::ffff:172.3.0.41', '2026-11-24 11:17:27'),
(292, 2, 'CREATE', 'blending_details', '1', NULL, '{\"id\":1,\"batch_no\":\"BAT-2026-0001\",\"total_input_weight\":95,\"output_weight\":93,\"wastage_weight\":2,\"lines\":1}', '::ffff:172.3.0.41', '2026-11-24 11:19:32'),
(293, 2, 'UPDATE', 'blending_sessions', '1', '{\"status\":\"RUNNING\"}', '{\"status\":\"COMPLETED\",\"output_weight\":93,\"blending_id\":1}', '::ffff:172.3.0.41', '2026-11-24 11:19:32'),
(294, 2, 'CREATE', 'pack_sizes', '5', NULL, '{\"id\":5,\"weight_grams\":45,\"is_active\":true,\"used_count\":0,\"label\":\"45 GM\"}', '::ffff:172.3.0.41', '2026-11-24 11:30:47'),
(295, 2, 'CREATE', 'product_packing_rates', '5', NULL, '{\"weight_grams\":45,\"packing_size_label\":\"45 GM\",\"sku_code\":\"PRD007-45G\",\"mrp\":45,\"effective_from\":\"2026-11-24\",\"bag_rate\":0,\"production_rate\":0,\"bag_material_cost\":0}', '::ffff:172.3.0.41', '2026-11-24 11:30:47'),
(296, 2, 'CREATE', 'machine_master', '7', NULL, '{\"machine_code\":\"MAC-007\",\"qr_token\":\"d4340761102e3270e3426c8d4c444745\",\"machine_name\":\"sasas\",\"machine_type\":\"PACKING\",\"manufacturer\":\"sa\",\"capacity\":122,\"capacity_unit\":\"KG/HR\",\"status\":\"ACTIVE\",\"installation_date\":\"1998-01-01\",\"last_maintenance_date\":\"1998-01-01\",\"next_maintenance_date\":\"2001-01-01\",\"operator_id\":1,\"location\":\"dsasddad\",\"model_no\":\"333\",\"serial_no\":\"333\",\"calibration_due_date\":null,\"maintenance_interval_days\":12,\"remarks\":\"sssss\"}', '::ffff:172.3.0.41', '2026-11-24 11:31:55'),
(297, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-25 03:44:19'),
(298, 2, 'CREATE', 'batch_master', '2', NULL, '{\"batch_no\":\"BAT-2026-0002\",\"product_id\":4,\"recipe_id\":13,\"total_kg\":3,\"stage\":\"FILTERING\",\"roasting_mode\":\"AFTER_FILTERING\",\"process_mode\":\"SEQUENTIAL\",\"needs_filtering\":true,\"materials\":[{\"material_id\":10,\"bags\":1,\"perBag\":1,\"lines\":null,\"quantity_kg\":1,\"filter\":true,\"image_id\":null},{\"material_id\":8,\"bags\":1,\"perBag\":2,\"lines\":null,\"quantity_kg\":2,\"filter\":false,\"image_id\":null}],\"doneBy\":2,\"checkedBy\":null}', '::ffff:10.0.250.146', '2026-11-25 09:11:04'),
(299, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:172.3.4.122', '2026-11-25 09:16:36'),
(300, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-25 09:17:43'),
(301, 2, 'CREATE', 'product_master', '8', NULL, '{\"id\":8,\"product_code\":\"PRD008\",\"product_name\":\"chicken\",\"category\":null,\"is_active\":true,\"created_at\":\"2026-11-25 15:15:05\",\"packs\":[]}', '::ffff:10.0.250.146', '2026-11-25 09:45:05'),
(302, 2, 'CREATE', 'recipe_master', '17', NULL, '{\"id\":17,\"recipe_no\":\"RCP-2026-0008\",\"product_id\":8,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-25 15:15:05\",\"remarks\":null,\"product_code\":\"PRD008\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":36,\"material_id\":24,\"material_code\":\"CLE\",\"material_name\":\"clove\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":122,\"default_filter_stages\":0},{\"id\":37,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":38,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":1500,\"default_filter_stages\":0}]}', '::ffff:10.0.250.146', '2026-11-25 09:45:05'),
(303, 2, 'CREATE', 'recipe_master', '18', '{\"id\":17,\"recipe_no\":\"RCP-2026-0008\",\"product_id\":8,\"version_no\":1,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-25 15:15:05\",\"remarks\":null,\"product_code\":\"PRD008\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":36,\"material_id\":24,\"material_code\":\"CLE\",\"material_name\":\"clove\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":122,\"default_filter_stages\":0},{\"id\":37,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":38,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":1500,\"default_filter_stages\":0}]}', '{\"id\":18,\"recipe_no\":\"RCP-2026-0008-V2\",\"product_id\":8,\"version_no\":2,\"base_quantity_kg\":0,\"default_filter_stages\":0,\"is_active\":true,\"created_by\":2,\"created_at\":\"2026-11-25 15:33:33\",\"remarks\":\"Filtering: clove ON\",\"product_code\":\"PRD008\",\"product_name\":\"chicken\",\"created_by_name\":\"Super Admin\",\"ingredients\":[{\"id\":39,\"material_id\":24,\"material_code\":\"CLE\",\"material_name\":\"clove\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":true,\"current_stock\":122,\"default_filter_stages\":0},{\"id\":40,\"material_id\":9,\"material_code\":\"CUM\",\"material_name\":\"PEPPER\",\"unit\":\"GRAM\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":123,\"default_filter_stages\":0},{\"id\":41,\"material_id\":11,\"material_code\":\"TTTTTTTTTT\",\"material_name\":\"tttt\",\"unit\":\"KG\",\"quantity_kg\":0,\"percentage\":0,\"needs_filtering\":false,\"current_stock\":1500,\"default_filter_stages\":0}],\"changes\":{\"added\":[],\"removed\":[],\"qty\":[],\"filter\":[\"clove ON\"]}}', '::ffff:10.0.250.146', '2026-11-25 10:03:33'),
(306, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.14.206', '2026-11-28 11:56:39'),
(307, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.14.206', '2026-11-28 12:55:21'),
(308, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.77', '2026-11-29 12:50:20'),
(309, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.77', '2026-11-29 13:36:43'),
(310, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-30 03:37:44'),
(311, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-30 03:40:46'),
(312, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.220', '2026-11-30 04:15:29'),
(313, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.220', '2026-11-30 04:59:41'),
(314, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.147', '2026-11-30 06:13:45'),
(315, 2, 'CREATE', 'users', '15', NULL, '{\"username\":\"buna\",\"role_id\":11,\"access\":{\"mode\":\"ROLE\",\"permissions\":{}}}', '::ffff:10.0.250.147', '2026-11-30 06:20:43'),
(316, 2, 'UPDATE', 'users', '15', '{\"full_name\":\"buna\",\"role_id\":11,\"custom_access\":0,\"permissions\":{\"material\":{\"view\":true},\"recipe\":{\"view\":true},\"product\":{\"view\":true},\"machine\":{\"view\":true},\"gram\":{\"view\":true},\"mesh\":{\"view\":true},\"batching\":{\"view\":true,\"create\":true,\"edit\":true},\"filtering\":{\"view\":true,\"create\":true},\"roasting\":{\"view\":true,\"create\":true,\"edit\":true},\"grinding\":{\"view\":true,\"create\":true},\"blending\":{\"view\":true,\"create\":true},\"packing\":{\"view\":true,\"create\":true},\"finished_goods\":{\"view\":true},\"stock\":{\"view\":true}}}', '{\"full_name\":\"buna\",\"role_id\":11,\"password_changed\":false,\"access\":{\"mode\":\"CUSTOM\",\"permissions\":{\"material\":{\"view\":true,\"create\":true,\"edit\":true,\"delete\":true},\"recipe\":{\"view\":true,\"create\":false,\"edit\":false,\"delete\":false},\"product\":{\"view\":true,\"create\":false,\"edit\":false,\"delete\":false},\"machine\":{\"view\":true,\"create\":false,\"edit\":false,\"delete\":false},\"gram\":{\"view\":true,\"create\":false,\"delete\":false},\"mesh\":{\"view\":true,\"create\":false,\"delete\":false},\"batching\":{\"view\":true,\"create\":true,\"edit\":true,\"approve\":false},\"filtering\":{\"view\":true,\"create\":false},\"roasting\":{\"view\":true,\"create\":true,\"edit\":false},\"grinding\":{\"view\":true,\"create\":false},\"blending\":{\"view\":true,\"create\":false},\"packing\":{\"view\":true,\"create\":false},\"weighing_review\":{\"view\":true},\"finished_goods\":{\"view\":true,\"create\":false},\"stock\":{\"view\":true,\"create\":false,\"edit\":false}}}}', '::ffff:10.0.250.147', '2026-11-30 06:21:57'),
(317, 15, 'LOGIN', 'users', '15', NULL, NULL, '::ffff:10.0.250.147', '2026-11-30 06:22:32'),
(318, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-30 09:13:46'),
(319, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-11-30 09:15:49'),
(320, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.147', '2026-11-30 09:21:03'),
(321, 2, 'CREATE', 'production_requests', '1', NULL, '{\"order_id\":null,\"requests\":[{\"id\":1,\"request_no\":\"PRQ-2026-0001\",\"product_name\":\"chicken 65 masala\"}]}', '::ffff:10.0.250.146', '2026-11-30 13:49:29'),
(322, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.147', '2026-12-01 03:01:36'),
(323, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-12-01 03:46:00'),
(324, 2, 'CREATE', 'indent_master', '1', NULL, '{\"indent_no\":\"IND-2026-0001\",\"type\":\"RAW_MATERIAL\",\"lines\":1}', '::ffff:10.0.250.147', '2026-12-01 05:46:16'),
(325, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.147', '2026-12-01 05:47:06'),
(326, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-12-02 03:44:06'),
(327, 2, 'UPDATE', 'user_permissions', '15', '{\"custom_access\":1,\"indent\":null}', '{\"indent\":{\"view\":true,\"create\":false,\"edit\":false,\"approve\":true}}', '::ffff:10.0.250.146', '2026-12-02 03:45:42'),
(328, 2, 'UPDATE', 'user_permissions', '15', '{\"custom_access\":1,\"indent\":{\"view\":true,\"approve\":true}}', '{\"indent\":{\"view\":true,\"create\":false,\"edit\":false,\"approve\":false}}', '::ffff:10.0.250.146', '2026-12-02 03:45:46'),
(329, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.171', '2026-12-02 03:47:34'),
(330, 2, 'CREATE', 'production_requests', '2', NULL, '{\"order_id\":null,\"requests\":[{\"id\":2,\"request_no\":\"PRQ-2026-0002\",\"product_name\":\"chicken\"}]}', '::ffff:10.0.250.146', '2026-12-02 08:29:34'),
(331, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:00:59'),
(332, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:00:59'),
(333, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:00:59'),
(334, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:00'),
(335, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:00'),
(336, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:00'),
(337, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:00'),
(338, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:01'),
(339, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-02 11:01:08'),
(340, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-03 05:44:36'),
(341, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:127.0.0.1', '2026-12-03 05:44:37'),
(342, 8, 'LOGIN', 'users', '8', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 06:05:17'),
(343, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 06:05:55'),
(344, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 09:12:45'),
(345, 1, 'CREATE', 'materials', '26', NULL, '{\"id\":26,\"material_code\":\"MAT-0001\",\"material_name\":\"ssssssss\",\"sku\":null,\"place\":null,\"category_id\":1,\"unit\":\"\",\"opening_stock\":0,\"minimum_stock\":0,\"default_filter_stages\":0,\"purchase_rate\":0,\"current_stock\":0,\"is_active\":true,\"created_by\":1,\"created_at\":\"2026-12-03 14:43:11\",\"updated_at\":\"2026-12-03 14:43:11\",\"avg_cost\":0,\"roast_seconds\":null,\"filter_seconds\":null,\"grind_seconds\":null,\"blending_seconds\":null,\"category_name\":\"General\",\"is_low_stock\":true,\"specifications\":[]}', '::ffff:10.0.250.201', '2026-12-03 09:13:11'),
(346, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 09:19:30'),
(347, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 09:20:48'),
(348, 1, 'LOGIN', 'users', '1', NULL, NULL, '::ffff:10.0.250.201', '2026-12-03 09:20:57'),
(349, 2, 'LOGIN', 'users', '2', NULL, NULL, '::ffff:10.0.250.146', '2026-12-04 10:09:55');

-- --------------------------------------------------------

--
-- Table structure for table `batching_details`
--

CREATE TABLE `batching_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `entry_date` date NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `no_of_bags` int(10) UNSIGNED NOT NULL,
  `weight_per_bag` decimal(12,3) NOT NULL,
  `required_qty` decimal(12,3) GENERATED ALWAYS AS (`no_of_bags` * `weight_per_bag`) STORED,
  `weighed_qty` decimal(12,3) NOT NULL,
  `weighing_machine_id` int(10) UNSIGNED DEFAULT NULL,
  `stock_txn_id` bigint(20) UNSIGNED DEFAULT NULL,
  `done_by` int(10) UNSIGNED NOT NULL,
  `checked_by` int(10) UNSIGNED DEFAULT NULL,
  `needs_filtering` tinyint(1) NOT NULL DEFAULT 0,
  `process_type` varchar(20) DEFAULT NULL,
  `roast_partner_of` int(10) UNSIGNED DEFAULT NULL,
  `start_time` datetime DEFAULT NULL,
  `end_time` datetime DEFAULT NULL,
  `status` enum('PENDING','IN_PROGRESS','COMPLETED') NOT NULL DEFAULT 'COMPLETED',
  `machine_weight_kg` decimal(12,3) DEFAULT NULL,
  `weight_check_status` varchar(12) DEFAULT NULL,
  `machine_qr_status` varchar(12) DEFAULT NULL,
  `manual_reason` varchar(255) DEFAULT NULL,
  `manual_verified_by_name` varchar(150) DEFAULT NULL,
  `manual_verified_at` datetime DEFAULT NULL,
  `manual_verified_by` int(10) UNSIGNED DEFAULT NULL,
  `roast_seconds` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `batching_details`
--

INSERT INTO `batching_details` (`id`, `batch_id`, `entry_date`, `material_id`, `no_of_bags`, `weight_per_bag`, `weighed_qty`, `weighing_machine_id`, `stock_txn_id`, `done_by`, `checked_by`, `needs_filtering`, `process_type`, `roast_partner_of`, `start_time`, `end_time`, `status`, `machine_weight_kg`, `weight_check_status`, `machine_qr_status`, `manual_reason`, `manual_verified_by_name`, `manual_verified_at`, `manual_verified_by`, `roast_seconds`) VALUES
(1, 1, '2026-11-24', 10, 1, 100.000, 100.000, 1, 16, 2, NULL, 1, 'FILTER_ROAST', NULL, NULL, NULL, 'COMPLETED', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
(2, 2, '2026-11-25', 10, 1, 1.000, 1.000, 1, 17, 2, NULL, 1, 'FILTER_ROAST', NULL, NULL, NULL, 'COMPLETED', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
(3, 2, '2026-11-25', 8, 1, 2.000, 2.000, 1, 18, 2, NULL, 0, 'ROAST_ONLY', NULL, NULL, NULL, 'COMPLETED', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `batching_detail_bags`
--

CREATE TABLE `batching_detail_bags` (
  `id` int(10) UNSIGNED NOT NULL,
  `batching_detail_id` int(10) UNSIGNED NOT NULL,
  `bags` int(10) UNSIGNED NOT NULL,
  `weight_per_bag` decimal(12,3) NOT NULL,
  `qty_kg` decimal(14,3) NOT NULL,
  `sort_order` tinyint(3) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `batch_master`
--

CREATE TABLE `batch_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_no` varchar(25) NOT NULL,
  `production_date` date NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `recipe_id` int(10) UNSIGNED DEFAULT NULL,
  `planned_qty_kg` decimal(12,3) NOT NULL,
  `current_stage` varchar(30) NOT NULL DEFAULT 'BATCHING',
  `needs_filtering` tinyint(1) NOT NULL DEFAULT 0,
  `status` enum('OPEN','IN_PROGRESS','ON_HOLD','COMPLETED','CANCELLED') NOT NULL DEFAULT 'OPEN',
  `current_output_kg` decimal(12,3) NOT NULL DEFAULT 0.000,
  `total_wastage_kg` decimal(12,3) NOT NULL DEFAULT 0.000,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `completed_at` datetime DEFAULT NULL,
  `active_lock` tinyint(4) DEFAULT NULL,
  `hold_reason` varchar(255) DEFAULT NULL,
  `batching_completed_at` datetime DEFAULT NULL,
  `weighing_machine_id` int(10) UNSIGNED DEFAULT NULL,
  `machine_locked_at` datetime DEFAULT NULL,
  `roasting_mode` varchar(20) DEFAULT NULL,
  `process_mode` varchar(15) NOT NULL DEFAULT 'SEQUENTIAL'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `batch_master`
--

INSERT INTO `batch_master` (`id`, `batch_no`, `production_date`, `product_id`, `recipe_id`, `planned_qty_kg`, `current_stage`, `needs_filtering`, `status`, `current_output_kg`, `total_wastage_kg`, `created_by`, `created_at`, `completed_at`, `active_lock`, `hold_reason`, `batching_completed_at`, `weighing_machine_id`, `machine_locked_at`, `roasting_mode`, `process_mode`) VALUES
(1, 'BAT-2026-0001', '2026-11-24', 7, 16, 100.000, 'PACKING', 1, 'IN_PROGRESS', 93.000, 7.000, 2, '2026-11-24 10:29:33', NULL, NULL, NULL, '2026-11-24 15:59:33', 1, '2026-11-24 15:59:33', 'AFTER_FILTERING', 'SEQUENTIAL'),
(2, 'BAT-2026-0002', '2026-11-25', 4, 13, 3.000, 'FILTERING', 1, 'IN_PROGRESS', 3.000, 0.000, 2, '2026-11-25 09:11:04', NULL, NULL, NULL, '2026-11-25 14:41:04', 1, '2026-11-25 14:41:04', 'AFTER_FILTERING', 'SEQUENTIAL');

-- --------------------------------------------------------

--
-- Table structure for table `batch_roast_groups`
--

CREATE TABLE `batch_roast_groups` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `group_type` enum('PAIRED','INDIVIDUAL') NOT NULL,
  `status` enum('PLANNED','RUNNING','COMPLETED') NOT NULL DEFAULT 'PLANNED',
  `machine_id` int(10) UNSIGNED DEFAULT NULL,
  `session_group_id` int(10) UNSIGNED DEFAULT NULL,
  `started_at` datetime DEFAULT NULL,
  `completed_at` datetime DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `batch_roast_group_members`
--

CREATE TABLE `batch_roast_group_members` (
  `group_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `batch_weight_images`
--

CREATE TABLE `batch_weight_images` (
  `id` bigint(20) NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `batching_detail_id` int(10) UNSIGNED DEFAULT NULL,
  `uploaded_by` int(10) UNSIGNED NOT NULL,
  `entered_weight` decimal(12,3) NOT NULL,
  `detected_weight` decimal(12,3) DEFAULT NULL,
  `difference` decimal(12,3) DEFAULT NULL,
  `tolerance` decimal(10,3) DEFAULT NULL,
  `status` enum('MATCH','MISMATCH','UNREADABLE','MANUAL') NOT NULL,
  `detected_text` varchar(255) DEFAULT NULL,
  `ocr_confidence` decimal(5,2) DEFAULT NULL,
  `ocr_engine` varchar(40) DEFAULT NULL,
  `image_path` varchar(255) NOT NULL,
  `image_mime` varchar(40) NOT NULL DEFAULT 'image/jpeg',
  `image_size_bytes` int(11) DEFAULT NULL,
  `image_sha256` char(64) DEFAULT NULL,
  `manual_reason` varchar(255) DEFAULT NULL,
  `verified_by` int(10) UNSIGNED DEFAULT NULL,
  `verified_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `tare_weight` decimal(12,3) DEFAULT NULL,
  `net_weight` decimal(12,3) DEFAULT NULL,
  `machine_id` int(10) UNSIGNED DEFAULT NULL,
  `machine_status` varchar(12) DEFAULT NULL,
  `qr_value` varchar(255) DEFAULT NULL,
  `verified_by_name` varchar(150) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `blending_details`
--

CREATE TABLE `blending_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `recipe_id` int(10) UNSIGNED NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `operator_id` int(10) UNSIGNED NOT NULL,
  `total_input_weight` decimal(12,3) NOT NULL,
  `mixing_duration_min` int(10) UNSIGNED DEFAULT NULL,
  `start_time` datetime NOT NULL,
  `end_time` datetime DEFAULT NULL,
  `output_weight` decimal(12,3) DEFAULT NULL,
  `wastage_weight` decimal(12,3) DEFAULT NULL,
  `status` enum('IN_PROGRESS','COMPLETED','REJECTED') NOT NULL DEFAULT 'IN_PROGRESS',
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `blending_details`
--

INSERT INTO `blending_details` (`id`, `batch_id`, `recipe_id`, `machine_id`, `operator_id`, `total_input_weight`, `mixing_duration_min`, `start_time`, `end_time`, `output_weight`, `wastage_weight`, `status`, `remarks`) VALUES
(1, 1, 16, 6, 2, 95.000, 1, '2026-11-24 16:49:00', '2026-11-24 16:50:00', 93.000, 2.000, 'COMPLETED', 'ggggg');

-- --------------------------------------------------------

--
-- Table structure for table `blending_ingredients`
--

CREATE TABLE `blending_ingredients` (
  `id` int(10) UNSIGNED NOT NULL,
  `blending_id` int(10) UNSIGNED NOT NULL,
  `entry_date` date NOT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `ingredient_name` varchar(150) NOT NULL,
  `no_of_bags` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `weight_per_bag` decimal(12,3) DEFAULT NULL,
  `ingredient_weight` decimal(12,3) NOT NULL,
  `done_by` int(10) UNSIGNED NOT NULL,
  `checked_by` int(10) UNSIGNED DEFAULT NULL,
  `stock_txn_id` bigint(20) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `blending_ingredients`
--

INSERT INTO `blending_ingredients` (`id`, `blending_id`, `entry_date`, `material_id`, `ingredient_name`, `no_of_bags`, `weight_per_bag`, `ingredient_weight`, `done_by`, `checked_by`, `stock_txn_id`) VALUES
(1, 1, '2026-11-24', 10, 'GINGER', 0, NULL, 95.000, 2, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `blending_sessions`
--

CREATE TABLE `blending_sessions` (
  `id` int(11) NOT NULL,
  `batch_id` int(11) NOT NULL,
  `machine_id` int(11) NOT NULL,
  `input_weight` decimal(12,3) NOT NULL,
  `start_time` datetime NOT NULL,
  `expected_minutes` int(11) NOT NULL,
  `expected_end` datetime NOT NULL,
  `actual_end` datetime DEFAULT NULL,
  `actual_minutes` decimal(10,2) DEFAULT NULL,
  `output_weight` decimal(12,3) DEFAULT NULL,
  `status` enum('RUNNING','COMPLETED','CANCELLED') NOT NULL DEFAULT 'RUNNING',
  `started_by` int(11) NOT NULL,
  `completed_by` int(11) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `blending_id` int(11) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `configured_seconds` int(11) DEFAULT NULL,
  `selected_seconds` int(11) DEFAULT NULL,
  `duration_reason` varchar(255) DEFAULT NULL,
  `actual_seconds` int(11) DEFAULT NULL,
  `duration_diff_seconds` int(11) DEFAULT NULL,
  `manual_seconds` int(11) DEFAULT NULL,
  `effective_seconds` int(11) DEFAULT NULL,
  `duration_change_reason` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `blending_sessions`
--

INSERT INTO `blending_sessions` (`id`, `batch_id`, `machine_id`, `input_weight`, `start_time`, `expected_minutes`, `expected_end`, `actual_end`, `actual_minutes`, `output_weight`, `status`, `started_by`, `completed_by`, `remarks`, `blending_id`, `created_at`, `configured_seconds`, `selected_seconds`, `duration_reason`, `actual_seconds`, `duration_diff_seconds`, `manual_seconds`, `effective_seconds`, `duration_change_reason`) VALUES
(1, 1, 6, 95.000, '2026-11-24 16:49:00', 3, '2026-11-24 16:52:00', '2026-11-24 16:49:32', 0.53, 93.000, 'COMPLETED', 2, 2, 'ggggg', 1, '2026-11-24 11:17:27', NULL, NULL, NULL, 32, NULL, NULL, 180, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `customers`
--

CREATE TABLE `customers` (
  `id` int(10) UNSIGNED NOT NULL,
  `customer_code` varchar(20) NOT NULL,
  `customer_name` varchar(150) NOT NULL,
  `contact_person` varchar(100) DEFAULT NULL,
  `mobile` varchar(15) DEFAULT NULL,
  `email` varchar(100) DEFAULT NULL,
  `gstin` varchar(15) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `city` varchar(80) DEFAULT NULL,
  `state` varchar(80) DEFAULT NULL,
  `pin_code` varchar(10) DEFAULT NULL,
  `tax_type` enum('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
  `credit_days` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `opening_balance` decimal(14,2) NOT NULL DEFAULT 0.00,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `remarks` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `customer_type` enum('CUSTOMER','AGENCY','WHOLESALE','DISTRIBUTOR','RETAIL') NOT NULL DEFAULT 'CUSTOMER',
  `credit_limit` decimal(14,2) NOT NULL DEFAULT 0.00,
  `pan_number` varchar(10) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `customer_receipts`
--

CREATE TABLE `customer_receipts` (
  `id` int(10) UNSIGNED NOT NULL,
  `receipt_no` varchar(25) NOT NULL,
  `receipt_date` date NOT NULL,
  `customer_id` int(10) UNSIGNED NOT NULL,
  `invoice_id` int(10) UNSIGNED DEFAULT NULL,
  `amount` decimal(14,2) NOT NULL,
  `payment_mode` enum('CASH','BANK_TRANSFER','CHEQUE','UPI','OTHER') NOT NULL,
  `received_in` varchar(100) DEFAULT NULL,
  `reference_no` varchar(60) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `device_tokens`
--

CREATE TABLE `device_tokens` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `device_token` varchar(512) NOT NULL,
  `token_hash` char(64) NOT NULL,
  `device_type` varchar(10) NOT NULL DEFAULT 'android',
  `device_id` varchar(80) DEFAULT NULL,
  `app_version` varchar(20) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `last_error` varchar(80) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `device_tokens`
--

INSERT INTO `device_tokens` (`id`, `user_id`, `device_token`, `token_hash`, `device_type`, `device_id`, `app_version`, `is_active`, `last_error`, `created_at`, `updated_at`) VALUES
(1, 13, 'fO3C5J9qT7OsTcBE6VUgUr:APA91bFJJp7O5C5AD4mEfe-d2osO4b68JvOcaODSl9Owqwv8JmBC1yV5MGpDR4vwaQ8pFAiyKsx65tQiX8a1JYjiX0dsykTY4YXBHC1ZRUhJzV0-THJXU5k', '1aae6ab158b698c4bda1d3a69fc64d348bb3e382ee399cf9cf05d98c6600437f', 'android', 'android-naotbqefmwsymhq4', '1.0.0', 0, 'token not registered', '2026-11-23 07:44:35', '2026-11-23 09:17:59'),
(13, 2, 'flVKnjt9Rue8_ESJ4ziS7Y:APA91bHoZ6QL77_ena0G4bvLah94Ole9vCoZLO5jEN-ltFy1R__r7gAOBaSVNpSNVZgdKES3io68QtBzhBcfyI9_mawhEtdwP30pZbr1pXkMN-IqleQXR8o', '6b24c92aedccbe487e9db1130557368285828cec8da1affb7f238cd53c4f065e', 'android', 'android-pan3rl92mwt2v95y', '1.0.0', 1, NULL, '2026-11-23 09:43:22', '2026-11-23 11:04:10'),
(43, 2, 'dkMt2qMxQEmXLRLE0xw1lX:APA91bGIvo93OH5s-8ht_knGcqOt-B4hQoIzQPl1S8RqWDKYE2L7BQeVHremKd-oxMuWqe6huU3Ut0AT57l6wTi22cLj8MPleccujWIvW93u97Iu-cEF8CY', '5ff6707a876d5ccdc8a9dd8e8a6bb80e2880ca549bdeeb6dd4ec1e7fa1159da7', 'android', 'android-hvejh08fmwqbob2l', '1.0.0', 1, NULL, '2026-11-23 11:27:39', '2026-11-23 11:43:47'),
(51, 2, 'ctb5ULMuSKayRHlvs5EW6P:APA91bE8q7zadGubzoFkCY9umqrmB3rrBkAoCPu0jW01NrePaG_2IQ_O0LUOk4yksG_dTbtblGUcJKPyRBYxBJ89aYvGfUdEQzc_IKsM7M80N2g_BeRBgy0', 'fe531d318587ccbf75316370ea4850786c93cb649fe2506bb94c22cdc9fb4624', 'android', 'android-vmx4bd2mmwu5kjvh', '1.0.0', 1, NULL, '2026-11-24 03:46:48', '2026-11-24 06:22:10');

-- --------------------------------------------------------

--
-- Table structure for table `document_sequences`
--

CREATE TABLE `document_sequences` (
  `series_code` varchar(20) NOT NULL,
  `prefix` varchar(20) NOT NULL,
  `year_scope` smallint(6) DEFAULT NULL,
  `last_number` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `pad_length` tinyint(4) NOT NULL DEFAULT 4
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `document_sequences`
--

INSERT INTO `document_sequences` (`series_code`, `prefix`, `year_scope`, `last_number`, `pad_length`) VALUES
('BATCH', 'BAT-', 2026, 2, 4),
('CREDIT_NOTE', 'CRN-', 2026, 0, 4),
('CUSTOMER', 'CUS-', NULL, 0, 4),
('DISPATCH', 'DC-', 2026, 0, 4),
('GRN', 'GRN-', 2026, 0, 4),
('INDENT', 'IND-', 2026, 1, 4),
('INVOICE', 'INV-', 2026, 0, 4),
('MACHINE', 'MAC-', NULL, 7, 3),
('MATERIAL', 'MAT-', NULL, 1, 4),
('PO', 'PO-', 2026, 0, 4),
('PROD_REQ', 'PRQ-', 2026, 2, 4),
('PRODUCT', 'PRD', NULL, 8, 3),
('QUOTATION', 'QTN-', 2026, 0, 4),
('RECEIPT', 'RCT-', 2026, 0, 4),
('RECIPE', 'RCP-', 2026, 8, 4),
('SALES_ORDER', 'SO-', 2026, 0, 4),
('VENDOR', 'VEN-', NULL, 1, 3),
('VPAY', 'PAY-', 2026, 0, 4);

-- --------------------------------------------------------

--
-- Table structure for table `filtering_details`
--

CREATE TABLE `filtering_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `filter_date` date NOT NULL,
  `stages` tinyint(3) UNSIGNED NOT NULL DEFAULT 1,
  `input_weight` decimal(12,3) NOT NULL,
  `output_weight` decimal(12,3) NOT NULL,
  `wastage_weight` decimal(12,3) NOT NULL,
  `loss_percent` decimal(6,2) NOT NULL,
  `start_time` datetime NOT NULL,
  `end_time` datetime NOT NULL,
  `done_by` int(10) UNSIGNED NOT NULL,
  `checked_by` int(10) UNSIGNED NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `filtering_details`
--

INSERT INTO `filtering_details` (`id`, `batch_id`, `filter_date`, `stages`, `input_weight`, `output_weight`, `wastage_weight`, `loss_percent`, `start_time`, `end_time`, `done_by`, `checked_by`, `remarks`, `created_at`) VALUES
(1, 1, '2026-11-24', 1, 100.000, 99.000, 1.000, 1.00, '2026-11-24 16:02:00', '2026-11-24 16:14:09', 2, 2, 'test', '2026-11-24 10:44:09');

-- --------------------------------------------------------

--
-- Table structure for table `filtering_materials`
--

CREATE TABLE `filtering_materials` (
  `id` int(10) UNSIGNED NOT NULL,
  `filtering_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `input_weight` decimal(12,3) NOT NULL,
  `output_weight` decimal(12,3) NOT NULL,
  `wastage_weight` decimal(12,3) NOT NULL,
  `loss_percent` decimal(6,2) NOT NULL,
  `start_time` datetime DEFAULT NULL,
  `end_time` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `filtering_materials`
--

INSERT INTO `filtering_materials` (`id`, `filtering_id`, `material_id`, `input_weight`, `output_weight`, `wastage_weight`, `loss_percent`, `start_time`, `end_time`) VALUES
(1, 1, 10, 100.000, 99.000, 1.000, 1.00, '2026-11-24 16:02:00', '2026-11-24 16:14:09');

-- --------------------------------------------------------

--
-- Table structure for table `finished_goods_stock`
--

CREATE TABLE `finished_goods_stock` (
  `id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `produced_qty` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `stock_inward` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `stock_outward` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `available_qty` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `closing_stock` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `unit_cost` decimal(14,4) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `finished_goods_transactions`
--

CREATE TABLE `finished_goods_transactions` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `fg_stock_id` int(10) UNSIGNED NOT NULL,
  `txn_date` date NOT NULL,
  `txn_type` enum('INWARD','OUTWARD','ADJUSTMENT') NOT NULL,
  `quantity` int(11) NOT NULL,
  `reference_no` varchar(50) DEFAULT NULL,
  `packing_id` int(10) UNSIGNED DEFAULT NULL,
  `entered_by` int(10) UNSIGNED NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `invoice_id` int(10) UNSIGNED DEFAULT NULL,
  `credit_note_id` int(10) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `grinding_details`
--

CREATE TABLE `grinding_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `grind_date` date NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `mesh_size` varchar(20) DEFAULT NULL,
  `input_weight` decimal(12,3) NOT NULL,
  `output_weight` decimal(12,3) DEFAULT NULL,
  `siever` varchar(50) DEFAULT NULL,
  `input_time` datetime NOT NULL,
  `output_time` datetime DEFAULT NULL,
  `wastage_weight` decimal(12,3) DEFAULT NULL,
  `loss_percent` decimal(6,2) DEFAULT NULL,
  `operator_id` int(10) UNSIGNED NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('IN_PROGRESS','COMPLETED','REJECTED') NOT NULL DEFAULT 'IN_PROGRESS'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `grinding_details`
--

INSERT INTO `grinding_details` (`id`, `batch_id`, `grind_date`, `machine_id`, `mesh_size`, `input_weight`, `output_weight`, `siever`, `input_time`, `output_time`, `wastage_weight`, `loss_percent`, `operator_id`, `remarks`, `status`) VALUES
(1, 1, '2026-11-24', 5, '1.2', 98.000, 95.000, 'NO', '2026-11-24 16:43:00', '2026-11-24 16:43:00', 3.000, 3.06, 2, 'GINGER - hggh', 'COMPLETED');

-- --------------------------------------------------------

--
-- Table structure for table `grn_details`
--

CREATE TABLE `grn_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `grn_id` int(10) UNSIGNED NOT NULL,
  `po_detail_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `received_qty` decimal(14,3) NOT NULL,
  `accepted_qty` decimal(14,3) NOT NULL,
  `rejected_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `unit_cost` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `line_value` decimal(14,2) NOT NULL DEFAULT 0.00,
  `stock_txn_id` bigint(20) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `grn_master`
--

CREATE TABLE `grn_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `grn_no` varchar(25) NOT NULL,
  `grn_date` date NOT NULL,
  `po_id` int(10) UNSIGNED NOT NULL,
  `vendor_id` int(10) UNSIGNED NOT NULL,
  `invoice_no` varchar(50) DEFAULT NULL,
  `invoice_date` date DEFAULT NULL,
  `challan_no` varchar(50) DEFAULT NULL,
  `vehicle_no` varchar(30) DEFAULT NULL,
  `grn_value` decimal(14,2) NOT NULL DEFAULT 0.00,
  `status` enum('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
  `remarks` varchar(255) DEFAULT NULL,
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `indent_details`
--

CREATE TABLE `indent_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `indent_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `category_id` int(10) UNSIGNED DEFAULT NULL,
  `material_description` varchar(255) NOT NULL,
  `specification` varchar(255) DEFAULT NULL,
  `specification_remarks` varchar(255) DEFAULT NULL,
  `material_units` varchar(20) DEFAULT NULL,
  `preferred_vendor_id` int(10) UNSIGNED DEFAULT NULL,
  `preferred_source` varchar(150) DEFAULT NULL,
  `existing_functional_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `existing_non_functional_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `required_qty` decimal(14,3) NOT NULL,
  `issued_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `required_delivery_date` date DEFAULT NULL,
  `purpose` varchar(255) DEFAULT NULL,
  `available_qty` decimal(14,3) GENERATED ALWAYS AS (`existing_functional_qty` + `existing_non_functional_qty`) STORED,
  `items_to_purchase` decimal(14,3) GENERATED ALWAYS AS (greatest(`required_qty` - (`existing_functional_qty` + `existing_non_functional_qty`),0)) STORED,
  `machine_id` int(10) UNSIGNED DEFAULT NULL,
  `machine_name` varchar(150) DEFAULT NULL,
  `machine_model` varchar(100) DEFAULT NULL,
  `machine_ref` varchar(100) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `indent_details`
--

INSERT INTO `indent_details` (`id`, `indent_id`, `material_id`, `category_id`, `material_description`, `specification`, `specification_remarks`, `material_units`, `preferred_vendor_id`, `preferred_source`, `existing_functional_qty`, `existing_non_functional_qty`, `required_qty`, `issued_qty`, `required_delivery_date`, `purpose`, `machine_id`, `machine_name`, `machine_model`, `machine_ref`, `remarks`) VALUES
(1, 1, 24, 1, 'clove', NULL, NULL, 'KG', NULL, NULL, 122.000, 0.000, 50.000, 0.000, '2027-01-01', NULL, NULL, NULL, NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `indent_master`
--

CREATE TABLE `indent_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `indent_no` varchar(25) NOT NULL,
  `indent_date` date NOT NULL,
  `indent_type` enum('RAW_MATERIAL','MACHINE','OTHER') NOT NULL DEFAULT 'RAW_MATERIAL',
  `account_type` varchar(50) DEFAULT NULL,
  `order_type` varchar(50) DEFAULT NULL,
  `department` varchar(80) NOT NULL,
  `requester_name` varchar(100) DEFAULT NULL,
  `purpose` varchar(255) DEFAULT NULL,
  `requested_by` int(10) UNSIGNED NOT NULL,
  `approved_by` int(10) UNSIGNED DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `approval_remarks` varchar(255) DEFAULT NULL,
  `status` enum('DRAFT','PENDING','APPROVED','REJECTED','QUOTATION_RECEIVED','PARTIALLY_ORDERED','PO_CREATED','CLOSED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `re_edit_status` tinyint(4) NOT NULL DEFAULT 0,
  `re_edit_remark` varchar(255) DEFAULT NULL,
  `re_edit_requested_by` int(10) UNSIGNED DEFAULT NULL,
  `re_edit_requested_at` datetime DEFAULT NULL,
  `re_edit_decided_by` int(10) UNSIGNED DEFAULT NULL,
  `re_edit_decided_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `indent_master`
--

INSERT INTO `indent_master` (`id`, `indent_no`, `indent_date`, `indent_type`, `account_type`, `order_type`, `department`, `requester_name`, `purpose`, `requested_by`, `approved_by`, `approved_at`, `approval_remarks`, `status`, `remarks`, `created_at`, `re_edit_status`, `re_edit_remark`, `re_edit_requested_by`, `re_edit_requested_at`, `re_edit_decided_by`, `re_edit_decided_at`) VALUES
(1, 'IND-2026-0001', '2026-12-01', 'RAW_MATERIAL', NULL, NULL, 'dhfgdfg', 'gdf', 'fgdfgd', 2, NULL, NULL, NULL, 'PENDING', NULL, '2026-12-01 05:46:16', 0, NULL, NULL, NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `machine_counter_readings`
--

CREATE TABLE `machine_counter_readings` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `reading_time` datetime NOT NULL,
  `production_count` int(10) UNSIGNED DEFAULT NULL,
  `auger_count` int(10) UNSIGNED DEFAULT NULL,
  `puller_count` int(10) UNSIGNED DEFAULT NULL,
  `source` enum('MANUAL','DEVICE') NOT NULL DEFAULT 'MANUAL',
  `entered_by` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `machine_maintenance`
--

CREATE TABLE `machine_maintenance` (
  `id` int(10) UNSIGNED NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `record_type` enum('PREVENTIVE','BREAKDOWN','CALIBRATION','DOWNTIME') NOT NULL,
  `start_time` datetime NOT NULL,
  `end_time` datetime DEFAULT NULL,
  `downtime_minutes` int(10) UNSIGNED DEFAULT NULL,
  `description` varchar(255) DEFAULT NULL,
  `cost` decimal(12,2) DEFAULT 0.00,
  `performed_by` varchar(100) DEFAULT NULL,
  `next_due_date` date DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `machine_master`
--

CREATE TABLE `machine_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `machine_code` varchar(20) NOT NULL,
  `machine_name` varchar(100) NOT NULL,
  `machine_type` varchar(50) NOT NULL,
  `manufacturer` varchar(100) DEFAULT NULL,
  `capacity` decimal(12,2) DEFAULT NULL,
  `capacity_unit` varchar(20) DEFAULT 'KG/HR',
  `status` enum('ACTIVE','IDLE','UNDER_MAINTENANCE','BREAKDOWN','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  `installation_date` date DEFAULT NULL,
  `last_maintenance_date` date DEFAULT NULL,
  `next_maintenance_date` date DEFAULT NULL,
  `operator_id` int(10) UNSIGNED DEFAULT NULL,
  `location` varchar(100) DEFAULT NULL,
  `model_no` varchar(50) DEFAULT NULL,
  `serial_no` varchar(50) DEFAULT NULL,
  `calibration_due_date` date DEFAULT NULL,
  `maintenance_interval_days` smallint(5) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `qr_token` varchar(100) DEFAULT NULL,
  `tare_weight_kg` decimal(10,3) DEFAULT NULL,
  `print_code` varchar(10) DEFAULT NULL,
  `print_codes` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `machine_master`
--

INSERT INTO `machine_master` (`id`, `machine_code`, `machine_name`, `machine_type`, `manufacturer`, `capacity`, `capacity_unit`, `status`, `installation_date`, `last_maintenance_date`, `next_maintenance_date`, `operator_id`, `location`, `model_no`, `serial_no`, `calibration_due_date`, `maintenance_interval_days`, `remarks`, `created_at`, `qr_token`, `tare_weight_kg`, `print_code`, `print_codes`) VALUES
(1, 'MAC-001', 'test', 'WEIGHING', 'test', NULL, 'KG/HR', 'ACTIVE', NULL, NULL, NULL, 1, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-19 09:52:09', '163eea9e472a7bfd27ae6b6e307250f8', NULL, NULL, NULL),
(2, 'MAC-002', 'sa', 'WEIGHING', 'asd', 12.00, 'KG/HR', 'ACTIVE', '2010-01-01', '2011-02-20', '2012-07-07', 1, 'sdfsdf', '123', '122', NULL, 120, 'sdf', '2026-11-21 09:59:20', '86f1a48f2e827805c71a8099fa946836', NULL, NULL, NULL),
(3, 'MAC-003', 'testf', 'FILTERING', NULL, NULL, 'KG/HR', 'ACTIVE', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-23 07:45:54', '81f9ca8f67d0af3060c47d7726f3d040', NULL, NULL, NULL),
(4, 'MAC-004', 'rosting', 'ROASTING', 'tewst', 22.00, 'KG/HR', 'ACTIVE', '1998-01-12', '1999-01-12', '2001-01-12', 1, 'karur', '21', '23', NULL, 15, 'ff', '2026-11-24 09:43:09', '4f7affec7379beadf98d70acc2bb5585', NULL, NULL, NULL),
(5, 'MAC-005', 'rrr', 'GRINDING', 'sa', 21.00, 'KG/HR', 'ACTIVE', '1998-07-07', '1999-07-07', '2001-07-07', 1, 'dsd', '21212', '212', NULL, 12, 'zx', '2026-11-24 10:54:01', '2b35d70e2ccd4052d6f86b4a3e8d149a', NULL, NULL, NULL),
(6, 'MAC-006', 'blendingssss', 'BLENDING', 'dsad', 212.00, 'KG/HR', 'ACTIVE', '2001-01-01', '2001-01-01', '2005-01-01', 1, 'kerrr', '2312', '212', NULL, 21, 'dsdsds', '2026-11-24 11:14:04', '44190d35fe34cb658c970c62e43403c1', NULL, NULL, NULL),
(7, 'MAC-007', 'sasas', 'PACKING', 'sa', 122.00, 'KG/HR', 'ACTIVE', '1998-01-01', '1998-01-01', '2001-01-01', 1, 'dsasddad', '333', '333', NULL, 12, 'sssss', '2026-11-24 11:31:55', 'd4340761102e3270e3426c8d4c444745', NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `machine_types`
--

CREATE TABLE `machine_types` (
  `id` int(10) UNSIGNED NOT NULL,
  `code` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `created_by` int(11) DEFAULT NULL,
  `updated_by` int(11) DEFAULT NULL,
  `deleted_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `deleted_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `machine_types`
--

INSERT INTO `machine_types` (`id`, `code`, `name`, `created_by`, `updated_by`, `deleted_by`, `created_at`, `updated_at`, `deleted_at`) VALUES
(1, 'WEIGHING', 'Weighing', NULL, NULL, NULL, '2026-11-19 12:17:58', '2026-11-19 12:17:58', NULL),
(3, 'GRINDING', 'Grinding', NULL, NULL, NULL, '2026-11-19 12:17:58', '2026-11-19 12:17:58', NULL),
(4, 'BLENDING', 'Blending', NULL, NULL, NULL, '2026-11-19 12:17:58', '2026-11-19 12:17:58', NULL),
(5, 'PACKING', 'Packing', NULL, NULL, NULL, '2026-11-19 12:17:58', '2026-11-19 12:17:58', NULL),
(7, 'MIXER', 'mixer', 2, 2, NULL, '2026-11-19 15:10:39', '2026-11-19 15:10:39', NULL),
(8, 'FILTERING', 'Filtering', NULL, NULL, NULL, '2026-11-19 16:40:11', '2026-11-19 16:40:11', NULL),
(9, 'WEIGHT', 'weight', 2, 2, NULL, '2026-11-21 15:28:03', '2026-11-21 15:28:03', NULL),
(11, 'ROASTING', 'roasting', 2, 2, NULL, '2026-11-24 15:15:25', '2026-11-24 15:15:25', NULL);

-- --------------------------------------------------------

--
-- Table structure for table `machine_type_audit`
--

CREATE TABLE `machine_type_audit` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `machine_type_id` int(10) UNSIGNED NOT NULL,
  `machine_type_name` varchar(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `action` enum('CREATED','UPDATED','DELETED') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `previous_value` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `new_value` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL,
  `performed_by` int(11) DEFAULT NULL,
  `performed_by_name` varchar(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `performed_at` datetime NOT NULL DEFAULT current_timestamp(),
  `ip_address` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `machine_type_audit`
--

INSERT INTO `machine_type_audit` (`id`, `machine_type_id`, `machine_type_name`, `action`, `previous_value`, `new_value`, `performed_by`, `performed_by_name`, `performed_at`, `ip_address`) VALUES
(1, 1, 'Weighing', 'CREATED', NULL, '{\"name\": \"Weighing\"}', NULL, 'System (initial data)', '2026-11-19 12:17:58', NULL),
(2, 2, 'Roasting', 'CREATED', NULL, '{\"name\": \"Roasting\"}', NULL, 'System (initial data)', '2026-11-19 12:17:58', NULL),
(3, 3, 'Grinding', 'CREATED', NULL, '{\"name\": \"Grinding\"}', NULL, 'System (initial data)', '2026-11-19 12:17:58', NULL),
(4, 4, 'Blending', 'CREATED', NULL, '{\"name\": \"Blending\"}', NULL, 'System (initial data)', '2026-11-19 12:17:58', NULL),
(5, 5, 'Packing', 'CREATED', NULL, '{\"name\": \"Packing\"}', NULL, 'System (initial data)', '2026-11-19 12:17:58', NULL),
(8, 7, 'mixer', 'CREATED', NULL, '{\"name\":\"mixer\"}', 2, 'Super Admin', '2026-11-19 15:10:39', '::ffff:10.0.250.222'),
(9, 9, 'weight', 'CREATED', NULL, '{\"name\":\"weight\"}', 2, 'Super Admin', '2026-11-21 15:28:03', '::ffff:10.0.250.146'),
(10, 10, 'rosting', 'CREATED', NULL, '{\"name\":\"rosting\"}', 2, 'Super Admin', '2026-11-24 15:12:19', '::ffff:10.0.250.146'),
(11, 11, 'roasting', 'CREATED', NULL, '{\"name\":\"roasting\"}', 2, 'Super Admin', '2026-11-24 15:15:25', '::ffff:10.0.250.146');

-- --------------------------------------------------------

--
-- Table structure for table `materials`
--

CREATE TABLE `materials` (
  `id` int(10) UNSIGNED NOT NULL,
  `material_code` varchar(20) NOT NULL,
  `material_name` varchar(150) NOT NULL,
  `sku` varchar(50) DEFAULT NULL,
  `place` varchar(100) DEFAULT NULL,
  `category_id` int(10) UNSIGNED NOT NULL,
  `unit` varchar(30) NOT NULL,
  `opening_stock` decimal(14,3) NOT NULL DEFAULT 0.000,
  `minimum_stock` decimal(14,3) NOT NULL DEFAULT 0.000,
  `default_filter_stages` tinyint(3) UNSIGNED NOT NULL DEFAULT 0,
  `purchase_rate` decimal(12,2) NOT NULL DEFAULT 0.00,
  `current_stock` decimal(14,3) NOT NULL DEFAULT 0.000,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by` int(10) UNSIGNED DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `avg_cost` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `roast_seconds` int(11) DEFAULT NULL,
  `filter_seconds` int(11) DEFAULT NULL,
  `grind_seconds` int(11) DEFAULT NULL,
  `blending_seconds` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `materials`
--

INSERT INTO `materials` (`id`, `material_code`, `material_name`, `sku`, `place`, `category_id`, `unit`, `opening_stock`, `minimum_stock`, `default_filter_stages`, `purchase_rate`, `current_stock`, `is_active`, `created_by`, `created_at`, `updated_at`, `avg_cost`, `roast_seconds`, `filter_seconds`, `grind_seconds`, `blending_seconds`) VALUES
(8, 'AST', 'SALT', 'AST', NULL, 1, 'KG', 0.000, 0.000, 0, 0.00, 121.000, 1, 1, '2026-11-19 10:39:02', '2026-11-25 09:11:04', 0.0000, NULL, NULL, NULL, NULL),
(9, 'CUM', 'PEPPER', 'CUM', NULL, 1, 'GRAM', 0.000, 0.000, 0, 0.00, 123.000, 1, 1, '2026-11-19 10:39:12', '2026-11-19 10:42:17', 0.0000, NULL, NULL, NULL, NULL),
(10, 'AST', 'GINGER', 'AST', NULL, 1, 'KG', 0.000, 0.000, 0, 0.00, 49.000, 1, 1, '2026-11-19 10:39:25', '2026-11-25 09:11:04', 0.0000, NULL, NULL, NULL, NULL),
(11, 'TTTTTTTTTT', 'tttt', 'TTTTTTTTTT', NULL, 1, 'KG', 0.000, 0.000, 0, 0.00, 1500.000, 1, 2, '2026-11-19 10:53:46', '2026-11-24 09:57:50', 0.0000, NULL, NULL, NULL, NULL),
(24, 'CLE', 'clove', 'CLE', NULL, 1, 'KG', 0.000, 0.000, 0, 0.00, 122.000, 1, 2, '2026-11-24 10:05:43', '2026-11-24 10:06:01', 0.0000, NULL, NULL, NULL, NULL),
(25, 'AAA', 'pepper2', 'AAA', NULL, 1, '', 0.000, 0.000, 0, 0.00, 0.000, 1, 2, '2026-11-24 10:17:51', '2026-11-24 10:17:51', 0.0000, NULL, NULL, NULL, NULL),
(26, 'MAT-0001', 'ssssssss', NULL, NULL, 1, '', 0.000, 0.000, 0, 0.00, 0.000, 1, 1, '2026-12-03 09:13:11', '2026-12-03 09:13:11', 0.0000, NULL, NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `material_categories`
--

CREATE TABLE `material_categories` (
  `id` int(10) UNSIGNED NOT NULL,
  `category_name` varchar(80) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `material_categories`
--

INSERT INTO `material_categories` (`id`, `category_name`) VALUES
(1, 'General');

-- --------------------------------------------------------

--
-- Table structure for table `material_specifications`
--

CREATE TABLE `material_specifications` (
  `id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `spec_value` varchar(255) NOT NULL,
  `sort_order` smallint(5) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `material_stock_transactions`
--

CREATE TABLE `material_stock_transactions` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `specification` varchar(255) DEFAULT NULL,
  `txn_date` date NOT NULL,
  `txn_type` enum('OPENING','INWARD','ISSUE','ADJUSTMENT_IN','ADJUSTMENT_OUT') NOT NULL,
  `opening_stock` decimal(14,3) NOT NULL,
  `inward_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `total_qty` decimal(14,3) NOT NULL,
  `despatch_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `issue_type` varchar(50) DEFAULT NULL,
  `closing_stock` decimal(14,3) NOT NULL,
  `functional_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `non_functional_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `agency_supplier` varchar(150) DEFAULT NULL,
  `vendor_id` int(10) UNSIGNED DEFAULT NULL,
  `purpose` varchar(255) DEFAULT NULL,
  `reference_type` enum('MANUAL','PO','BATCH','ADJUSTMENT') NOT NULL DEFAULT 'MANUAL',
  `reference_no` varchar(50) DEFAULT NULL,
  `po_id` int(10) UNSIGNED DEFAULT NULL,
  `indent_id` int(10) UNSIGNED DEFAULT NULL,
  `grn_no` varchar(30) DEFAULT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `entered_by` int(10) UNSIGNED NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `unit_cost` decimal(14,4) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `material_stock_transactions`
--

INSERT INTO `material_stock_transactions` (`id`, `material_id`, `specification`, `txn_date`, `txn_type`, `opening_stock`, `inward_qty`, `total_qty`, `despatch_qty`, `issue_type`, `closing_stock`, `functional_qty`, `non_functional_qty`, `agency_supplier`, `vendor_id`, `purpose`, `reference_type`, `reference_no`, `po_id`, `indent_id`, `grn_no`, `batch_id`, `entered_by`, `remarks`, `created_at`, `unit_cost`) VALUES
(3, 10, NULL, '2026-11-19', 'INWARD', 0.000, 150.000, 150.000, 0.000, NULL, 150.000, 0.000, 0.000, 'test', 1, 'Received from test', 'MANUAL', 'ter', NULL, NULL, NULL, NULL, 1, 'test', '2026-11-19 10:41:56', NULL),
(4, 9, NULL, '2026-11-19', 'INWARD', 0.000, 123.000, 123.000, 0.000, NULL, 123.000, 0.000, 0.000, 'test', 1, 'Received from test', 'MANUAL', 'test', NULL, NULL, NULL, NULL, 1, 'tsedt', '2026-11-19 10:42:17', NULL),
(5, 8, NULL, '2026-11-19', 'INWARD', 0.000, 123.000, 123.000, 0.000, NULL, 123.000, 0.000, 0.000, 'test', 1, 'Received from test', 'MANUAL', 'gdf', NULL, NULL, NULL, NULL, 1, 'dfgdfg', '2026-11-19 10:42:29', NULL),
(6, 11, NULL, '2026-11-19', 'INWARD', 0.000, 1500.000, 1500.000, 0.000, NULL, 1500.000, 0.000, 0.000, 'test', 1, 'Received from test', 'MANUAL', 'test', NULL, NULL, NULL, NULL, 2, 'test', '2026-11-19 10:54:44', NULL),
(15, 24, NULL, '2026-11-24', 'INWARD', 0.000, 122.000, 122.000, 0.000, NULL, 122.000, 0.000, 0.000, 'test', 1, 'Received from test', 'MANUAL', 'tes', NULL, NULL, NULL, NULL, 2, 'test', '2026-11-24 10:06:01', NULL),
(16, 10, NULL, '2026-11-24', 'ISSUE', 150.000, 0.000, 150.000, 100.000, 'PRODUCTION', 50.000, 0.000, 0.000, NULL, NULL, 'Batch BAT-2026-0001 - batching', 'BATCH', 'BAT-2026-0001', NULL, NULL, NULL, 1, 2, NULL, '2026-11-24 10:29:33', NULL),
(17, 10, NULL, '2026-11-25', 'ISSUE', 50.000, 0.000, 50.000, 1.000, 'PRODUCTION', 49.000, 0.000, 0.000, NULL, NULL, 'Batch BAT-2026-0002 - batching', 'BATCH', 'BAT-2026-0002', NULL, NULL, NULL, 2, 2, NULL, '2026-11-25 09:11:04', NULL),
(18, 8, NULL, '2026-11-25', 'ISSUE', 123.000, 0.000, 123.000, 2.000, 'PRODUCTION', 121.000, 0.000, 0.000, NULL, NULL, 'Batch BAT-2026-0002 - batching', 'BATCH', 'BAT-2026-0002', NULL, NULL, NULL, 2, 2, NULL, '2026-11-25 09:11:04', NULL);

-- --------------------------------------------------------

--
-- Table structure for table `material_units`
--

CREATE TABLE `material_units` (
  `id` int(11) NOT NULL,
  `unit_name` varchar(30) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `material_units`
--

INSERT INTO `material_units` (`id`, `unit_name`, `created_at`) VALUES
(9, 'KG', '2026-11-19 07:39:44'),
(10, 'GRAM', '2026-11-19 07:55:24');

-- --------------------------------------------------------

--
-- Table structure for table `mesh_master`
--

CREATE TABLE `mesh_master` (
  `id` int(11) NOT NULL,
  `mesh_size` varchar(20) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `mesh_master`
--

INSERT INTO `mesh_master` (`id`, `mesh_size`, `created_at`) VALUES
(1, '1.2', '2026-11-24 11:12:57');

-- --------------------------------------------------------

--
-- Table structure for table `notifications`
--

CREATE TABLE `notifications` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `type` varchar(40) NOT NULL,
  `severity` enum('info','success','warning','danger') NOT NULL DEFAULT 'info',
  `title` varchar(120) NOT NULL,
  `message` varchar(500) NOT NULL,
  `screen` varchar(60) DEFAULT NULL,
  `params` varchar(255) DEFAULT NULL,
  `dedupe_key` varchar(120) DEFAULT NULL,
  `is_read` tinyint(1) NOT NULL DEFAULT 0,
  `read_at` datetime DEFAULT NULL,
  `phone_sent_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `process_type` varchar(20) DEFAULT NULL,
  `process_id` int(10) UNSIGNED DEFAULT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `reminder_stage` varchar(20) DEFAULT NULL,
  `push_sent_at` datetime DEFAULT NULL,
  `hidden` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `notifications`
--

INSERT INTO `notifications` (`id`, `user_id`, `type`, `severity`, `title`, `message`, `screen`, `params`, `dedupe_key`, `is_read`, `read_at`, `phone_sent_at`, `created_at`, `process_type`, `process_id`, `batch_id`, `reminder_stage`, `push_sent_at`, `hidden`) VALUES
(1, 2, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0004) is expected to complete in about 3 minutes.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'm5:1', 1, '2026-11-23 13:17:04', NULL, '2026-11-23 07:46:24', 'FILTERING', 1, 4, 'm5', NULL, 1),
(2, 1, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0004) is expected to complete in about 3 minutes.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'm5:1', 1, '2026-11-23 14:54:23', NULL, '2026-11-23 07:46:24', 'FILTERING', 1, 4, 'm5', NULL, 1),
(13, 2, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'due:1', 1, '2026-11-23 13:19:27', NULL, '2026-11-23 07:49:24', 'FILTERING', 1, 4, 'due', NULL, 1),
(14, 1, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'due:1', 1, '2026-11-23 14:54:23', NULL, '2026-11-23 07:49:24', 'FILTERING', 1, 4, 'due', NULL, 1),
(93, 2, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0004), output 1 kg.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'done:1', 1, '2026-11-23 13:47:17', NULL, '2026-11-23 08:12:19', 'FILTERING', 1, 4, 'done', NULL, 1),
(94, 13, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0004), output 1 kg.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'done:1', 1, '2026-11-23 13:42:22', NULL, '2026-11-23 08:12:19', 'FILTERING', 1, 4, 'done', '2026-11-23 13:42:19', 1),
(95, 1, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0004), output 1 kg.', 'FilteringList', '{\"process_id\":1,\"batch_id\":4,\"process_type\":\"FILTERING\"}', 'done:1', 1, '2026-11-23 14:54:23', NULL, '2026-11-23 08:12:19', 'FILTERING', 1, 4, 'done', NULL, 1),
(183, 2, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0003) is expected to complete in about 2 minutes.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'm5:2', 1, '2026-11-24 15:08:43', NULL, '2026-11-24 09:38:40', 'FILTERING', 2, 3, 'm5', NULL, 0),
(184, 1, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0003) is expected to complete in about 2 minutes.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'm5:2', 0, NULL, NULL, '2026-11-24 09:38:40', 'FILTERING', 2, 3, 'm5', NULL, 0),
(185, 8, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0003) is expected to complete in about 2 minutes.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'm5:2', 0, NULL, NULL, '2026-11-24 09:38:40', 'FILTERING', 2, 3, 'm5', NULL, 0),
(186, 13, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0003) is expected to complete in about 2 minutes.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'm5:2', 0, NULL, NULL, '2026-11-24 09:38:40', 'FILTERING', 2, 3, 'm5', NULL, 0),
(199, 2, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0003) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'due:2', 1, '2026-11-24 15:10:14', NULL, '2026-11-24 09:40:11', 'FILTERING', 2, 3, 'due', '2026-11-24 15:10:11', 0),
(200, 1, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0003) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'due:2', 0, NULL, NULL, '2026-11-24 09:40:11', 'FILTERING', 2, 3, 'due', NULL, 0),
(201, 8, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0003) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'due:2', 0, NULL, NULL, '2026-11-24 09:40:11', 'FILTERING', 2, 3, 'due', NULL, 0),
(202, 13, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0003) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'due:2', 0, NULL, NULL, '2026-11-24 09:40:11', 'FILTERING', 2, 3, 'due', NULL, 0),
(227, 2, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0003), output 11 kg.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'done:2', 1, '2026-11-24 15:17:46', NULL, '2026-11-24 09:43:41', 'FILTERING', 2, 3, 'done', '2026-11-24 15:13:41', 0),
(228, 1, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0003), output 11 kg.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'done:2', 0, NULL, NULL, '2026-11-24 09:43:41', 'FILTERING', 2, 3, 'done', NULL, 0),
(229, 8, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0003), output 11 kg.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'done:2', 0, NULL, NULL, '2026-11-24 09:43:41', 'FILTERING', 2, 3, 'done', NULL, 0),
(230, 13, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0003), output 11 kg.', 'FilteringList', '{\"process_id\":2,\"batch_id\":3,\"process_type\":\"FILTERING\"}', 'done:2', 0, NULL, NULL, '2026-11-24 09:43:41', 'FILTERING', 2, 3, 'done', NULL, 0),
(255, 2, 'PROCESS_5MIN', 'warning', 'Roasting alert', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) is expected to complete in about 3 minutes.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'm5:3', 1, '2026-11-24 15:17:46', NULL, '2026-11-24 09:47:11', 'ROASTING', 3, 4, 'm5', '2026-11-24 15:17:11', 0),
(256, 1, 'PROCESS_5MIN', 'warning', 'Roasting alert', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) is expected to complete in about 3 minutes.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'm5:3', 0, NULL, NULL, '2026-11-24 09:47:11', 'ROASTING', 3, 4, 'm5', NULL, 0),
(257, 8, 'PROCESS_5MIN', 'warning', 'Roasting alert', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) is expected to complete in about 3 minutes.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'm5:3', 0, NULL, NULL, '2026-11-24 09:47:11', 'ROASTING', 3, 4, 'm5', NULL, 0),
(258, 13, 'PROCESS_5MIN', 'warning', 'Roasting alert', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) is expected to complete in about 3 minutes.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'm5:3', 0, NULL, NULL, '2026-11-24 09:47:11', 'ROASTING', 3, 4, 'm5', NULL, 0),
(311, 2, 'PROCESS_DUE', 'danger', 'Roasting overdue', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'due:3', 1, '2026-11-24 15:40:22', NULL, '2026-11-24 09:50:16', 'ROASTING', 3, 4, 'due', '2026-11-24 15:20:17', 0),
(312, 1, 'PROCESS_DUE', 'danger', 'Roasting overdue', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'due:3', 0, NULL, NULL, '2026-11-24 09:50:16', 'ROASTING', 3, 4, 'due', NULL, 0),
(313, 8, 'PROCESS_DUE', 'danger', 'Roasting overdue', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'due:3', 0, NULL, NULL, '2026-11-24 09:50:16', 'ROASTING', 3, 4, 'due', NULL, 0),
(314, 13, 'PROCESS_DUE', 'danger', 'Roasting overdue', 'Roasting Alert: GINGER on rosting (BAT-2026-0004) has reached its expected completion time. Please stop it when it is done.', 'RoastingList', '{\"process_id\":3,\"batch_id\":4,\"process_type\":\"ROASTING\"}', 'due:3', 0, NULL, NULL, '2026-11-24 09:50:16', 'ROASTING', 3, 4, 'due', NULL, 0),
(441, 8, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0001) is expected to complete in about 3 minutes.', 'FilteringList', '{\"process_id\":1,\"batch_id\":1,\"process_type\":\"FILTERING\"}', 'm5:1', 0, NULL, NULL, '2026-11-24 10:32:30', 'FILTERING', 1, 1, 'm5', NULL, 0),
(442, 13, 'PROCESS_5MIN', 'warning', 'Filtering alert', 'Filtering Alert: GINGER on testf (BAT-2026-0001) is expected to complete in about 3 minutes.', 'FilteringList', '{\"process_id\":1,\"batch_id\":1,\"process_type\":\"FILTERING\"}', 'm5:1', 0, NULL, NULL, '2026-11-24 10:32:30', 'FILTERING', 1, 1, 'm5', NULL, 0),
(461, 8, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0001) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":1,\"batch_id\":1,\"process_type\":\"FILTERING\"}', 'due:1', 0, NULL, NULL, '2026-11-24 10:35:00', 'FILTERING', 1, 1, 'due', NULL, 0),
(462, 13, 'PROCESS_DUE', 'danger', 'Filtering overdue', 'Filtering Alert: GINGER on testf (BAT-2026-0001) has reached its expected completion time. Please stop it when it is done.', 'FilteringList', '{\"process_id\":1,\"batch_id\":1,\"process_type\":\"FILTERING\"}', 'due:1', 0, NULL, NULL, '2026-11-24 10:35:00', 'FILTERING', 1, 1, 'due', NULL, 0),
(537, 8, 'PROCESS_DONE', 'success', 'Filtering completed', 'Filtering completed: GINGER on testf (BAT-2026-0001), output 99 kg.', 'FilteringList', '{\"process_id\":1,\"batch_id\":1,\"process_type\":\"FILTERING\"}', 'done:1', 0, NULL, NULL, '2026-11-24 10:44:15', 'FILTERING', 1, 1, 'done', NULL, 0),
(827, 2, 'PROCESS_DONE', 'success', 'Grinding completed', 'Grinding completed: GINGER on rrr (BAT-2026-0001), output 95 kg.', 'GrindingList', '{\"process_id\":3,\"batch_id\":1,\"process_type\":\"GRINDING\"}', 'done:3', 1, '2026-11-24 16:44:35', NULL, '2026-11-24 11:13:12', 'GRINDING', 3, 1, 'done', '2026-11-24 16:43:12', 0),
(828, 1, 'PROCESS_DONE', 'success', 'Grinding completed', 'Grinding completed: GINGER on rrr (BAT-2026-0001), output 95 kg.', 'GrindingList', '{\"process_id\":3,\"batch_id\":1,\"process_type\":\"GRINDING\"}', 'done:3', 0, NULL, NULL, '2026-11-24 11:13:12', 'GRINDING', 3, 1, 'done', NULL, 0),
(829, 8, 'PROCESS_DONE', 'success', 'Grinding completed', 'Grinding completed: GINGER on rrr (BAT-2026-0001), output 95 kg.', 'GrindingList', '{\"process_id\":3,\"batch_id\":1,\"process_type\":\"GRINDING\"}', 'done:3', 0, NULL, NULL, '2026-11-24 11:13:12', 'GRINDING', 3, 1, 'done', NULL, 0),
(830, 13, 'PROCESS_DONE', 'success', 'Grinding completed', 'Grinding completed: GINGER on rrr (BAT-2026-0001), output 95 kg.', 'GrindingList', '{\"process_id\":3,\"batch_id\":1,\"process_type\":\"GRINDING\"}', 'done:3', 0, NULL, NULL, '2026-11-24 11:13:12', 'GRINDING', 3, 1, 'done', NULL, 0);

-- --------------------------------------------------------

--
-- Table structure for table `notification_settings`
--

CREATE TABLE `notification_settings` (
  `user_id` int(10) UNSIGNED NOT NULL,
  `web_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `push_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `notification_settings`
--

INSERT INTO `notification_settings` (`user_id`, `web_enabled`, `push_enabled`, `updated_at`) VALUES
(13, 1, 1, '2026-11-23 09:19:07');

-- --------------------------------------------------------

--
-- Table structure for table `packing_details`
--

CREATE TABLE `packing_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `packing_date` date NOT NULL,
  `use_by_date` date DEFAULT NULL,
  `packing_code` varchar(50) DEFAULT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `bag_size_grams` decimal(10,2) NOT NULL,
  `mrp_snapshot` decimal(10,2) NOT NULL,
  `bag_rate_snapshot` decimal(10,2) NOT NULL,
  `bag_material_cost_snapshot` decimal(10,4) NOT NULL DEFAULT 0.0000,
  `production_rate_snapshot` decimal(10,2) NOT NULL DEFAULT 0.00,
  `target_weight` decimal(10,2) NOT NULL,
  `actual_weight` decimal(10,2) NOT NULL,
  `total_bag_count` int(10) UNSIGNED NOT NULL,
  `rejected_bag_count` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `accepted_bag_count` int(10) UNSIGNED NOT NULL,
  `total_packing_weight` decimal(12,3) NOT NULL,
  `rejected_weight` decimal(12,3) NOT NULL DEFAULT 0.000,
  `accepted_weight` decimal(12,3) NOT NULL,
  `total_bag_material_cost` decimal(12,2) NOT NULL DEFAULT 0.00,
  `production_cost` decimal(12,2) NOT NULL DEFAULT 0.00,
  `auger_count` int(10) UNSIGNED DEFAULT NULL,
  `puller_count` int(10) UNSIGNED DEFAULT NULL,
  `production_count` int(10) UNSIGNED DEFAULT NULL,
  `operator_id` int(10) UNSIGNED NOT NULL,
  `status` enum('IN_PROGRESS','COMPLETED','CANCELLED') NOT NULL DEFAULT 'IN_PROGRESS',
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `sack_weight_kg` decimal(10,3) NOT NULL DEFAULT 0.000
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `pack_sizes`
--

CREATE TABLE `pack_sizes` (
  `id` int(11) NOT NULL,
  `weight_grams` decimal(12,2) NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `pack_sizes`
--

INSERT INTO `pack_sizes` (`id`, `weight_grams`, `is_active`, `created_at`) VALUES
(1, 10.00, 1, '2026-11-19 09:48:54'),
(2, 10000.00, 1, '2026-11-19 09:50:49'),
(3, 15.00, 1, '2026-11-19 09:51:03'),
(4, 50.00, 1, '2026-11-19 10:45:11'),
(5, 45.00, 1, '2026-11-24 11:30:47');

-- --------------------------------------------------------

--
-- Table structure for table `phone_channels`
--

CREATE TABLE `phone_channels` (
  `user_id` int(10) UNSIGNED NOT NULL,
  `kind` varchar(20) NOT NULL DEFAULT 'TELEGRAM',
  `address` varchar(60) NOT NULL,
  `linked_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `phone_link_codes`
--

CREATE TABLE `phone_link_codes` (
  `code` varchar(16) NOT NULL,
  `user_id` int(10) UNSIGNED NOT NULL,
  `expires_at` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `process_sessions`
--

CREATE TABLE `process_sessions` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `process_type` enum('FILTERING','ROASTING','GRINDING') NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `input_weight` decimal(12,3) NOT NULL,
  `output_weight` decimal(12,3) DEFAULT NULL,
  `start_time` datetime NOT NULL,
  `expected_minutes` int(10) UNSIGNED NOT NULL,
  `expected_end` datetime NOT NULL,
  `actual_end` datetime DEFAULT NULL,
  `actual_minutes` decimal(10,2) DEFAULT NULL,
  `status` enum('RUNNING','COMPLETED','CANCELLED') NOT NULL DEFAULT 'RUNNING',
  `alert_sent` tinyint(1) NOT NULL DEFAULT 0,
  `alert_sent_at` datetime DEFAULT NULL,
  `proceeded_at` datetime DEFAULT NULL,
  `proceeded_by` int(10) UNSIGNED DEFAULT NULL,
  `started_by` int(10) UNSIGNED NOT NULL,
  `completed_by` int(10) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `group_id` int(10) UNSIGNED DEFAULT NULL,
  `group_lead` tinyint(4) NOT NULL DEFAULT 1,
  `live_key` tinyint(4) GENERATED ALWAYS AS (if(`status` = _utf8mb4'CANCELLED',NULL,1)) STORED,
  `run_key` tinyint(4) GENERATED ALWAYS AS (if(`status` = _utf8mb4'RUNNING' and `group_lead` = 1,1,NULL)) STORED,
  `configured_seconds` int(11) DEFAULT NULL,
  `manual_seconds` int(11) DEFAULT NULL,
  `effective_seconds` int(11) DEFAULT NULL,
  `duration_change_reason` varchar(255) DEFAULT NULL,
  `actual_seconds` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `process_sessions`
--

INSERT INTO `process_sessions` (`id`, `batch_id`, `material_id`, `process_type`, `machine_id`, `input_weight`, `output_weight`, `start_time`, `expected_minutes`, `expected_end`, `actual_end`, `actual_minutes`, `status`, `alert_sent`, `alert_sent_at`, `proceeded_at`, `proceeded_by`, `started_by`, `completed_by`, `remarks`, `created_at`, `updated_at`, `group_id`, `group_lead`, `configured_seconds`, `manual_seconds`, `effective_seconds`, `duration_change_reason`, `actual_seconds`) VALUES
(1, 1, 10, 'FILTERING', 3, 100.000, 99.000, '2026-11-24 16:02:00', 3, '2026-11-24 16:05:00', '2026-11-24 16:14:09', 12.15, 'COMPLETED', 1, '2026-11-24 16:02:14', '2026-11-24 16:14:27', 2, 2, 2, 'test', '2026-11-24 10:32:13', '2026-12-02 11:00:46', NULL, 1, NULL, NULL, 180, NULL, 729),
(2, 1, 10, 'ROASTING', 4, 99.000, 98.000, '2026-11-24 16:18:00', 3, '2026-11-24 16:21:00', '2026-11-24 16:21:20', 3.33, 'COMPLETED', 1, '2026-11-24 16:17:11', NULL, NULL, 2, 2, 'ggg', '2026-11-24 10:47:10', '2026-12-02 11:00:46', NULL, 1, NULL, NULL, 180, NULL, 200),
(3, 1, 10, 'GRINDING', 5, 98.000, 95.000, '2026-11-24 16:43:00', 3, '2026-11-24 16:46:00', '2026-11-24 16:43:00', 0.00, 'COMPLETED', 1, '2026-11-24 16:41:33', NULL, NULL, 2, 2, 'hggh', '2026-11-24 11:11:32', '2026-12-02 11:00:46', NULL, 1, NULL, NULL, 180, NULL, 0);

-- --------------------------------------------------------

--
-- Table structure for table `process_weight_photos`
--

CREATE TABLE `process_weight_photos` (
  `id` bigint(20) NOT NULL,
  `stage` varchar(20) NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `session_id` bigint(20) DEFAULT NULL,
  `ref_table` varchar(40) DEFAULT NULL,
  `ref_id` bigint(20) DEFAULT NULL,
  `uploaded_by` int(10) UNSIGNED NOT NULL,
  `entered_weight` decimal(12,3) NOT NULL,
  `detected_weight` decimal(12,3) DEFAULT NULL,
  `difference` decimal(12,3) DEFAULT NULL,
  `tolerance` decimal(10,3) DEFAULT NULL,
  `status` enum('MATCH','MISMATCH','UNREADABLE') NOT NULL,
  `detected_text` varchar(255) DEFAULT NULL,
  `ocr_confidence` decimal(5,2) DEFAULT NULL,
  `ocr_engine` varchar(40) DEFAULT NULL,
  `image_path` varchar(255) NOT NULL,
  `image_mime` varchar(40) NOT NULL DEFAULT 'image/jpeg',
  `image_size_bytes` int(11) DEFAULT NULL,
  `image_sha256` char(64) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `used_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `production_requests`
--

CREATE TABLE `production_requests` (
  `id` int(10) UNSIGNED NOT NULL,
  `request_no` varchar(25) NOT NULL,
  `request_date` date NOT NULL,
  `order_id` int(10) UNSIGNED DEFAULT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `planned_kg` decimal(12,3) NOT NULL,
  `required_by` date DEFAULT NULL,
  `status` enum('ACTIVE','CANCELLED') NOT NULL DEFAULT 'ACTIVE',
  `indent_id` int(10) UNSIGNED DEFAULT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancel_reason` varchar(255) DEFAULT NULL,
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `production_requests`
--

INSERT INTO `production_requests` (`id`, `request_no`, `request_date`, `order_id`, `product_id`, `planned_kg`, `required_by`, `status`, `indent_id`, `batch_id`, `remarks`, `created_by`, `created_at`, `cancel_reason`, `cancelled_by`, `cancelled_at`) VALUES
(1, 'PRQ-2026-0001', '2026-11-30', NULL, 7, 45.000, '2026-12-04', 'ACTIVE', NULL, NULL, 'sad', 2, '2026-11-30 13:49:29', NULL, NULL, NULL),
(2, 'PRQ-2026-0002', '2026-12-02', NULL, 8, 45.000, '2026-12-16', 'ACTIVE', NULL, NULL, 'fsdf', 2, '2026-12-02 08:29:34', NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `production_request_batches`
--

CREATE TABLE `production_request_batches` (
  `id` int(10) UNSIGNED NOT NULL,
  `request_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED NOT NULL,
  `planned_kg` decimal(12,3) NOT NULL DEFAULT 0.000,
  `created_by` int(10) UNSIGNED DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `production_request_indents`
--

CREATE TABLE `production_request_indents` (
  `id` int(10) UNSIGNED NOT NULL,
  `request_id` int(10) UNSIGNED NOT NULL,
  `indent_id` int(10) UNSIGNED NOT NULL,
  `indent_detail_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `indented_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `unit` varchar(20) DEFAULT NULL,
  `created_by` int(10) UNSIGNED DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `product_master`
--

CREATE TABLE `product_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `product_code` varchar(20) NOT NULL,
  `product_name` varchar(120) NOT NULL,
  `category` varchar(80) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 5.00,
  `hsn_code` varchar(10) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `product_master`
--

INSERT INTO `product_master` (`id`, `product_code`, `product_name`, `category`, `is_active`, `created_at`, `gst_percent`, `hsn_code`) VALUES
(4, 'PRD004', 'chicken masala', NULL, 1, '2026-11-24 10:02:16', 5.00, NULL),
(5, 'PRD005', 'sambar masala', NULL, 1, '2026-11-24 10:02:24', 5.00, NULL),
(6, 'PRD006', 'idly poti', NULL, 1, '2026-11-24 10:02:33', 5.00, NULL),
(7, 'PRD007', 'chicken 65 masala', NULL, 1, '2026-11-24 10:25:14', 5.00, NULL),
(8, 'PRD008', 'chicken', NULL, 1, '2026-11-25 09:45:05', 5.00, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `product_mrp`
--

CREATE TABLE `product_mrp` (
  `id` int(11) NOT NULL,
  `packing_rate_id` int(11) NOT NULL,
  `mrp` decimal(12,2) NOT NULL,
  `effective_from` date NOT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `product_mrp`
--

INSERT INTO `product_mrp` (`id`, `packing_rate_id`, `mrp`, `effective_from`, `created_by`, `created_at`) VALUES
(5, 5, 45.00, '2026-11-24', 2, '2026-11-24 11:30:47');

-- --------------------------------------------------------

--
-- Table structure for table `product_packing_rates`
--

CREATE TABLE `product_packing_rates` (
  `id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `sku_code` varchar(30) NOT NULL,
  `packing_size_label` varchar(20) NOT NULL,
  `weight_grams` decimal(10,2) NOT NULL,
  `mrp` decimal(10,2) NOT NULL,
  `bag_rate` decimal(10,2) NOT NULL,
  `production_rate` decimal(10,2) NOT NULL DEFAULT 0.00,
  `bag_material_cost` decimal(10,4) NOT NULL DEFAULT 0.0000,
  `price_per_kg` decimal(10,2) GENERATED ALWAYS AS (round(`mrp` * 1000 / `weight_grams`,2)) STORED,
  `is_active` tinyint(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `product_packing_rates`
--

INSERT INTO `product_packing_rates` (`id`, `product_id`, `sku_code`, `packing_size_label`, `weight_grams`, `mrp`, `bag_rate`, `production_rate`, `bag_material_cost`, `is_active`) VALUES
(5, 7, 'PRD007-45G', '45 GM', 45.00, 45.00, 0.00, 0.00, 0.0000, 1);

-- --------------------------------------------------------

--
-- Table structure for table `product_rate_history`
--

CREATE TABLE `product_rate_history` (
  `id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `old_mrp` decimal(10,2) DEFAULT NULL,
  `new_mrp` decimal(10,2) DEFAULT NULL,
  `old_bag_rate` decimal(10,2) DEFAULT NULL,
  `new_bag_rate` decimal(10,2) DEFAULT NULL,
  `old_production_rate` decimal(10,2) DEFAULT NULL,
  `new_production_rate` decimal(10,2) DEFAULT NULL,
  `effective_from` date NOT NULL,
  `changed_by` int(10) UNSIGNED NOT NULL,
  `changed_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `purchase_order_details`
--

CREATE TABLE `purchase_order_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `po_id` int(10) UNSIGNED NOT NULL,
  `indent_detail_id` int(10) UNSIGNED DEFAULT NULL,
  `quotation_detail_id` int(10) UNSIGNED DEFAULT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `category_id` int(10) UNSIGNED DEFAULT NULL,
  `material_description` varchar(255) NOT NULL,
  `ordered_qty` decimal(14,3) NOT NULL,
  `unit` varchar(20) DEFAULT NULL,
  `rate` decimal(12,2) NOT NULL,
  `gross_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `discount_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `discount_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gst_amount` decimal(14,2) NOT NULL,
  `line_total` decimal(14,2) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `purchase_order_master`
--

CREATE TABLE `purchase_order_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `po_number` varchar(25) NOT NULL,
  `po_date` date NOT NULL,
  `account_type` varchar(50) DEFAULT NULL,
  `subject` varchar(255) DEFAULT NULL,
  `po_type` varchar(50) DEFAULT NULL,
  `purchase_type` varchar(50) DEFAULT NULL,
  `advance_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `indent_id` int(10) UNSIGNED NOT NULL,
  `quotation_id` int(10) UNSIGNED DEFAULT NULL,
  `vendor_id` int(10) UNSIGNED NOT NULL,
  `delivery_date` date DEFAULT NULL,
  `payment_terms` varchar(100) DEFAULT NULL,
  `payment_days` int(10) UNSIGNED DEFAULT NULL,
  `standard_terms` text DEFAULT NULL,
  `additional_terms` text DEFAULT NULL,
  `delivery_address` text DEFAULT NULL,
  `sub_total` decimal(14,2) NOT NULL,
  `gst_total` decimal(14,2) NOT NULL,
  `additional_charges` decimal(12,2) NOT NULL DEFAULT 0.00,
  `freight_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(14,2) NOT NULL,
  `status` enum('DRAFT','PENDING_APPROVAL','APPROVED','ISSUED','PARTIALLY_RECEIVED','COMPLETED','CLOSED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING_APPROVAL',
  `notes` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `approved_by` int(10) UNSIGNED DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `approval_remarks` varchar(255) DEFAULT NULL,
  `emailed_at` datetime DEFAULT NULL,
  `email_status` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `quotation_details`
--

CREATE TABLE `quotation_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `quotation_id` int(10) UNSIGNED NOT NULL,
  `indent_detail_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `material_description` varchar(255) NOT NULL,
  `unit` varchar(20) DEFAULT NULL,
  `required_qty` decimal(14,3) NOT NULL DEFAULT 0.000,
  `quantity` decimal(14,3) NOT NULL,
  `rate` decimal(12,2) NOT NULL,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `line_amount` decimal(14,2) NOT NULL,
  `disc_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `disc_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_amount` decimal(14,2) NOT NULL,
  `line_total` decimal(14,2) NOT NULL,
  `remark` varchar(255) DEFAULT NULL,
  `is_best_price` tinyint(1) NOT NULL DEFAULT 0,
  `is_chosen` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `quotation_master`
--

CREATE TABLE `quotation_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `quotation_no` varchar(25) NOT NULL,
  `indent_id` int(10) UNSIGNED NOT NULL,
  `vendor_id` int(10) UNSIGNED NOT NULL,
  `quotation_date` date NOT NULL,
  `vendor_ref_no` varchar(50) DEFAULT NULL,
  `valid_until` date DEFAULT NULL,
  `delivery_period` varchar(100) DEFAULT NULL,
  `delivery_days` smallint(5) UNSIGNED DEFAULT NULL,
  `payment_terms` varchar(100) DEFAULT NULL,
  `additional_charges` decimal(12,2) NOT NULL DEFAULT 0.00,
  `charges_note` varchar(150) DEFAULT NULL,
  `sub_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `is_best_vendor` tinyint(1) NOT NULL DEFAULT 0,
  `pdf_path` varchar(255) DEFAULT NULL,
  `status` enum('SUBMITTED','APPROVED','REJECTED','PO_CREATED','CANCELLED') NOT NULL DEFAULT 'SUBMITTED',
  `approved_by` int(10) UNSIGNED DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `approval_remarks` varchar(255) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `emailed_at` datetime DEFAULT NULL,
  `email_status` varchar(255) DEFAULT NULL,
  `revision` smallint(5) UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `quotation_revisions`
--

CREATE TABLE `quotation_revisions` (
  `id` int(10) UNSIGNED NOT NULL,
  `quotation_id` int(10) UNSIGNED NOT NULL,
  `revision` smallint(5) UNSIGNED NOT NULL DEFAULT 1,
  `action` varchar(20) NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `snapshot` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`snapshot`)),
  `decided_by` int(10) UNSIGNED DEFAULT NULL,
  `decided_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `recipe_details`
--

CREATE TABLE `recipe_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `recipe_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL,
  `quantity_kg` decimal(12,3) NOT NULL,
  `percentage` decimal(6,3) DEFAULT NULL,
  `needs_filtering` tinyint(1) NOT NULL DEFAULT 0,
  `process_type` enum('FILTER_ONLY','FILTER_ROAST','ROAST_ONLY') NOT NULL DEFAULT 'ROAST_ONLY',
  `roast_type` varchar(20) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `recipe_details`
--

INSERT INTO `recipe_details` (`id`, `recipe_id`, `material_id`, `quantity_kg`, `percentage`, `needs_filtering`, `process_type`, `roast_type`) VALUES
(27, 13, 10, 0.000, 0.000, 1, 'FILTER_ROAST', NULL),
(28, 13, 8, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(29, 14, 9, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(30, 14, 10, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(31, 15, 8, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(32, 15, 9, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(33, 16, 10, 0.000, 0.000, 1, 'FILTER_ROAST', NULL),
(34, 16, 9, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(35, 16, 24, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(36, 17, 24, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(37, 17, 9, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(38, 17, 11, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(39, 18, 24, 0.000, 0.000, 1, 'FILTER_ROAST', NULL),
(40, 18, 9, 0.000, 0.000, 0, 'ROAST_ONLY', NULL),
(41, 18, 11, 0.000, 0.000, 0, 'ROAST_ONLY', NULL);

-- --------------------------------------------------------

--
-- Table structure for table `recipe_master`
--

CREATE TABLE `recipe_master` (
  `id` int(10) UNSIGNED NOT NULL,
  `recipe_no` varchar(25) NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `version_no` smallint(6) NOT NULL DEFAULT 1,
  `base_quantity_kg` decimal(12,3) NOT NULL,
  `default_filter_stages` tinyint(3) UNSIGNED NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `recipe_master`
--

INSERT INTO `recipe_master` (`id`, `recipe_no`, `product_id`, `version_no`, `base_quantity_kg`, `default_filter_stages`, `is_active`, `created_by`, `created_at`, `remarks`) VALUES
(13, 'RCP-2026-0004', 4, 1, 0.000, 0, 1, 2, '2026-11-24 10:02:16', NULL),
(14, 'RCP-2026-0005', 5, 1, 0.000, 0, 1, 2, '2026-11-24 10:02:24', NULL),
(15, 'RCP-2026-0006', 6, 1, 0.000, 0, 1, 2, '2026-11-24 10:02:34', NULL),
(16, 'RCP-2026-0007', 7, 1, 0.000, 0, 1, 2, '2026-11-24 10:25:15', NULL),
(17, 'RCP-2026-0008', 8, 1, 0.000, 0, 0, 2, '2026-11-25 09:45:05', NULL),
(18, 'RCP-2026-0008-V2', 8, 2, 0.000, 0, 1, 2, '2026-11-25 10:03:33', 'Filtering: clove ON');

-- --------------------------------------------------------

--
-- Table structure for table `roasting_details`
--

CREATE TABLE `roasting_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `material_id` int(10) UNSIGNED DEFAULT NULL,
  `roast_date` date NOT NULL,
  `machine_id` int(10) UNSIGNED NOT NULL,
  `code_no` varchar(30) DEFAULT NULL,
  `input_weight` decimal(12,3) NOT NULL,
  `output_weight` decimal(12,3) DEFAULT NULL,
  `temp_before` decimal(6,1) DEFAULT NULL,
  `std_temp` decimal(6,1) DEFAULT NULL,
  `temp_after` decimal(6,1) DEFAULT NULL,
  `start_time` datetime NOT NULL,
  `end_time` datetime DEFAULT NULL,
  `running_hours` decimal(6,2) DEFAULT NULL,
  `wastage_weight` decimal(12,3) DEFAULT NULL,
  `loss_percent` decimal(6,2) DEFAULT NULL,
  `operator_id` int(10) UNSIGNED NOT NULL,
  `incharge_id` int(10) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('IN_PROGRESS','COMPLETED','REJECTED') NOT NULL DEFAULT 'IN_PROGRESS'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `roasting_details`
--

INSERT INTO `roasting_details` (`id`, `batch_id`, `material_id`, `roast_date`, `machine_id`, `code_no`, `input_weight`, `output_weight`, `temp_before`, `std_temp`, `temp_after`, `start_time`, `end_time`, `running_hours`, `wastage_weight`, `loss_percent`, `operator_id`, `incharge_id`, `remarks`, `status`) VALUES
(1, 1, 10, '2026-11-24', 4, 'RCP-2026-0007', 99.000, 98.000, NULL, NULL, NULL, '2026-11-24 16:18:00', '2026-11-24 16:21:20', 0.06, 1.000, 1.01, 2, NULL, 'ggg', 'COMPLETED');

-- --------------------------------------------------------

--
-- Table structure for table `roles`
--

CREATE TABLE `roles` (
  `id` tinyint(3) UNSIGNED NOT NULL,
  `role_name` varchar(50) NOT NULL,
  `description` varchar(200) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `roles`
--

INSERT INTO `roles` (`id`, `role_name`, `description`) VALUES
(1, 'Admin', NULL),
(2, 'Purchase Department', NULL),
(3, 'Store Incharge', NULL),
(4, 'Production Incharge', NULL),
(5, 'Batching Operator', NULL),
(6, 'Roasting Operator', NULL),
(7, 'Grinding Operator', NULL),
(8, 'Blending Operator', NULL),
(9, 'Packing Operator', NULL),
(10, 'Super Admin', 'Owner. Creates Admin accounts. Full access.'),
(11, 'User', 'Generic factory staff created by an Admin.'),
(14, 'Sales Department', 'Customers, sales orders, invoices and receipts');

-- --------------------------------------------------------

--
-- Table structure for table `role_permissions`
--

CREATE TABLE `role_permissions` (
  `id` int(10) UNSIGNED NOT NULL,
  `role_id` tinyint(3) UNSIGNED NOT NULL,
  `module` varchar(50) NOT NULL,
  `can_view` tinyint(1) NOT NULL DEFAULT 0,
  `can_create` tinyint(1) NOT NULL DEFAULT 0,
  `can_edit` tinyint(1) NOT NULL DEFAULT 0,
  `can_delete` tinyint(1) NOT NULL DEFAULT 0,
  `can_approve` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `role_permissions`
--

INSERT INTO `role_permissions` (`id`, `role_id`, `module`, `can_view`, `can_create`, `can_edit`, `can_delete`, `can_approve`) VALUES
(1, 11, 'dashboard', 1, 0, 0, 0, 0),
(2, 5, 'batching', 1, 1, 1, 0, 0),
(3, 5, 'material', 1, 0, 0, 0, 0),
(4, 5, 'product', 1, 0, 0, 0, 0),
(5, 5, 'recipe', 1, 0, 0, 0, 0),
(6, 8, 'blending', 1, 1, 1, 0, 0),
(7, 8, 'recipe', 1, 0, 0, 0, 0),
(8, 8, 'machine', 1, 0, 0, 0, 0),
(9, 7, 'grinding', 1, 1, 1, 0, 0),
(10, 7, 'machine', 1, 0, 0, 0, 0),
(11, 9, 'packing', 1, 1, 1, 0, 0),
(12, 9, 'product', 1, 0, 0, 0, 0),
(13, 9, 'machine', 1, 0, 0, 0, 0),
(14, 4, 'material', 1, 0, 0, 0, 0),
(15, 4, 'product', 1, 0, 0, 0, 0),
(16, 4, 'batching', 1, 1, 1, 0, 1),
(17, 4, 'roasting', 1, 0, 1, 0, 0),
(18, 4, 'grinding', 1, 0, 1, 0, 0),
(19, 4, 'blending', 1, 1, 1, 0, 0),
(20, 4, 'recipe', 1, 0, 0, 0, 0),
(21, 4, 'machine', 1, 0, 1, 0, 0),
(22, 4, 'packing', 1, 0, 1, 0, 0),
(23, 4, 'finished_goods', 1, 1, 1, 0, 0),
(24, 4, 'reports', 1, 0, 0, 0, 0),
(25, 4, 'dashboard', 1, 0, 0, 0, 0),
(26, 2, 'material', 1, 0, 0, 0, 0),
(27, 2, 'vendor', 1, 1, 1, 0, 0),
(28, 2, 'indent', 1, 1, 1, 0, 0),
(29, 2, 'quotation', 1, 1, 1, 0, 1),
(30, 2, 'purchase_order', 1, 1, 1, 0, 0),
(31, 2, 'dashboard', 1, 0, 0, 0, 0),
(32, 6, 'roasting', 1, 1, 1, 0, 0),
(33, 6, 'machine', 1, 0, 0, 0, 0),
(34, 3, 'material', 1, 0, 0, 0, 0),
(35, 3, 'stock', 1, 1, 1, 0, 0),
(36, 3, 'indent', 1, 1, 0, 0, 0),
(37, 3, 'purchase_order', 1, 0, 0, 0, 0),
(38, 3, 'finished_goods', 1, 0, 0, 0, 0),
(39, 3, 'reports', 1, 0, 0, 0, 0),
(40, 3, 'dashboard', 1, 0, 0, 0, 0),
(41, 5, 'gram', 1, 0, 0, 0, 0),
(42, 9, 'gram', 1, 0, 0, 0, 0),
(43, 4, 'gram', 1, 0, 0, 0, 0),
(44, 4, 'filtering', 1, 1, 1, 0, 1),
(45, 5, 'filtering', 1, 1, 1, 0, 0),
(46, 6, 'filtering', 1, 0, 0, 0, 0),
(47, 11, 'batching', 1, 1, 1, 0, 0),
(48, 11, 'filtering', 1, 1, 1, 0, 0),
(49, 11, 'roasting', 1, 1, 1, 0, 0),
(50, 11, 'grinding', 1, 1, 1, 0, 0),
(51, 11, 'blending', 1, 1, 1, 0, 0),
(52, 11, 'packing', 1, 1, 1, 0, 0),
(53, 11, 'material', 1, 0, 0, 0, 0),
(54, 11, 'product', 1, 0, 0, 0, 0),
(55, 11, 'recipe', 1, 0, 0, 0, 0),
(56, 11, 'machine', 1, 0, 0, 0, 0),
(57, 11, 'gram', 1, 0, 0, 0, 0),
(58, 11, 'mesh', 1, 0, 0, 0, 0),
(62, 11, 'stock', 1, 0, 0, 0, 0),
(63, 11, 'finished_goods', 1, 0, 0, 0, 0),
(64, 11, 'reports', 1, 0, 0, 0, 0),
(66, 2, 'grn', 1, 0, 0, 0, 0),
(67, 2, 'vendor_payment', 1, 1, 1, 0, 0),
(68, 3, 'grn', 1, 1, 1, 0, 0),
(87, 14, 'customer', 1, 1, 1, 0, 0),
(88, 14, 'sales_order', 1, 1, 1, 0, 1),
(89, 14, 'sales_invoice', 1, 1, 1, 0, 0),
(90, 14, 'customer_receipt', 1, 1, 1, 0, 0),
(91, 14, 'production_request', 1, 1, 0, 0, 0),
(92, 14, 'finished_goods', 1, 0, 0, 0, 0),
(93, 4, 'production_request', 1, 1, 1, 0, 0),
(94, 4, 'sales_order', 1, 0, 0, 0, 0),
(95, 2, 'production_request', 1, 0, 0, 0, 0),
(177, 14, 'sales_return', 1, 1, 1, 0, 0),
(178, 14, 'sales_dispatch', 1, 1, 1, 0, 0);

-- --------------------------------------------------------

--
-- Table structure for table `sales_credit_notes`
--

CREATE TABLE `sales_credit_notes` (
  `id` int(10) UNSIGNED NOT NULL,
  `credit_note_no` varchar(25) NOT NULL,
  `cn_date` date NOT NULL,
  `invoice_id` int(10) UNSIGNED NOT NULL,
  `customer_id` int(10) UNSIGNED NOT NULL,
  `tax_type` enum('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
  `resolution` enum('REFUND','REPLACEMENT','CREDIT') NOT NULL,
  `settlement_status` enum('PENDING','COMPLETED') NOT NULL DEFAULT 'PENDING',
  `settled_at` datetime DEFAULT NULL,
  `sub_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `cgst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `sgst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `igst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `round_off` decimal(8,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `cost_value` decimal(14,2) NOT NULL DEFAULT 0.00,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_credit_note_details`
--

CREATE TABLE `sales_credit_note_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `credit_note_id` int(10) UNSIGNED NOT NULL,
  `invoice_detail_id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `quantity` int(10) UNSIGNED NOT NULL,
  `rate` decimal(12,2) NOT NULL,
  `disc_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `taxable_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `line_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `item_condition` enum('RESALEABLE','DAMAGED') NOT NULL DEFAULT 'RESALEABLE',
  `reason` varchar(150) NOT NULL,
  `unit_cost` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `cost_value` decimal(14,2) NOT NULL DEFAULT 0.00
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_credit_note_picks`
--

CREATE TABLE `sales_credit_note_picks` (
  `id` int(10) UNSIGNED NOT NULL,
  `credit_note_detail_id` int(10) UNSIGNED NOT NULL,
  `fg_stock_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `quantity` int(10) UNSIGNED NOT NULL,
  `unit_cost` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `kind` enum('RESTOCK','REPLACE') NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_dispatches`
--

CREATE TABLE `sales_dispatches` (
  `id` int(10) UNSIGNED NOT NULL,
  `dispatch_no` varchar(25) NOT NULL,
  `dispatch_date` date NOT NULL,
  `invoice_id` int(10) UNSIGNED NOT NULL,
  `customer_id` int(10) UNSIGNED NOT NULL,
  `transport_mode` enum('OWN_VEHICLE','TRANSPORT','COURIER','CUSTOMER_PICKUP') NOT NULL DEFAULT 'OWN_VEHICLE',
  `vehicle_no` varchar(20) DEFAULT NULL,
  `driver_name` varchar(100) DEFAULT NULL,
  `driver_mobile` varchar(15) DEFAULT NULL,
  `lr_no` varchar(50) DEFAULT NULL,
  `delivery_address` varchar(500) DEFAULT NULL,
  `total_qty` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `status` enum('DISPATCHED','DELIVERED','CANCELLED') NOT NULL DEFAULT 'DISPATCHED',
  `delivered_at` datetime DEFAULT NULL,
  `received_by` varchar(100) DEFAULT NULL,
  `receipt_id` int(10) UNSIGNED DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_dispatch_details`
--

CREATE TABLE `sales_dispatch_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `dispatch_id` int(10) UNSIGNED NOT NULL,
  `invoice_detail_id` int(10) UNSIGNED NOT NULL,
  `quantity` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_invoices`
--

CREATE TABLE `sales_invoices` (
  `id` int(10) UNSIGNED NOT NULL,
  `invoice_no` varchar(25) NOT NULL,
  `invoice_date` date NOT NULL,
  `order_id` int(10) UNSIGNED NOT NULL,
  `customer_id` int(10) UNSIGNED NOT NULL,
  `tax_type` enum('INTRA','INTER') NOT NULL DEFAULT 'INTRA',
  `sub_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `cgst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `sgst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `igst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `round_off` decimal(8,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `cost_value` decimal(14,2) NOT NULL DEFAULT 0.00,
  `due_date` date DEFAULT NULL,
  `vehicle_no` varchar(30) DEFAULT NULL,
  `transport` varchar(100) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_invoice_details`
--

CREATE TABLE `sales_invoice_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `invoice_id` int(10) UNSIGNED NOT NULL,
  `order_detail_id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `quantity` int(10) UNSIGNED NOT NULL,
  `rate` decimal(12,2) NOT NULL,
  `disc_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gross_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `discount_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `taxable_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `line_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `unit_cost` decimal(14,4) NOT NULL DEFAULT 0.0000,
  `cost_value` decimal(14,2) NOT NULL DEFAULT 0.00
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_invoice_picks`
--

CREATE TABLE `sales_invoice_picks` (
  `id` int(10) UNSIGNED NOT NULL,
  `invoice_detail_id` int(10) UNSIGNED NOT NULL,
  `fg_stock_id` int(10) UNSIGNED NOT NULL,
  `batch_id` int(10) UNSIGNED DEFAULT NULL,
  `quantity` int(10) UNSIGNED NOT NULL,
  `unit_cost` decimal(14,4) NOT NULL DEFAULT 0.0000
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_orders`
--

CREATE TABLE `sales_orders` (
  `id` int(10) UNSIGNED NOT NULL,
  `order_no` varchar(25) NOT NULL,
  `order_date` date NOT NULL,
  `customer_id` int(10) UNSIGNED NOT NULL,
  `customer_ref` varchar(60) DEFAULT NULL,
  `delivery_date` date DEFAULT NULL,
  `delivery_address` varchar(255) DEFAULT NULL,
  `status` enum('PENDING','ACCEPTED','PARTIALLY_DELIVERED','DELIVERED','CLOSED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  `sub_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `remarks` varchar(255) DEFAULT NULL,
  `decision_remarks` varchar(255) DEFAULT NULL,
  `decided_by` int(10) UNSIGNED DEFAULT NULL,
  `decided_at` datetime DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancel_reason` varchar(255) DEFAULT NULL,
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `sales_order_details`
--

CREATE TABLE `sales_order_details` (
  `id` int(10) UNSIGNED NOT NULL,
  `order_id` int(10) UNSIGNED NOT NULL,
  `product_id` int(10) UNSIGNED NOT NULL,
  `packing_rate_id` int(10) UNSIGNED NOT NULL,
  `quantity` int(10) UNSIGNED NOT NULL,
  `rate` decimal(12,2) NOT NULL,
  `disc_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gst_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `gross_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `discount_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `taxable_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `gst_amount` decimal(14,2) NOT NULL DEFAULT 0.00,
  `line_total` decimal(14,2) NOT NULL DEFAULT 0.00,
  `remarks` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(10) UNSIGNED NOT NULL,
  `full_name` varchar(100) NOT NULL,
  `username` varchar(50) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `mobile` varchar(15) DEFAULT NULL,
  `email` varchar(100) DEFAULT NULL,
  `role_id` tinyint(3) UNSIGNED NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by` int(10) UNSIGNED DEFAULT NULL,
  `last_login_at` datetime DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `custom_access` tinyint(1) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `full_name`, `username`, `password_hash`, `mobile`, `email`, `role_id`, `is_active`, `created_by`, `last_login_at`, `created_at`, `custom_access`) VALUES
(1, 'System Admin', 'admin', '$2a$10$81Ab8ZWa5Hy63zm/V7pMB.XxsYhmCA6ydBt1yKe16XFYsl2R0Fb2q', NULL, NULL, 1, 1, NULL, '2026-12-03 14:50:57', '2026-11-11 06:11:23', 0),
(2, 'Super Admin', 'superadmin', '12', NULL, NULL, 10, 1, NULL, '2026-12-04 15:39:55', '2026-11-11 06:11:31', 0),
(8, 'user', 'user', '$2a$10$pB22mO.B5gIFq4H/OXGruOwv9euI1oU1O18Wb3WxGQf7JXisI.YFW', NULL, NULL, 11, 1, 1, '2026-12-03 11:35:17', '2026-11-13 03:28:12', 0),
(13, 'user1', 'user1', '$2b$10$Lzt7Z25dYBvFvsKUQZ3Ji.07UzNIbrRgJJRZ0moEZPxRpfe4iisNW', NULL, NULL, 11, 1, 1, '2026-11-24 13:07:36', '2026-11-13 03:28:12', 0),
(15, 'buna', 'buna', '$2a$10$MVtjnRptDakqvilfuxJcaOVSCoccpMnLpp6wTNyFf.rM8elzKU7Ha', '8778488031', 'buna@gmail.com', 11, 1, 2, '2026-11-30 11:52:31', '2026-11-30 06:20:43', 1);

-- --------------------------------------------------------

--
-- Table structure for table `user_modules`
--

CREATE TABLE `user_modules` (
  `user_id` int(11) NOT NULL,
  `module` varchar(50) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `user_permissions`
--

CREATE TABLE `user_permissions` (
  `user_id` int(10) UNSIGNED NOT NULL,
  `module` varchar(50) NOT NULL,
  `can_view` tinyint(1) NOT NULL DEFAULT 0,
  `can_create` tinyint(1) NOT NULL DEFAULT 0,
  `can_edit` tinyint(1) NOT NULL DEFAULT 0,
  `can_delete` tinyint(1) NOT NULL DEFAULT 0,
  `can_approve` tinyint(1) NOT NULL DEFAULT 0,
  `updated_by` int(10) UNSIGNED DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `user_permissions`
--

INSERT INTO `user_permissions` (`user_id`, `module`, `can_view`, `can_create`, `can_edit`, `can_delete`, `can_approve`, `updated_by`, `updated_at`) VALUES
(15, 'batching', 1, 1, 1, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'blending', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'filtering', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'finished_goods', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'gram', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'grinding', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'indent', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'machine', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'material', 1, 1, 1, 1, 0, 2, '2026-12-02 03:45:46'),
(15, 'mesh', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'packing', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'product', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'recipe', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'roasting', 1, 1, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'stock', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46'),
(15, 'weighing_review', 1, 0, 0, 0, 0, 2, '2026-12-02 03:45:46');

-- --------------------------------------------------------

--
-- Table structure for table `user_presence`
--

CREATE TABLE `user_presence` (
  `user_id` int(10) UNSIGNED NOT NULL,
  `last_seen` datetime NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `user_presence`
--

INSERT INTO `user_presence` (`user_id`, `last_seen`) VALUES
(1, '2026-12-03 14:54:28'),
(2, '2026-12-04 16:04:35'),
(8, '2026-12-03 11:35:17'),
(13, '2026-11-24 15:03:44'),
(15, '2026-11-30 14:50:52');

-- --------------------------------------------------------

--
-- Table structure for table `vendors`
--

CREATE TABLE `vendors` (
  `id` int(10) UNSIGNED NOT NULL,
  `vendor_code` varchar(20) NOT NULL,
  `vendor_name` varchar(150) NOT NULL,
  `ref_no` varchar(30) DEFAULT NULL,
  `account_name` varchar(150) DEFAULT NULL,
  `opening_balance` decimal(14,2) NOT NULL DEFAULT 0.00,
  `account_group` varchar(100) DEFAULT NULL,
  `contact_person` varchar(100) DEFAULT NULL,
  `md_name` varchar(100) DEFAULT NULL,
  `mobile` varchar(15) DEFAULT NULL,
  `landline` varchar(20) DEFAULT NULL,
  `sms` varchar(15) DEFAULT NULL,
  `email` varchar(100) DEFAULT NULL,
  `address` text DEFAULT NULL,
  `place` varchar(100) DEFAULT NULL,
  `street` varchar(150) DEFAULT NULL,
  `city` varchar(80) DEFAULT NULL,
  `state` varchar(80) DEFAULT NULL,
  `district` varchar(100) DEFAULT NULL,
  `pin_code` varchar(10) DEFAULT NULL,
  `gst_number` varchar(15) DEFAULT NULL,
  `pan_no` varchar(10) DEFAULT NULL,
  `bank_name` varchar(100) DEFAULT NULL,
  `bank_branch` varchar(100) DEFAULT NULL,
  `bank_account_no` varchar(30) DEFAULT NULL,
  `ifsc_code` varchar(11) DEFAULT NULL,
  `payment_terms` varchar(100) DEFAULT NULL,
  `status` enum('ACTIVE','INACTIVE','BLOCKED') NOT NULL DEFAULT 'ACTIVE',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `vendors`
--

INSERT INTO `vendors` (`id`, `vendor_code`, `vendor_name`, `ref_no`, `account_name`, `opening_balance`, `account_group`, `contact_person`, `md_name`, `mobile`, `landline`, `sms`, `email`, `address`, `place`, `street`, `city`, `state`, `district`, `pin_code`, `gst_number`, `pan_no`, `bank_name`, `bank_branch`, `bank_account_no`, `ifsc_code`, `payment_terms`, `status`, `created_at`) VALUES
(1, 'VEN-001', 'test', NULL, NULL, 0.00, NULL, NULL, NULL, '8888888888', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'ACTIVE', '2026-11-19 09:47:05');

-- --------------------------------------------------------

--
-- Table structure for table `vendor_materials`
--

CREATE TABLE `vendor_materials` (
  `vendor_id` int(10) UNSIGNED NOT NULL,
  `material_id` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `vendor_payments`
--

CREATE TABLE `vendor_payments` (
  `id` int(10) UNSIGNED NOT NULL,
  `payment_no` varchar(25) NOT NULL,
  `payment_date` date NOT NULL,
  `vendor_id` int(10) UNSIGNED NOT NULL,
  `po_id` int(10) UNSIGNED NOT NULL,
  `payment_type` enum('ADVANCE','PARTIAL','FINAL') NOT NULL,
  `amount` decimal(14,2) NOT NULL,
  `payment_mode` enum('CASH','BANK_TRANSFER','CHEQUE','UPI','OTHER') NOT NULL,
  `paid_from` varchar(100) DEFAULT NULL,
  `reference_no` varchar(60) DEFAULT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `status` enum('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
  `cancel_reason` varchar(255) DEFAULT NULL,
  `created_by` int(10) UNSIGNED NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `cancelled_by` int(10) UNSIGNED DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Stand-in structure for view `v_material_card`
-- (See below for the actual view)
--
CREATE TABLE `v_material_card` (
`material_id` int(10) unsigned
,`material_name` varchar(150)
,`place` varchar(100)
,`s_no` bigint(21)
,`date` date
,`code` varchar(20)
,`purpose` varchar(255)
,`issue` decimal(14,3)
,`received` decimal(14,3)
,`balance` decimal(14,3)
,`sign` varchar(100)
);

-- --------------------------------------------------------

--
-- Table structure for table `weighing_records`
--

CREATE TABLE `weighing_records` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `packing_id` int(10) UNSIGNED NOT NULL,
  `weighing_machine_id` int(10) UNSIGNED DEFAULT NULL,
  `reading_time` datetime NOT NULL,
  `target_weight` decimal(10,2) NOT NULL,
  `actual_weight` decimal(10,2) NOT NULL,
  `deviation` decimal(10,2) GENERATED ALWAYS AS (`actual_weight` - `target_weight`) STORED,
  `source` enum('MANUAL','DEVICE') NOT NULL DEFAULT 'MANUAL',
  `entered_by` int(10) UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Structure for view `v_material_card`
--
DROP TABLE IF EXISTS `v_material_card`;

CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`localhost` SQL SECURITY DEFINER VIEW `v_material_card`  AS SELECT `t`.`material_id` AS `material_id`, `m`.`material_name` AS `material_name`, `m`.`place` AS `place`, row_number() over ( partition by `t`.`material_id` order by `t`.`txn_date`,`t`.`id`) AS `s_no`, `t`.`txn_date` AS `date`, `m`.`material_code` AS `code`, `t`.`purpose` AS `purpose`, `t`.`despatch_qty` AS `issue`, `t`.`inward_qty` AS `received`, `t`.`closing_stock` AS `balance`, `u`.`full_name` AS `sign` FROM ((`material_stock_transactions` `t` join `materials` `m` on(`m`.`id` = `t`.`material_id`)) join `users` `u` on(`u`.`id` = `t`.`entered_by`)) ;

--
-- Indexes for dumped tables
--

--
-- Indexes for table `audit_logs`
--
ALTER TABLE `audit_logs`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_audit_table` (`table_name`,`record_id`),
  ADD KEY `idx_audit_user` (`user_id`,`created_at`);

--
-- Indexes for table `batching_details`
--
ALTER TABLE `batching_details`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_batching_batch_material` (`batch_id`,`material_id`),
  ADD KEY `material_id` (`material_id`),
  ADD KEY `weighing_machine_id` (`weighing_machine_id`),
  ADD KEY `stock_txn_id` (`stock_txn_id`),
  ADD KEY `done_by` (`done_by`),
  ADD KEY `checked_by` (`checked_by`),
  ADD KEY `idx_batching_batch` (`batch_id`);

--
-- Indexes for table `batching_detail_bags`
--
ALTER TABLE `batching_detail_bags`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_bdb_detail` (`batching_detail_id`);

--
-- Indexes for table `batch_master`
--
ALTER TABLE `batch_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `batch_no` (`batch_no`),
  ADD UNIQUE KEY `uq_batch_active_lock` (`active_lock`),
  ADD KEY `product_id` (`product_id`),
  ADD KEY `recipe_id` (`recipe_id`),
  ADD KEY `created_by` (`created_by`),
  ADD KEY `idx_batch_date` (`production_date`,`current_stage`),
  ADD KEY `idx_batch_weighing_machine` (`weighing_machine_id`,`status`);

--
-- Indexes for table `batch_roast_groups`
--
ALTER TABLE `batch_roast_groups`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_brg_batch` (`batch_id`);

--
-- Indexes for table `batch_roast_group_members`
--
ALTER TABLE `batch_roast_group_members`
  ADD PRIMARY KEY (`group_id`,`material_id`),
  ADD UNIQUE KEY `uq_brgm_batch_material` (`batch_id`,`material_id`);

--
-- Indexes for table `batch_weight_images`
--
ALTER TABLE `batch_weight_images`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_bwi_batch_material` (`batch_id`,`material_id`),
  ADD KEY `idx_bwi_detail` (`batching_detail_id`),
  ADD KEY `idx_bwi_sha` (`image_sha256`),
  ADD KEY `fk_bwi_machine` (`machine_id`);

--
-- Indexes for table `blending_details`
--
ALTER TABLE `blending_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `batch_id` (`batch_id`),
  ADD KEY `recipe_id` (`recipe_id`),
  ADD KEY `machine_id` (`machine_id`),
  ADD KEY `operator_id` (`operator_id`);

--
-- Indexes for table `blending_ingredients`
--
ALTER TABLE `blending_ingredients`
  ADD PRIMARY KEY (`id`),
  ADD KEY `blending_id` (`blending_id`),
  ADD KEY `material_id` (`material_id`),
  ADD KEY `stock_txn_id` (`stock_txn_id`),
  ADD KEY `done_by` (`done_by`),
  ADD KEY `checked_by` (`checked_by`);

--
-- Indexes for table `blending_sessions`
--
ALTER TABLE `blending_sessions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_bs_batch` (`batch_id`,`status`),
  ADD KEY `idx_bs_machine` (`machine_id`,`status`);

--
-- Indexes for table `customers`
--
ALTER TABLE `customers`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_customer_code` (`customer_code`),
  ADD KEY `idx_customer_name` (`customer_name`),
  ADD KEY `fk_customer_user` (`created_by`);

--
-- Indexes for table `customer_receipts`
--
ALTER TABLE `customer_receipts`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_rct_no` (`receipt_no`),
  ADD KEY `idx_rct_customer` (`customer_id`,`status`),
  ADD KEY `idx_rct_invoice` (`invoice_id`,`status`),
  ADD KEY `idx_rct_date` (`receipt_date`),
  ADD KEY `fk_rct_user` (`created_by`);

--
-- Indexes for table `device_tokens`
--
ALTER TABLE `device_tokens`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_device_token_hash` (`token_hash`),
  ADD KEY `idx_device_user` (`user_id`,`is_active`);

--
-- Indexes for table `document_sequences`
--
ALTER TABLE `document_sequences`
  ADD PRIMARY KEY (`series_code`);

--
-- Indexes for table `filtering_details`
--
ALTER TABLE `filtering_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `filtering_details_ibfk_2` (`done_by`),
  ADD KEY `filtering_details_ibfk_3` (`checked_by`),
  ADD KEY `idx_filtering_batch` (`batch_id`);

--
-- Indexes for table `filtering_materials`
--
ALTER TABLE `filtering_materials`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_filtering_material` (`filtering_id`,`material_id`),
  ADD KEY `idx_fm_material` (`material_id`);

--
-- Indexes for table `finished_goods_stock`
--
ALTER TABLE `finished_goods_stock`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_fg` (`batch_id`,`packing_rate_id`),
  ADD KEY `product_id` (`product_id`),
  ADD KEY `packing_rate_id` (`packing_rate_id`);

--
-- Indexes for table `finished_goods_transactions`
--
ALTER TABLE `finished_goods_transactions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `fg_stock_id` (`fg_stock_id`),
  ADD KEY `packing_id` (`packing_id`),
  ADD KEY `entered_by` (`entered_by`);

--
-- Indexes for table `grinding_details`
--
ALTER TABLE `grinding_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `batch_id` (`batch_id`),
  ADD KEY `operator_id` (`operator_id`),
  ADD KEY `idx_grind_machine` (`machine_id`,`input_time`);

--
-- Indexes for table `grn_details`
--
ALTER TABLE `grn_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_grnd_grn` (`grn_id`),
  ADD KEY `idx_grnd_po_det` (`po_detail_id`),
  ADD KEY `fk_grnd_material` (`material_id`);

--
-- Indexes for table `grn_master`
--
ALTER TABLE `grn_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_grn_no` (`grn_no`),
  ADD KEY `idx_grn_po` (`po_id`,`status`),
  ADD KEY `fk_grn_vendor` (`vendor_id`),
  ADD KEY `fk_grn_user` (`created_by`);

--
-- Indexes for table `indent_details`
--
ALTER TABLE `indent_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `indent_id` (`indent_id`),
  ADD KEY `material_id` (`material_id`),
  ADD KEY `preferred_vendor_id` (`preferred_vendor_id`),
  ADD KEY `fk_indent_det_category` (`category_id`),
  ADD KEY `fk_indent_det_machine` (`machine_id`);

--
-- Indexes for table `indent_master`
--
ALTER TABLE `indent_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `indent_no` (`indent_no`),
  ADD KEY `requested_by` (`requested_by`),
  ADD KEY `approved_by` (`approved_by`),
  ADD KEY `idx_indent_status` (`status`,`indent_date`);

--
-- Indexes for table `machine_counter_readings`
--
ALTER TABLE `machine_counter_readings`
  ADD PRIMARY KEY (`id`),
  ADD KEY `entered_by` (`entered_by`),
  ADD KEY `idx_mcr_machine` (`machine_id`,`reading_time`);

--
-- Indexes for table `machine_maintenance`
--
ALTER TABLE `machine_maintenance`
  ADD PRIMARY KEY (`id`),
  ADD KEY `machine_id` (`machine_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `machine_master`
--
ALTER TABLE `machine_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `machine_code` (`machine_code`),
  ADD UNIQUE KEY `qr_token` (`qr_token`),
  ADD KEY `operator_id` (`operator_id`),
  ADD KEY `idx_machine_type` (`machine_type`,`status`);

--
-- Indexes for table `machine_types`
--
ALTER TABLE `machine_types`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_machine_types_code` (`code`),
  ADD KEY `idx_machine_types_deleted` (`deleted_at`);

--
-- Indexes for table `machine_type_audit`
--
ALTER TABLE `machine_type_audit`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_mta_type_time` (`machine_type_id`,`performed_at`);

--
-- Indexes for table `materials`
--
ALTER TABLE `materials`
  ADD PRIMARY KEY (`id`),
  ADD KEY `category_id` (`category_id`),
  ADD KEY `created_by` (`created_by`),
  ADD KEY `idx_mat_name` (`material_name`);

--
-- Indexes for table `material_categories`
--
ALTER TABLE `material_categories`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `category_name` (`category_name`);

--
-- Indexes for table `material_specifications`
--
ALTER TABLE `material_specifications`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_matspec_material` (`material_id`);

--
-- Indexes for table `material_stock_transactions`
--
ALTER TABLE `material_stock_transactions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `vendor_id` (`vendor_id`),
  ADD KEY `po_id` (`po_id`),
  ADD KEY `entered_by` (`entered_by`),
  ADD KEY `idx_mst_mat_date` (`material_id`,`txn_date`,`id`),
  ADD KEY `idx_mst_date` (`txn_date`),
  ADD KEY `fk_stock_txn_indent` (`indent_id`),
  ADD KEY `idx_mst_vendor_ref` (`vendor_id`,`reference_no`);

--
-- Indexes for table `material_units`
--
ALTER TABLE `material_units`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_material_units_name` (`unit_name`);

--
-- Indexes for table `mesh_master`
--
ALTER TABLE `mesh_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `mesh_size` (`mesh_size`);

--
-- Indexes for table `notifications`
--
ALTER TABLE `notifications`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_notif_user_key` (`user_id`,`dedupe_key`),
  ADD KEY `idx_notif_user` (`user_id`,`is_read`,`id`),
  ADD KEY `idx_notif_process` (`process_type`,`process_id`);

--
-- Indexes for table `notification_settings`
--
ALTER TABLE `notification_settings`
  ADD PRIMARY KEY (`user_id`);

--
-- Indexes for table `packing_details`
--
ALTER TABLE `packing_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `product_id` (`product_id`),
  ADD KEY `packing_rate_id` (`packing_rate_id`),
  ADD KEY `machine_id` (`machine_id`),
  ADD KEY `operator_id` (`operator_id`),
  ADD KEY `idx_pack_date` (`packing_date`),
  ADD KEY `idx_pack_batch` (`batch_id`);

--
-- Indexes for table `pack_sizes`
--
ALTER TABLE `pack_sizes`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_pack_sizes_weight` (`weight_grams`);

--
-- Indexes for table `phone_channels`
--
ALTER TABLE `phone_channels`
  ADD PRIMARY KEY (`user_id`);

--
-- Indexes for table `phone_link_codes`
--
ALTER TABLE `phone_link_codes`
  ADD PRIMARY KEY (`code`),
  ADD KEY `idx_plc_user` (`user_id`);

--
-- Indexes for table `process_sessions`
--
ALTER TABLE `process_sessions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_ps_material` (`batch_id`,`material_id`,`process_type`,`live_key`),
  ADD UNIQUE KEY `uq_ps_machine` (`machine_id`,`run_key`),
  ADD KEY `idx_ps_batch` (`batch_id`,`process_type`),
  ADD KEY `idx_ps_status` (`process_type`,`status`),
  ADD KEY `idx_ps_machine` (`machine_id`),
  ADD KEY `idx_ps_group` (`group_id`);

--
-- Indexes for table `process_weight_photos`
--
ALTER TABLE `process_weight_photos`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_pwp_batch` (`batch_id`,`stage`),
  ADD KEY `idx_pwp_ref` (`ref_table`,`ref_id`),
  ADD KEY `idx_pwp_sha` (`image_sha256`),
  ADD KEY `fk_pwp_material` (`material_id`),
  ADD KEY `fk_pwp_uploader` (`uploaded_by`);

--
-- Indexes for table `production_requests`
--
ALTER TABLE `production_requests`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_prq_no` (`request_no`),
  ADD UNIQUE KEY `uq_prq_batch` (`batch_id`),
  ADD KEY `idx_prq_order` (`order_id`),
  ADD KEY `idx_prq_product` (`product_id`,`status`),
  ADD KEY `fk_prq_indent` (`indent_id`),
  ADD KEY `fk_prq_user` (`created_by`);

--
-- Indexes for table `production_request_batches`
--
ALTER TABLE `production_request_batches`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_prb_batch` (`batch_id`),
  ADD KEY `idx_prb_request` (`request_id`);

--
-- Indexes for table `production_request_indents`
--
ALTER TABLE `production_request_indents`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_pri_detail` (`indent_detail_id`),
  ADD KEY `idx_pri_request` (`request_id`,`material_id`),
  ADD KEY `idx_pri_indent` (`indent_id`);

--
-- Indexes for table `product_master`
--
ALTER TABLE `product_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `product_code` (`product_code`);

--
-- Indexes for table `product_mrp`
--
ALTER TABLE `product_mrp`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_product_mrp_pack_date` (`packing_rate_id`,`effective_from`),
  ADD KEY `ix_product_mrp_pack` (`packing_rate_id`);

--
-- Indexes for table `product_packing_rates`
--
ALTER TABLE `product_packing_rates`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `sku_code` (`sku_code`),
  ADD UNIQUE KEY `uq_product_size` (`product_id`,`weight_grams`);

--
-- Indexes for table `product_rate_history`
--
ALTER TABLE `product_rate_history`
  ADD PRIMARY KEY (`id`),
  ADD KEY `packing_rate_id` (`packing_rate_id`),
  ADD KEY `changed_by` (`changed_by`);

--
-- Indexes for table `purchase_order_details`
--
ALTER TABLE `purchase_order_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `po_id` (`po_id`),
  ADD KEY `material_id` (`material_id`),
  ADD KEY `fk_po_det_category` (`category_id`),
  ADD KEY `fk_po_det_indent_det` (`indent_detail_id`),
  ADD KEY `fk_po_det_quotation_det` (`quotation_detail_id`);

--
-- Indexes for table `purchase_order_master`
--
ALTER TABLE `purchase_order_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `po_number` (`po_number`),
  ADD KEY `indent_id` (`indent_id`),
  ADD KEY `vendor_id` (`vendor_id`),
  ADD KEY `created_by` (`created_by`),
  ADD KEY `idx_po_quotation` (`quotation_id`);

--
-- Indexes for table `quotation_details`
--
ALTER TABLE `quotation_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `quotation_id` (`quotation_id`),
  ADD KEY `indent_detail_id` (`indent_detail_id`),
  ADD KEY `material_id` (`material_id`);

--
-- Indexes for table `quotation_master`
--
ALTER TABLE `quotation_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `quotation_no` (`quotation_no`),
  ADD KEY `vendor_id` (`vendor_id`),
  ADD KEY `approved_by` (`approved_by`),
  ADD KEY `created_by` (`created_by`),
  ADD KEY `idx_quo_indent` (`indent_id`,`status`);

--
-- Indexes for table `quotation_revisions`
--
ALTER TABLE `quotation_revisions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_qrev_quotation` (`quotation_id`,`revision`),
  ADD KEY `fk_qrev_user` (`decided_by`);

--
-- Indexes for table `recipe_details`
--
ALTER TABLE `recipe_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `recipe_id` (`recipe_id`),
  ADD KEY `material_id` (`material_id`);

--
-- Indexes for table `recipe_master`
--
ALTER TABLE `recipe_master`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `recipe_no` (`recipe_no`),
  ADD UNIQUE KEY `uq_recipe_product_version` (`product_id`,`version_no`),
  ADD KEY `product_id` (`product_id`),
  ADD KEY `created_by` (`created_by`),
  ADD KEY `idx_recipe_product` (`product_id`,`is_active`);

--
-- Indexes for table `roasting_details`
--
ALTER TABLE `roasting_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `batch_id` (`batch_id`),
  ADD KEY `operator_id` (`operator_id`),
  ADD KEY `incharge_id` (`incharge_id`),
  ADD KEY `idx_roast_machine` (`machine_id`,`start_time`),
  ADD KEY `idx_roasting_batch_material` (`batch_id`,`material_id`);

--
-- Indexes for table `roles`
--
ALTER TABLE `roles`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `role_name` (`role_name`);

--
-- Indexes for table `role_permissions`
--
ALTER TABLE `role_permissions`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_role_module` (`role_id`,`module`);

--
-- Indexes for table `sales_credit_notes`
--
ALTER TABLE `sales_credit_notes`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_cn_no` (`credit_note_no`),
  ADD KEY `idx_cn_invoice` (`invoice_id`,`status`),
  ADD KEY `idx_cn_customer` (`customer_id`,`status`),
  ADD KEY `idx_cn_date` (`cn_date`,`status`),
  ADD KEY `fk_cn_user` (`created_by`);

--
-- Indexes for table `sales_credit_note_details`
--
ALTER TABLE `sales_credit_note_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_cnd_cn` (`credit_note_id`),
  ADD KEY `idx_cnd_invd` (`invoice_detail_id`),
  ADD KEY `fk_cnd_rate` (`packing_rate_id`);

--
-- Indexes for table `sales_credit_note_picks`
--
ALTER TABLE `sales_credit_note_picks`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_cnp_detail` (`credit_note_detail_id`),
  ADD KEY `fk_cnp_fg` (`fg_stock_id`);

--
-- Indexes for table `sales_dispatches`
--
ALTER TABLE `sales_dispatches`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_dc_no` (`dispatch_no`),
  ADD KEY `idx_dc_invoice` (`invoice_id`,`status`),
  ADD KEY `idx_dc_customer` (`customer_id`,`status`),
  ADD KEY `idx_dc_date` (`dispatch_date`),
  ADD KEY `fk_dc_receipt` (`receipt_id`),
  ADD KEY `fk_dc_user` (`created_by`);

--
-- Indexes for table `sales_dispatch_details`
--
ALTER TABLE `sales_dispatch_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_dcd_dispatch` (`dispatch_id`),
  ADD KEY `idx_dcd_invd` (`invoice_detail_id`);

--
-- Indexes for table `sales_invoices`
--
ALTER TABLE `sales_invoices`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_inv_no` (`invoice_no`),
  ADD KEY `idx_inv_order` (`order_id`,`status`),
  ADD KEY `idx_inv_customer` (`customer_id`,`status`),
  ADD KEY `idx_inv_date` (`invoice_date`,`status`),
  ADD KEY `fk_inv_user` (`created_by`);

--
-- Indexes for table `sales_invoice_details`
--
ALTER TABLE `sales_invoice_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_invd_invoice` (`invoice_id`),
  ADD KEY `idx_invd_order_det` (`order_detail_id`),
  ADD KEY `fk_invd_rate` (`packing_rate_id`);

--
-- Indexes for table `sales_invoice_picks`
--
ALTER TABLE `sales_invoice_picks`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_pick_detail` (`invoice_detail_id`),
  ADD KEY `fk_pick_fg` (`fg_stock_id`);

--
-- Indexes for table `sales_orders`
--
ALTER TABLE `sales_orders`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_so_no` (`order_no`),
  ADD KEY `idx_so_customer` (`customer_id`,`status`),
  ADD KEY `idx_so_date` (`order_date`),
  ADD KEY `fk_so_user` (`created_by`);

--
-- Indexes for table `sales_order_details`
--
ALTER TABLE `sales_order_details`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_sod_order` (`order_id`),
  ADD KEY `idx_sod_rate` (`packing_rate_id`),
  ADD KEY `fk_sod_product` (`product_id`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `username` (`username`),
  ADD KEY `role_id` (`role_id`),
  ADD KEY `idx_users_created_by` (`created_by`);

--
-- Indexes for table `user_modules`
--
ALTER TABLE `user_modules`
  ADD PRIMARY KEY (`user_id`,`module`);

--
-- Indexes for table `user_permissions`
--
ALTER TABLE `user_permissions`
  ADD PRIMARY KEY (`user_id`,`module`);

--
-- Indexes for table `user_presence`
--
ALTER TABLE `user_presence`
  ADD PRIMARY KEY (`user_id`);

--
-- Indexes for table `vendors`
--
ALTER TABLE `vendors`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `vendor_code` (`vendor_code`);

--
-- Indexes for table `vendor_materials`
--
ALTER TABLE `vendor_materials`
  ADD PRIMARY KEY (`vendor_id`,`material_id`),
  ADD KEY `idx_vendmat_material` (`material_id`);

--
-- Indexes for table `vendor_payments`
--
ALTER TABLE `vendor_payments`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_vpay_no` (`payment_no`),
  ADD KEY `idx_vpay_po` (`po_id`,`status`),
  ADD KEY `idx_vpay_vendor` (`vendor_id`),
  ADD KEY `fk_vpay_user` (`created_by`);

--
-- Indexes for table `weighing_records`
--
ALTER TABLE `weighing_records`
  ADD PRIMARY KEY (`id`),
  ADD KEY `packing_id` (`packing_id`),
  ADD KEY `weighing_machine_id` (`weighing_machine_id`),
  ADD KEY `entered_by` (`entered_by`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `audit_logs`
--
ALTER TABLE `audit_logs`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=350;

--
-- AUTO_INCREMENT for table `batching_details`
--
ALTER TABLE `batching_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

--
-- AUTO_INCREMENT for table `batching_detail_bags`
--
ALTER TABLE `batching_detail_bags`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `batch_master`
--
ALTER TABLE `batch_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `batch_roast_groups`
--
ALTER TABLE `batch_roast_groups`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `batch_weight_images`
--
ALTER TABLE `batch_weight_images`
  MODIFY `id` bigint(20) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `blending_details`
--
ALTER TABLE `blending_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `blending_ingredients`
--
ALTER TABLE `blending_ingredients`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `blending_sessions`
--
ALTER TABLE `blending_sessions`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `customers`
--
ALTER TABLE `customers`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `customer_receipts`
--
ALTER TABLE `customer_receipts`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `device_tokens`
--
ALTER TABLE `device_tokens`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=71;

--
-- AUTO_INCREMENT for table `filtering_details`
--
ALTER TABLE `filtering_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `filtering_materials`
--
ALTER TABLE `filtering_materials`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `finished_goods_stock`
--
ALTER TABLE `finished_goods_stock`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `finished_goods_transactions`
--
ALTER TABLE `finished_goods_transactions`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `grinding_details`
--
ALTER TABLE `grinding_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `grn_details`
--
ALTER TABLE `grn_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `grn_master`
--
ALTER TABLE `grn_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `indent_details`
--
ALTER TABLE `indent_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `indent_master`
--
ALTER TABLE `indent_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `machine_counter_readings`
--
ALTER TABLE `machine_counter_readings`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `machine_maintenance`
--
ALTER TABLE `machine_maintenance`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `machine_master`
--
ALTER TABLE `machine_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT for table `machine_types`
--
ALTER TABLE `machine_types`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=12;

--
-- AUTO_INCREMENT for table `machine_type_audit`
--
ALTER TABLE `machine_type_audit`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=12;

--
-- AUTO_INCREMENT for table `materials`
--
ALTER TABLE `materials`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=27;

--
-- AUTO_INCREMENT for table `material_categories`
--
ALTER TABLE `material_categories`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `material_specifications`
--
ALTER TABLE `material_specifications`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `material_stock_transactions`
--
ALTER TABLE `material_stock_transactions`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=19;

--
-- AUTO_INCREMENT for table `material_units`
--
ALTER TABLE `material_units`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=44;

--
-- AUTO_INCREMENT for table `mesh_master`
--
ALTER TABLE `mesh_master`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `notifications`
--
ALTER TABLE `notifications`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=947;

--
-- AUTO_INCREMENT for table `packing_details`
--
ALTER TABLE `packing_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `pack_sizes`
--
ALTER TABLE `pack_sizes`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `process_sessions`
--
ALTER TABLE `process_sessions`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

--
-- AUTO_INCREMENT for table `process_weight_photos`
--
ALTER TABLE `process_weight_photos`
  MODIFY `id` bigint(20) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `production_requests`
--
ALTER TABLE `production_requests`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `production_request_batches`
--
ALTER TABLE `production_request_batches`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `production_request_indents`
--
ALTER TABLE `production_request_indents`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `product_master`
--
ALTER TABLE `product_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=9;

--
-- AUTO_INCREMENT for table `product_mrp`
--
ALTER TABLE `product_mrp`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `product_packing_rates`
--
ALTER TABLE `product_packing_rates`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `product_rate_history`
--
ALTER TABLE `product_rate_history`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `purchase_order_details`
--
ALTER TABLE `purchase_order_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `purchase_order_master`
--
ALTER TABLE `purchase_order_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `quotation_details`
--
ALTER TABLE `quotation_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `quotation_master`
--
ALTER TABLE `quotation_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `quotation_revisions`
--
ALTER TABLE `quotation_revisions`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `recipe_details`
--
ALTER TABLE `recipe_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=42;

--
-- AUTO_INCREMENT for table `recipe_master`
--
ALTER TABLE `recipe_master`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=19;

--
-- AUTO_INCREMENT for table `roasting_details`
--
ALTER TABLE `roasting_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `roles`
--
ALTER TABLE `roles`
  MODIFY `id` tinyint(3) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=16;

--
-- AUTO_INCREMENT for table `role_permissions`
--
ALTER TABLE `role_permissions`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=210;

--
-- AUTO_INCREMENT for table `sales_credit_notes`
--
ALTER TABLE `sales_credit_notes`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_credit_note_details`
--
ALTER TABLE `sales_credit_note_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_credit_note_picks`
--
ALTER TABLE `sales_credit_note_picks`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_dispatches`
--
ALTER TABLE `sales_dispatches`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_dispatch_details`
--
ALTER TABLE `sales_dispatch_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_invoices`
--
ALTER TABLE `sales_invoices`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_invoice_details`
--
ALTER TABLE `sales_invoice_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_invoice_picks`
--
ALTER TABLE `sales_invoice_picks`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_orders`
--
ALTER TABLE `sales_orders`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `sales_order_details`
--
ALTER TABLE `sales_order_details`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=16;

--
-- AUTO_INCREMENT for table `vendors`
--
ALTER TABLE `vendors`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT for table `vendor_payments`
--
ALTER TABLE `vendor_payments`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `weighing_records`
--
ALTER TABLE `weighing_records`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `batch_master`
--
ALTER TABLE `batch_master`
  ADD CONSTRAINT `fk_batch_weighing_machine` FOREIGN KEY (`weighing_machine_id`) REFERENCES `machine_master` (`id`);

--
-- Constraints for table `batch_roast_group_members`
--
ALTER TABLE `batch_roast_group_members`
  ADD CONSTRAINT `fk_brgm_group` FOREIGN KEY (`group_id`) REFERENCES `batch_roast_groups` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `batch_weight_images`
--
ALTER TABLE `batch_weight_images`
  ADD CONSTRAINT `fk_bwi_machine` FOREIGN KEY (`machine_id`) REFERENCES `machine_master` (`id`);

--
-- Constraints for table `customers`
--
ALTER TABLE `customers`
  ADD CONSTRAINT `fk_customer_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `customer_receipts`
--
ALTER TABLE `customer_receipts`
  ADD CONSTRAINT `fk_rct_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`),
  ADD CONSTRAINT `fk_rct_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices` (`id`),
  ADD CONSTRAINT `fk_rct_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `filtering_materials`
--
ALTER TABLE `filtering_materials`
  ADD CONSTRAINT `filtering_materials_ibfk_1` FOREIGN KEY (`filtering_id`) REFERENCES `filtering_details` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `filtering_materials_ibfk_2` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`);

--
-- Constraints for table `grn_details`
--
ALTER TABLE `grn_details`
  ADD CONSTRAINT `fk_grnd_grn` FOREIGN KEY (`grn_id`) REFERENCES `grn_master` (`id`),
  ADD CONSTRAINT `fk_grnd_material` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`),
  ADD CONSTRAINT `fk_grnd_po_det` FOREIGN KEY (`po_detail_id`) REFERENCES `purchase_order_details` (`id`);

--
-- Constraints for table `grn_master`
--
ALTER TABLE `grn_master`
  ADD CONSTRAINT `fk_grn_po` FOREIGN KEY (`po_id`) REFERENCES `purchase_order_master` (`id`),
  ADD CONSTRAINT `fk_grn_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  ADD CONSTRAINT `fk_grn_vendor` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`);

--
-- Constraints for table `indent_details`
--
ALTER TABLE `indent_details`
  ADD CONSTRAINT `fk_indent_det_category` FOREIGN KEY (`category_id`) REFERENCES `material_categories` (`id`),
  ADD CONSTRAINT `fk_indent_det_machine` FOREIGN KEY (`machine_id`) REFERENCES `machine_master` (`id`),
  ADD CONSTRAINT `indent_details_ibfk_1` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `indent_details_ibfk_2` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`),
  ADD CONSTRAINT `indent_details_ibfk_3` FOREIGN KEY (`preferred_vendor_id`) REFERENCES `vendors` (`id`);

--
-- Constraints for table `indent_master`
--
ALTER TABLE `indent_master`
  ADD CONSTRAINT `indent_master_ibfk_1` FOREIGN KEY (`requested_by`) REFERENCES `users` (`id`),
  ADD CONSTRAINT `indent_master_ibfk_2` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `machine_counter_readings`
--
ALTER TABLE `machine_counter_readings`
  ADD CONSTRAINT `machine_counter_readings_ibfk_1` FOREIGN KEY (`machine_id`) REFERENCES `machine_master` (`id`),
  ADD CONSTRAINT `machine_counter_readings_ibfk_2` FOREIGN KEY (`entered_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `machine_maintenance`
--
ALTER TABLE `machine_maintenance`
  ADD CONSTRAINT `machine_maintenance_ibfk_1` FOREIGN KEY (`machine_id`) REFERENCES `machine_master` (`id`),
  ADD CONSTRAINT `machine_maintenance_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `machine_master`
--
ALTER TABLE `machine_master`
  ADD CONSTRAINT `machine_master_ibfk_1` FOREIGN KEY (`operator_id`) REFERENCES `users` (`id`);

--
-- Constraints for table `materials`
--
ALTER TABLE `materials`
  ADD CONSTRAINT `materials_ibfk_1` FOREIGN KEY (`category_id`) REFERENCES `material_categories` (`id`),
  ADD CONSTRAINT `materials_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `material_specifications`
--
ALTER TABLE `material_specifications`
  ADD CONSTRAINT `fk_matspec_material` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `material_stock_transactions`
--
ALTER TABLE `material_stock_transactions`
  ADD CONSTRAINT `fk_stock_txn_indent` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`),
  ADD CONSTRAINT `material_stock_transactions_ibfk_1` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`),
  ADD CONSTRAINT `material_stock_transactions_ibfk_2` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`),
  ADD CONSTRAINT `material_stock_transactions_ibfk_3` FOREIGN KEY (`po_id`) REFERENCES `purchase_order_master` (`id`),
  ADD CONSTRAINT `material_stock_transactions_ibfk_4` FOREIGN KEY (`entered_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `process_weight_photos`
--
ALTER TABLE `process_weight_photos`
  ADD CONSTRAINT `fk_pwp_batch` FOREIGN KEY (`batch_id`) REFERENCES `batch_master` (`id`),
  ADD CONSTRAINT `fk_pwp_material` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`),
  ADD CONSTRAINT `fk_pwp_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `production_requests`
--
ALTER TABLE `production_requests`
  ADD CONSTRAINT `fk_prq_batch` FOREIGN KEY (`batch_id`) REFERENCES `batch_master` (`id`),
  ADD CONSTRAINT `fk_prq_indent` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`),
  ADD CONSTRAINT `fk_prq_order` FOREIGN KEY (`order_id`) REFERENCES `sales_orders` (`id`),
  ADD CONSTRAINT `fk_prq_product` FOREIGN KEY (`product_id`) REFERENCES `product_master` (`id`),
  ADD CONSTRAINT `fk_prq_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `production_request_batches`
--
ALTER TABLE `production_request_batches`
  ADD CONSTRAINT `fk_prb_batch` FOREIGN KEY (`batch_id`) REFERENCES `batch_master` (`id`),
  ADD CONSTRAINT `fk_prb_request` FOREIGN KEY (`request_id`) REFERENCES `production_requests` (`id`);

--
-- Constraints for table `production_request_indents`
--
ALTER TABLE `production_request_indents`
  ADD CONSTRAINT `fk_pri_indent` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`),
  ADD CONSTRAINT `fk_pri_request` FOREIGN KEY (`request_id`) REFERENCES `production_requests` (`id`);

--
-- Constraints for table `product_packing_rates`
--
ALTER TABLE `product_packing_rates`
  ADD CONSTRAINT `product_packing_rates_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `product_master` (`id`);

--
-- Constraints for table `product_rate_history`
--
ALTER TABLE `product_rate_history`
  ADD CONSTRAINT `product_rate_history_ibfk_1` FOREIGN KEY (`packing_rate_id`) REFERENCES `product_packing_rates` (`id`),
  ADD CONSTRAINT `product_rate_history_ibfk_2` FOREIGN KEY (`changed_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `purchase_order_details`
--
ALTER TABLE `purchase_order_details`
  ADD CONSTRAINT `fk_po_det_category` FOREIGN KEY (`category_id`) REFERENCES `material_categories` (`id`),
  ADD CONSTRAINT `fk_po_det_indent_det` FOREIGN KEY (`indent_detail_id`) REFERENCES `indent_details` (`id`),
  ADD CONSTRAINT `fk_po_det_quotation_det` FOREIGN KEY (`quotation_detail_id`) REFERENCES `quotation_details` (`id`),
  ADD CONSTRAINT `purchase_order_details_ibfk_1` FOREIGN KEY (`po_id`) REFERENCES `purchase_order_master` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `purchase_order_details_ibfk_2` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`);

--
-- Constraints for table `purchase_order_master`
--
ALTER TABLE `purchase_order_master`
  ADD CONSTRAINT `purchase_order_master_ibfk_1` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`),
  ADD CONSTRAINT `purchase_order_master_ibfk_2` FOREIGN KEY (`quotation_id`) REFERENCES `quotation_master` (`id`),
  ADD CONSTRAINT `purchase_order_master_ibfk_3` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`),
  ADD CONSTRAINT `purchase_order_master_ibfk_4` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `quotation_details`
--
ALTER TABLE `quotation_details`
  ADD CONSTRAINT `quotation_details_ibfk_1` FOREIGN KEY (`quotation_id`) REFERENCES `quotation_master` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `quotation_details_ibfk_2` FOREIGN KEY (`indent_detail_id`) REFERENCES `indent_details` (`id`),
  ADD CONSTRAINT `quotation_details_ibfk_3` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`);

--
-- Constraints for table `quotation_master`
--
ALTER TABLE `quotation_master`
  ADD CONSTRAINT `quotation_master_ibfk_1` FOREIGN KEY (`indent_id`) REFERENCES `indent_master` (`id`),
  ADD CONSTRAINT `quotation_master_ibfk_2` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`),
  ADD CONSTRAINT `quotation_master_ibfk_3` FOREIGN KEY (`approved_by`) REFERENCES `users` (`id`),
  ADD CONSTRAINT `quotation_master_ibfk_4` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `quotation_revisions`
--
ALTER TABLE `quotation_revisions`
  ADD CONSTRAINT `fk_qrev_quotation` FOREIGN KEY (`quotation_id`) REFERENCES `quotation_master` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_qrev_user` FOREIGN KEY (`decided_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `recipe_details`
--
ALTER TABLE `recipe_details`
  ADD CONSTRAINT `recipe_details_ibfk_1` FOREIGN KEY (`recipe_id`) REFERENCES `recipe_master` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `recipe_details_ibfk_2` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`);

--
-- Constraints for table `recipe_master`
--
ALTER TABLE `recipe_master`
  ADD CONSTRAINT `recipe_master_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `product_master` (`id`),
  ADD CONSTRAINT `recipe_master_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `role_permissions`
--
ALTER TABLE `role_permissions`
  ADD CONSTRAINT `role_permissions_ibfk_1` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`);

--
-- Constraints for table `sales_credit_notes`
--
ALTER TABLE `sales_credit_notes`
  ADD CONSTRAINT `fk_cn_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`),
  ADD CONSTRAINT `fk_cn_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices` (`id`),
  ADD CONSTRAINT `fk_cn_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `sales_credit_note_details`
--
ALTER TABLE `sales_credit_note_details`
  ADD CONSTRAINT `fk_cnd_cn` FOREIGN KEY (`credit_note_id`) REFERENCES `sales_credit_notes` (`id`),
  ADD CONSTRAINT `fk_cnd_invd` FOREIGN KEY (`invoice_detail_id`) REFERENCES `sales_invoice_details` (`id`),
  ADD CONSTRAINT `fk_cnd_rate` FOREIGN KEY (`packing_rate_id`) REFERENCES `product_packing_rates` (`id`);

--
-- Constraints for table `sales_credit_note_picks`
--
ALTER TABLE `sales_credit_note_picks`
  ADD CONSTRAINT `fk_cnp_detail` FOREIGN KEY (`credit_note_detail_id`) REFERENCES `sales_credit_note_details` (`id`),
  ADD CONSTRAINT `fk_cnp_fg` FOREIGN KEY (`fg_stock_id`) REFERENCES `finished_goods_stock` (`id`);

--
-- Constraints for table `sales_dispatches`
--
ALTER TABLE `sales_dispatches`
  ADD CONSTRAINT `fk_dc_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`),
  ADD CONSTRAINT `fk_dc_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices` (`id`),
  ADD CONSTRAINT `fk_dc_receipt` FOREIGN KEY (`receipt_id`) REFERENCES `customer_receipts` (`id`),
  ADD CONSTRAINT `fk_dc_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `sales_dispatch_details`
--
ALTER TABLE `sales_dispatch_details`
  ADD CONSTRAINT `fk_dcd_dispatch` FOREIGN KEY (`dispatch_id`) REFERENCES `sales_dispatches` (`id`),
  ADD CONSTRAINT `fk_dcd_invd` FOREIGN KEY (`invoice_detail_id`) REFERENCES `sales_invoice_details` (`id`);

--
-- Constraints for table `sales_invoices`
--
ALTER TABLE `sales_invoices`
  ADD CONSTRAINT `fk_inv_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`),
  ADD CONSTRAINT `fk_inv_order` FOREIGN KEY (`order_id`) REFERENCES `sales_orders` (`id`),
  ADD CONSTRAINT `fk_inv_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `sales_invoice_details`
--
ALTER TABLE `sales_invoice_details`
  ADD CONSTRAINT `fk_invd_invoice` FOREIGN KEY (`invoice_id`) REFERENCES `sales_invoices` (`id`),
  ADD CONSTRAINT `fk_invd_order_det` FOREIGN KEY (`order_detail_id`) REFERENCES `sales_order_details` (`id`),
  ADD CONSTRAINT `fk_invd_rate` FOREIGN KEY (`packing_rate_id`) REFERENCES `product_packing_rates` (`id`);

--
-- Constraints for table `sales_invoice_picks`
--
ALTER TABLE `sales_invoice_picks`
  ADD CONSTRAINT `fk_pick_detail` FOREIGN KEY (`invoice_detail_id`) REFERENCES `sales_invoice_details` (`id`),
  ADD CONSTRAINT `fk_pick_fg` FOREIGN KEY (`fg_stock_id`) REFERENCES `finished_goods_stock` (`id`);

--
-- Constraints for table `sales_orders`
--
ALTER TABLE `sales_orders`
  ADD CONSTRAINT `fk_so_customer` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`),
  ADD CONSTRAINT `fk_so_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`);

--
-- Constraints for table `sales_order_details`
--
ALTER TABLE `sales_order_details`
  ADD CONSTRAINT `fk_sod_order` FOREIGN KEY (`order_id`) REFERENCES `sales_orders` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_sod_product` FOREIGN KEY (`product_id`) REFERENCES `product_master` (`id`),
  ADD CONSTRAINT `fk_sod_rate` FOREIGN KEY (`packing_rate_id`) REFERENCES `product_packing_rates` (`id`);

--
-- Constraints for table `users`
--
ALTER TABLE `users`
  ADD CONSTRAINT `users_ibfk_1` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`);

--
-- Constraints for table `user_permissions`
--
ALTER TABLE `user_permissions`
  ADD CONSTRAINT `fk_up_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `vendor_materials`
--
ALTER TABLE `vendor_materials`
  ADD CONSTRAINT `fk_vendmat_material` FOREIGN KEY (`material_id`) REFERENCES `materials` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_vendmat_vendor` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `vendor_payments`
--
ALTER TABLE `vendor_payments`
  ADD CONSTRAINT `fk_vpay_po` FOREIGN KEY (`po_id`) REFERENCES `purchase_order_master` (`id`),
  ADD CONSTRAINT `fk_vpay_user` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`),
  ADD CONSTRAINT `fk_vpay_vendor` FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`);
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
