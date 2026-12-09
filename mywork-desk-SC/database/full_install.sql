-- MyWork Desk HRMS: full MySQL 8 install script (baseline + HRMS upgrade).
-- Prefer: cd server && npm run migrate   (Prisma tracks applied migrations).
-- If you use THIS file instead, afterwards run:
--   npx prisma migrate resolve --applied 20260101000000_init_legacy
--   npx prisma migrate resolve --applied 20261118000000_hrms_upgrade
CREATE DATABASE IF NOT EXISTS mywork_desk CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mywork_desk;

-- Baseline = the schema of the original single-user MyWork Desk (what `prisma db push` created).
-- Existing installations: DO NOT run this. Mark it as applied instead:
--   npx prisma migrate resolve --applied 20260101000000_init_legacy
-- New installations: it runs automatically before the HRMS upgrade migration.

CREATE TABLE `users` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `email` VARCHAR(120) NOT NULL,
    `password_hash` VARCHAR(100) NOT NULL,
    `is_demo` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `employee_profiles` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `company` VARCHAR(150) NOT NULL,
    `monthly_salary` INTEGER NOT NULL,
    `office_start` VARCHAR(5) NOT NULL DEFAULT '09:30',
    `office_end` VARCHAR(5) NOT NULL DEFAULT '18:30',
    `late_threshold` VARCHAR(5) NOT NULL DEFAULT '09:45',
    `late_allowance` INTEGER NOT NULL DEFAULT 3,
    `week_off_days` VARCHAR(20) NOT NULL DEFAULT '0',
    `salary_method` VARCHAR(20) NOT NULL DEFAULT 'FIXED_30',
    `paid_leave_quota` INTEGER NOT NULL DEFAULT 12,
    `auto_lock_min` INTEGER NOT NULL DEFAULT 5,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    UNIQUE INDEX `employee_profiles_user_id_key`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `attendance` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `check_in` DATETIME(3) NULL,
    `check_out` DATETIME(3) NULL,
    `status` VARCHAR(20) NOT NULL,
    `is_late` BOOLEAN NOT NULL DEFAULT false,
    `late_count` INTEGER NOT NULL DEFAULT 0,
    `note` VARCHAR(500) NULL,
    `leave_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `attendance_user_id_status_idx`(`user_id`, `status`),
    UNIQUE INDEX `attendance_user_id_date_key`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `attendance_adjustments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `date` DATE NOT NULL,
    `old_status` VARCHAR(20) NULL,
    `new_status` VARCHAR(20) NOT NULL,
    `old_in` DATETIME(3) NULL,
    `new_in` DATETIME(3) NULL,
    `old_out` DATETIME(3) NULL,
    `new_out` DATETIME(3) NULL,
    `reason` VARCHAR(500) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `attendance_adjustments_user_id_date_idx`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `leave_requests` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `day_type` VARCHAR(10) NOT NULL DEFAULT 'FULL',
    `category` VARCHAR(40) NOT NULL,
    `is_paid` BOOLEAN NOT NULL DEFAULT true,
    `reason` VARCHAR(500) NOT NULL,
    `status` VARCHAR(15) NOT NULL DEFAULT 'PENDING',
    `application_date` DATE NOT NULL DEFAULT (CURRENT_DATE),
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `leave_requests_user_id_status_idx`(`user_id`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `holidays` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `date` DATE NOT NULL,
    `description` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `holidays_user_id_date_key`(`user_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `salary_settings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `monthly_salary` INTEGER NOT NULL,
    `method` VARCHAR(20) NOT NULL,
    `effective_from` DATE NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `salary_settings_user_id_effective_from_idx`(`user_id`, `effective_from`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `salary_records` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `month` VARCHAR(7) NOT NULL,
    `base_salary` INTEGER NOT NULL,
    `method` VARCHAR(20) NOT NULL,
    `divisor` INTEGER NOT NULL,
    `per_day` DOUBLE NOT NULL,
    `deduction_amount` INTEGER NOT NULL,
    `adjustment` INTEGER NOT NULL DEFAULT 0,
    `adjustment_reason` VARCHAR(300) NULL,
    `expected_net` INTEGER NOT NULL,
    `breakdown` JSON NOT NULL,
    `finalized_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE INDEX `salary_records_user_id_month_key`(`user_id`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `salary_payments` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `month` VARCHAR(7) NOT NULL,
    `amount` INTEGER NOT NULL,
    `paid_on` DATE NOT NULL,
    `note` VARCHAR(300) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `salary_payments_user_id_month_idx`(`user_id`, `month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `documents` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `category` VARCHAR(40) NOT NULL,
    `title` VARCHAR(150) NOT NULL,
    `description` VARCHAR(500) NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `stored_name` VARCHAR(100) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `size` INTEGER NOT NULL,
    `uploaded_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    INDEX `documents_user_id_category_idx`(`user_id`, `category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `work_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `work_date` DATE NOT NULL,
    `title` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `start_time` VARCHAR(5) NULL,
    `end_time` VARCHAR(5) NULL,
    `status` VARCHAR(15) NOT NULL DEFAULT 'PENDING',
    `notes` VARCHAR(500) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    INDEX `work_logs_user_id_work_date_idx`(`user_id`, `work_date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `employee_profiles` ADD CONSTRAINT `employee_profiles_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `attendance_adjustments` ADD CONSTRAINT `attendance_adjustments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `leave_requests` ADD CONSTRAINT `leave_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `holidays` ADD CONSTRAINT `holidays_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `salary_settings` ADD CONSTRAINT `salary_settings_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `salary_records` ADD CONSTRAINT `salary_records_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `documents` ADD CONSTRAINT `documents_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `work_logs` ADD CONSTRAINT `work_logs_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- MyWork Desk HRMS upgrade. Non-destructive: no table is dropped, no data is deleted
-- (the only DELETE removes exact-duplicate holiday rows that would violate the new company-wide unique key).
-- Existing rows keep working: every legacy user becomes an EMPLOYEE.

-- ───────────── users ─────────────
ALTER TABLE `users`
  ADD COLUMN `role` VARCHAR(15) NOT NULL DEFAULT 'EMPLOYEE',
  ADD COLUMN `is_active` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `must_change_password` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `failed_logins` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `locked_until` DATETIME(3) NULL,
  ADD COLUMN `two_factor_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `two_factor_secret_enc` VARCHAR(255) NULL,
  ADD COLUMN `token_version` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `notify_prefs` TEXT NULL,
  ADD COLUMN `password_changed_at` DATETIME(3) NULL,
  ADD COLUMN `last_login_at` DATETIME(3) NULL,
  ADD COLUMN `deleted_at` DATETIME(3) NULL;
CREATE INDEX `users_role_is_active_idx` ON `users`(`role`, `is_active`);
-- legacy passwords were not subject to the new policy: force a change at next login (real accounts only)
UPDATE `users` SET `must_change_password` = true WHERE `is_demo` = false;

-- ───────────── organisation tables ─────────────
CREATE TABLE `departments` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `name` VARCHAR(100) NOT NULL, `code` VARCHAR(20) NULL, `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `departments_name_key`(`name`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `designations` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `name` VARCHAR(100) NOT NULL, `department_id` INTEGER NULL, `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `designations_name_department_id_key`(`name`, `department_id`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `shifts` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `name` VARCHAR(60) NOT NULL, `office_start` VARCHAR(5) NOT NULL, `office_end` VARCHAR(5) NOT NULL, `late_threshold` VARCHAR(5) NOT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `shifts_name_key`(`name`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `designations` ADD CONSTRAINT `designations_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- ───────────── employee_profiles ─────────────
ALTER TABLE `employee_profiles`
  MODIFY `company` VARCHAR(150) NOT NULL DEFAULT '',
  MODIFY `monthly_salary` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `employee_code` VARCHAR(20) NULL,
  ADD COLUMN `department_id` INTEGER NULL, ADD COLUMN `designation_id` INTEGER NULL, ADD COLUMN `shift_id` INTEGER NULL, ADD COLUMN `manager_id` INTEGER NULL,
  ADD COLUMN `employment_type` VARCHAR(20) NOT NULL DEFAULT 'FULL_TIME',
  ADD COLUMN `work_location` VARCHAR(100) NULL, ADD COLUMN `join_date` DATE NULL, ADD COLUMN `exit_date` DATE NULL,
  ADD COLUMN `phone` VARCHAR(20) NULL, ADD COLUMN `address` VARCHAR(500) NULL, ADD COLUMN `dob` DATE NULL,
  ADD COLUMN `emergency_name` VARCHAR(100) NULL, ADD COLUMN `emergency_phone` VARCHAR(20) NULL,
  ADD COLUMN `bank_name` VARCHAR(100) NULL, ADD COLUMN `bank_account_enc` VARCHAR(255) NULL, ADD COLUMN `ifsc` VARCHAR(20) NULL, ADD COLUMN `pan_enc` VARCHAR(255) NULL;
UPDATE `employee_profiles` SET `employee_code` = CONCAT('EMP-', LPAD(`id`, 3, '0')) WHERE `employee_code` IS NULL;
CREATE UNIQUE INDEX `employee_profiles_employee_code_key` ON `employee_profiles`(`employee_code`);
CREATE INDEX `employee_profiles_department_id_idx` ON `employee_profiles`(`department_id`);
ALTER TABLE `employee_profiles`
  ADD CONSTRAINT `employee_profiles_department_id_fkey` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `employee_profiles_designation_id_fkey` FOREIGN KEY (`designation_id`) REFERENCES `designations`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `employee_profiles_shift_id_fkey` FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `employment_history` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `field` VARCHAR(30) NOT NULL, `old_value` VARCHAR(150) NULL, `new_value` VARCHAR(150) NULL,
  `effective_on` DATE NOT NULL, `changed_by_id` INTEGER NULL, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `employment_history_user_id_created_at_idx`(`user_id`, `created_at`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `profile_change_requests` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `field` VARCHAR(40) NOT NULL, `new_value` VARCHAR(500) NOT NULL, `reason` VARCHAR(500) NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING', `reviewed_by_id` INTEGER NULL, `review_note` VARCHAR(500) NULL, `reviewed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `profile_change_requests_user_id_status_idx`(`user_id`, `status`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `company_settings` (
  `key` VARCHAR(60) NOT NULL, `value` LONGTEXT NOT NULL, `updated_by` INTEGER NULL, `updated_at` DATETIME(3) NOT NULL, PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ───────────── permissions, sessions, resets ─────────────
CREATE TABLE `hr_permissions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `permission` VARCHAR(50) NOT NULL, `granted_by` INTEGER NULL, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `hr_permissions_user_id_permission_key`(`user_id`, `permission`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `sessions` (
  `id` VARCHAR(36) NOT NULL, `user_id` INTEGER NOT NULL, `refresh_hash` VARCHAR(64) NOT NULL, `prev_refresh_hash` VARCHAR(64) NULL, `user_agent` VARCHAR(255) NULL, `ip` VARCHAR(64) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `last_used_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `expires_at` DATETIME(3) NOT NULL, `revoked_at` DATETIME(3) NULL, `revoke_reason` VARCHAR(60) NULL,
  INDEX `sessions_user_id_revoked_at_idx`(`user_id`, `revoked_at`), INDEX `sessions_refresh_hash_idx`(`refresh_hash`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `password_resets` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `token_hash` VARCHAR(64) NOT NULL, `expires_at` DATETIME(3) NOT NULL, `used_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `password_resets_token_hash_key`(`token_hash`), INDEX `password_resets_user_id_idx`(`user_id`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `hr_permissions` ADD CONSTRAINT `hr_permissions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `profile_change_requests` ADD CONSTRAINT `profile_change_requests_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────── attendance ─────────────
CREATE INDEX `attendance_date_idx` ON `attendance`(`date`);
ALTER TABLE `attendance_adjustments` ADD COLUMN `changed_by_id` INTEGER NULL;

CREATE TABLE `attendance_corrections` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `date` DATE NOT NULL, `requested_status` VARCHAR(20) NOT NULL, `requested_in` VARCHAR(5) NULL, `requested_out` VARCHAR(5) NULL,
  `reason` VARCHAR(500) NOT NULL, `status` VARCHAR(12) NOT NULL DEFAULT 'PENDING', `reviewed_by_id` INTEGER NULL, `review_note` VARCHAR(500) NULL, `reviewed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `attendance_corrections_user_id_status_idx`(`user_id`, `status`), INDEX `attendance_corrections_status_idx`(`status`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `attendance_corrections` ADD CONSTRAINT `attendance_corrections_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- holidays become company-wide (previously one list per user)
ALTER TABLE `holidays` DROP FOREIGN KEY `holidays_user_id_fkey`;
DROP INDEX `holidays_user_id_date_key` ON `holidays`;
ALTER TABLE `holidays` MODIFY `user_id` INTEGER NULL, ADD COLUMN `is_demo` BOOLEAN NOT NULL DEFAULT false;
UPDATE `holidays` h JOIN `users` u ON u.`id` = h.`user_id` SET h.`is_demo` = u.`is_demo`;
DELETE h1 FROM `holidays` h1 JOIN `holidays` h2 ON h1.`date` = h2.`date` AND h1.`is_demo` = h2.`is_demo` AND h1.`id` > h2.`id`;
CREATE UNIQUE INDEX `holidays_date_is_demo_key` ON `holidays`(`date`, `is_demo`);

-- ───────────── leave ─────────────
CREATE TABLE `leave_types` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `name` VARCHAR(40) NOT NULL, `is_paid` BOOLEAN NOT NULL DEFAULT true, `annual_quota` INTEGER NOT NULL DEFAULT 0, `carry_forward` INTEGER NOT NULL DEFAULT 0,
  `allow_half_day` BOOLEAN NOT NULL DEFAULT true, `is_active` BOOLEAN NOT NULL DEFAULT true, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `leave_types_name_key`(`name`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `leave_quota_overrides` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `leave_type_id` INTEGER NOT NULL, `year` INTEGER NOT NULL, `quota` INTEGER NOT NULL,
  UNIQUE INDEX `leave_quota_overrides_user_id_leave_type_id_year_key`(`user_id`, `leave_type_id`, `year`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `leave_quota_overrides` ADD CONSTRAINT `leave_quota_overrides_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `leave_quota_overrides` ADD CONSTRAINT `leave_quota_overrides_leave_type_id_fkey` FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `leave_requests` ADD COLUMN `applied_by_id` INTEGER NULL, ADD COLUMN `reviewed_by_id` INTEGER NULL, ADD COLUMN `review_note` VARCHAR(500) NULL, ADD COLUMN `reviewed_at` DATETIME(3) NULL;
CREATE INDEX `leave_requests_status_idx` ON `leave_requests`(`status`);

-- ───────────── payroll ─────────────
CREATE TABLE `salary_components` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `code` VARCHAR(30) NOT NULL, `name` VARCHAR(80) NOT NULL, `type` VARCHAR(10) NOT NULL, `is_active` BOOLEAN NOT NULL DEFAULT true, `sort_order` INTEGER NOT NULL DEFAULT 0,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE INDEX `salary_components_code_key`(`code`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `salary_revisions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `effective_from` DATE NOT NULL, `monthly_gross` INTEGER NOT NULL, `components` LONGTEXT NOT NULL, `method` VARCHAR(20) NULL,
  `reason` VARCHAR(500) NOT NULL, `status` VARCHAR(12) NOT NULL DEFAULT 'APPROVED', `created_by_id` INTEGER NOT NULL, `approved_by_id` INTEGER NULL, `approved_at` DATETIME(3) NULL, `previous_gross` INTEGER NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX `salary_revisions_user_id_effective_from_idx`(`user_id`, `effective_from`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `salary_revisions` ADD CONSTRAINT `salary_revisions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `payroll_runs` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `month` VARCHAR(7) NOT NULL, `version` INTEGER NOT NULL DEFAULT 1, `status` VARCHAR(20) NOT NULL DEFAULT 'DRAFT', `is_demo` BOOLEAN NOT NULL DEFAULT false,
  `revision_note` VARCHAR(500) NULL, `created_by_id` INTEGER NOT NULL, `submitted_by_id` INTEGER NULL, `approved_by_id` INTEGER NULL, `finalized_by_id` INTEGER NULL, `published_by_id` INTEGER NULL,
  `submitted_at` DATETIME(3) NULL, `approved_at` DATETIME(3) NULL, `finalized_at` DATETIME(3) NULL, `published_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `payroll_runs_month_version_is_demo_key`(`month`, `version`, `is_demo`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `payroll_items` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `run_id` INTEGER NOT NULL, `user_id` INTEGER NOT NULL, `month` VARCHAR(7) NOT NULL, `version` INTEGER NOT NULL DEFAULT 1,
  `gross` INTEGER NOT NULL, `total_deductions` INTEGER NOT NULL, `net` INTEGER NOT NULL, `snapshot` LONGTEXT NOT NULL, `adjustments` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updated_at` DATETIME(3) NOT NULL,
  UNIQUE INDEX `payroll_items_run_id_user_id_key`(`run_id`, `user_id`), INDEX `payroll_items_user_id_month_idx`(`user_id`, `month`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payroll_items` ADD CONSTRAINT `payroll_items_run_id_fkey` FOREIGN KEY (`run_id`) REFERENCES `payroll_runs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `payroll_items` ADD CONSTRAINT `payroll_items_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `payslips` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `item_id` INTEGER NOT NULL, `user_id` INTEGER NOT NULL, `month` VARCHAR(7) NOT NULL, `payslip_no` VARCHAR(40) NOT NULL, `version` INTEGER NOT NULL DEFAULT 1,
  `superseded` BOOLEAN NOT NULL DEFAULT false, `published_at` DATETIME(3) NOT NULL, `published_by_id` INTEGER NOT NULL,
  UNIQUE INDEX `payslips_item_id_key`(`item_id`), UNIQUE INDEX `payslips_payslip_no_key`(`payslip_no`), INDEX `payslips_user_id_month_idx`(`user_id`, `month`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_item_id_fkey` FOREIGN KEY (`item_id`) REFERENCES `payroll_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `salary_payments` ADD COLUMN `mode` VARCHAR(20) NULL, ADD COLUMN `reference` VARCHAR(80) NULL, ADD COLUMN `recorded_by_id` INTEGER NULL;

-- ───────────── documents / work logs ─────────────
ALTER TABLE `documents`
  ADD COLUMN `uploaded_by_id` INTEGER NULL, ADD COLUMN `hr_only` BOOLEAN NOT NULL DEFAULT false, ADD COLUMN `expiry_date` DATE NULL,
  ADD COLUMN `scan_status` VARCHAR(15) NOT NULL DEFAULT 'NOT_SCANNED', ADD COLUMN `update_request` VARCHAR(500) NULL, ADD COLUMN `deleted_at` DATETIME(3) NULL;
UPDATE `documents` SET `uploaded_by_id` = `user_id`;
CREATE INDEX `documents_expiry_date_idx` ON `documents`(`expiry_date`);
CREATE TABLE `document_versions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `document_id` INTEGER NOT NULL, `original_name` VARCHAR(255) NOT NULL, `stored_name` VARCHAR(100) NOT NULL, `mime_type` VARCHAR(100) NOT NULL, `size` INTEGER NOT NULL,
  `uploaded_by_id` INTEGER NULL, `uploaded_at` DATETIME(3) NOT NULL, `replaced_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `replaced_by_id` INTEGER NULL,
  INDEX `document_versions_document_id_idx`(`document_id`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `document_versions` ADD CONSTRAINT `document_versions_document_id_fkey` FOREIGN KEY (`document_id`) REFERENCES `documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `work_logs` ADD COLUMN `review_status` VARCHAR(15) NOT NULL DEFAULT 'NOT_REVIEWED', ADD COLUMN `review_note` VARCHAR(500) NULL, ADD COLUMN `reviewed_by_id` INTEGER NULL, ADD COLUMN `reviewed_at` DATETIME(3) NULL;

-- ───────────── notifications ─────────────
CREATE TABLE `notifications` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `user_id` INTEGER NOT NULL, `type` VARCHAR(40) NOT NULL, `title` VARCHAR(150) NOT NULL, `body` VARCHAR(500) NULL, `link` VARCHAR(200) NULL,
  `read_at` DATETIME(3) NULL, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), INDEX `notifications_user_id_read_at_idx`(`user_id`, `read_at`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE `announcements` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `title` VARCHAR(150) NOT NULL, `body` TEXT NOT NULL, `is_demo` BOOLEAN NOT NULL DEFAULT false, `created_by_id` INTEGER NOT NULL, `expires_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ───────────── audit, security, backups ─────────────
CREATE TABLE `audit_logs` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `audit_id` VARCHAR(36) NOT NULL, `action` VARCHAR(60) NOT NULL, `module` VARCHAR(30) NOT NULL, `target_id` INTEGER NULL, `target_code` VARCHAR(20) NULL, `target_name` VARCHAR(100) NULL,
  `previous_value` LONGTEXT NULL, `new_value` LONGTEXT NULL, `actor_id` INTEGER NULL, `actor_name` VARCHAR(100) NOT NULL, `actor_role` VARCHAR(15) NOT NULL, `occurred_at` DATETIME(3) NOT NULL, `timezone` VARCHAR(40) NOT NULL,
  `reason` VARCHAR(500) NULL, `ip` VARCHAR(64) NULL, `request_id` VARCHAR(36) NULL, `is_demo` BOOLEAN NOT NULL DEFAULT false, `seq` INTEGER NOT NULL, `prev_hash` VARCHAR(64) NOT NULL, `hash` VARCHAR(64) NOT NULL,
  UNIQUE INDEX `audit_logs_audit_id_key`(`audit_id`), UNIQUE INDEX `audit_logs_seq_key`(`seq`),
  INDEX `audit_logs_target_id_occurred_at_idx`(`target_id`, `occurred_at`), INDEX `audit_logs_actor_id_occurred_at_idx`(`actor_id`, `occurred_at`), INDEX `audit_logs_module_occurred_at_idx`(`module`, `occurred_at`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE TABLE `audit_head` (`id` INTEGER NOT NULL, `last_seq` INTEGER NOT NULL DEFAULT 0, `last_hash` VARCHAR(64) NOT NULL DEFAULT 'GENESIS', PRIMARY KEY (`id`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
INSERT INTO `audit_head` (`id`, `last_seq`, `last_hash`) VALUES (1, 0, 'GENESIS');

CREATE TABLE `security_logs` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `event_type` VARCHAR(40) NOT NULL, `severity` VARCHAR(10) NOT NULL DEFAULT 'INFO', `user_id` INTEGER NULL, `email` VARCHAR(120) NULL, `ip` VARCHAR(64) NULL, `user_agent` VARCHAR(255) NULL,
  `details` TEXT NULL, `request_id` VARCHAR(36) NULL, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `security_logs_event_type_created_at_idx`(`event_type`, `created_at`), INDEX `security_logs_user_id_created_at_idx`(`user_id`, `created_at`), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `backup_records` (
  `id` INTEGER NOT NULL AUTO_INCREMENT, `file_name` VARCHAR(120) NULL, `size` INTEGER NULL, `sha256` VARCHAR(64) NULL, `trigger` VARCHAR(12) NOT NULL, `status` VARCHAR(10) NOT NULL, `error` VARCHAR(500) NULL,
  `created_by_id` INTEGER NULL, `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Append-only enforcement inside the database itself (in addition to the application and the HMAC hash chain)
CREATE TRIGGER `audit_logs_block_update` BEFORE UPDATE ON `audit_logs` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
CREATE TRIGGER `audit_logs_block_delete` BEFORE DELETE ON `audit_logs` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
CREATE TRIGGER `security_logs_block_update` BEFORE UPDATE ON `security_logs` FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'security_logs is append-only';

-- ───────────── DATA MIGRATION (legacy single-user data -> new model; nothing is removed) ─────────────
-- 1) salary settings -> effective-dated salary revisions
INSERT INTO `salary_revisions` (`user_id`, `effective_from`, `monthly_gross`, `components`, `method`, `reason`, `status`, `created_by_id`, `approved_by_id`, `approved_at`)
SELECT s.`user_id`, s.`effective_from`, s.`monthly_salary`,
       CAST(JSON_ARRAY(JSON_OBJECT('code', 'BASIC', 'name', 'Basic Salary', 'type', 'EARNING', 'amount', s.`monthly_salary`)) AS CHAR CHARACTER SET utf8mb4),
       s.`method`, 'Migrated from legacy salary settings', 'APPROVED', s.`user_id`, s.`user_id`, s.`created_at`
FROM `salary_settings` s;
-- profiles that had a salary but no settings row
INSERT INTO `salary_revisions` (`user_id`, `effective_from`, `monthly_gross`, `components`, `method`, `reason`, `status`, `created_by_id`, `approved_by_id`, `approved_at`)
SELECT p.`user_id`, DATE(p.`created_at`), p.`monthly_salary`,
       CAST(JSON_ARRAY(JSON_OBJECT('code', 'BASIC', 'name', 'Basic Salary', 'type', 'EARNING', 'amount', p.`monthly_salary`)) AS CHAR CHARACTER SET utf8mb4),
       p.`salary_method`, 'Migrated from legacy profile salary', 'APPROVED', p.`user_id`, p.`user_id`, NOW(3)
FROM `employee_profiles` p WHERE p.`monthly_salary` > 0 AND NOT EXISTS (SELECT 1 FROM `salary_settings` s WHERE s.`user_id` = p.`user_id`);

-- 2) finalized legacy salary records -> published payroll runs / items / payslips (history stays visible)
INSERT INTO `payroll_runs` (`month`, `version`, `status`, `is_demo`, `created_by_id`, `finalized_by_id`, `published_by_id`, `finalized_at`, `published_at`, `updated_at`)
SELECT r.`month`, 1, 'PUBLISHED', u.`is_demo`, MIN(r.`user_id`), MIN(r.`user_id`), MIN(r.`user_id`), MAX(r.`finalized_at`), MAX(r.`finalized_at`), NOW(3)
FROM `salary_records` r JOIN `users` u ON u.`id` = r.`user_id` GROUP BY r.`month`, u.`is_demo`;

INSERT INTO `payroll_items` (`run_id`, `user_id`, `month`, `version`, `gross`, `total_deductions`, `net`, `snapshot`, `adjustments`, `updated_at`)
SELECT pr.`id`, r.`user_id`, r.`month`, 1,
       r.`base_salary` + GREATEST(r.`adjustment`, 0), r.`deduction_amount` + GREATEST(-r.`adjustment`, 0), r.`expected_net`,
       CAST(JSON_OBJECT(
         'legacy', true,
         'earnings', IF(r.`adjustment` > 0,
            JSON_ARRAY(JSON_OBJECT('code', 'BASIC', 'name', 'Monthly Salary', 'amount', r.`base_salary`), JSON_OBJECT('code', 'ADJ_E', 'name', COALESCE(r.`adjustment_reason`, 'Adjustment'), 'amount', r.`adjustment`)),
            JSON_ARRAY(JSON_OBJECT('code', 'BASIC', 'name', 'Monthly Salary', 'amount', r.`base_salary`))),
         'deductions', IF(r.`adjustment` < 0,
            JSON_ARRAY(JSON_OBJECT('code', 'ATTENDANCE', 'name', 'Attendance deductions', 'amount', r.`deduction_amount`), JSON_OBJECT('code', 'ADJ_D', 'name', COALESCE(r.`adjustment_reason`, 'Adjustment'), 'amount', -r.`adjustment`)),
            IF(r.`deduction_amount` > 0, JSON_ARRAY(JSON_OBJECT('code', 'ATTENDANCE', 'name', 'Attendance deductions', 'amount', r.`deduction_amount`)), JSON_ARRAY())),
         'attendance', JSON_EXTRACT(r.`breakdown`, '$.summary'),
         'days', JSON_EXTRACT(r.`breakdown`, '$.days'),
         'adjustments', JSON_ARRAY()
       ) AS CHAR CHARACTER SET utf8mb4), NULL, NOW(3)
FROM `salary_records` r JOIN `users` u ON u.`id` = r.`user_id` JOIN `payroll_runs` pr ON pr.`month` = r.`month` AND pr.`is_demo` = u.`is_demo` AND pr.`version` = 1;

INSERT INTO `payslips` (`item_id`, `user_id`, `month`, `payslip_no`, `version`, `superseded`, `published_at`, `published_by_id`)
SELECT i.`id`, i.`user_id`, i.`month`, CONCAT('PS-', REPLACE(i.`month`, '-', ''), '-', REPLACE(p.`employee_code`, '-', '')), 1, false, NOW(3), i.`user_id`
FROM `payroll_items` i JOIN `employee_profiles` p ON p.`user_id` = i.`user_id`;
-- legacy tables salary_settings / salary_records are intentionally kept as a read-only archive.
