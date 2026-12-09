-- LEGACY (v1, single-user) schema kept for reference only. New installs and upgrades use: server/prisma/migrations (npm run migrate).
-- MyWork Desk - MySQL 8 schema (same structure that Prisma creates with `prisma db push`)
-- Use EITHER this file OR `npm run setup` in /server. Not both.
CREATE DATABASE IF NOT EXISTS mywork_desk CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE mywork_desk;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
);

CREATE TABLE employee_profiles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  company VARCHAR(150) NOT NULL,
  monthly_salary INT NOT NULL,
  office_start VARCHAR(5) NOT NULL DEFAULT '09:30',
  office_end VARCHAR(5) NOT NULL DEFAULT '18:30',
  late_threshold VARCHAR(5) NOT NULL DEFAULT '09:45',
  late_allowance INT NOT NULL DEFAULT 3,
  week_off_days VARCHAR(20) NOT NULL DEFAULT '0',
  salary_method VARCHAR(20) NOT NULL DEFAULT 'FIXED_30',
  paid_leave_quota INT NOT NULL DEFAULT 12,
  auto_lock_min INT NOT NULL DEFAULT 5,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_profile_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE attendance (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  date DATE NOT NULL,
  check_in DATETIME(3) NULL,
  check_out DATETIME(3) NULL,
  status VARCHAR(20) NOT NULL,
  is_late BOOLEAN NOT NULL DEFAULT FALSE,
  late_count INT NOT NULL DEFAULT 0,
  note VARCHAR(500) NULL,
  leave_id INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_attendance_user_date (user_id, date),
  KEY idx_attendance_user_status (user_id, status),
  CONSTRAINT fk_att_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE attendance_adjustments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  date DATE NOT NULL,
  old_status VARCHAR(20) NULL,
  new_status VARCHAR(20) NOT NULL,
  old_in DATETIME(3) NULL,
  new_in DATETIME(3) NULL,
  old_out DATETIME(3) NULL,
  new_out DATETIME(3) NULL,
  reason VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_adj_user_date (user_id, date),
  CONSTRAINT fk_adj_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE leave_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  day_type VARCHAR(10) NOT NULL DEFAULT 'FULL',
  category VARCHAR(40) NOT NULL,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'PENDING',
  application_date DATE NOT NULL DEFAULT (CURRENT_DATE),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_leave_user_status (user_id, status),
  CONSTRAINT fk_leave_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE holidays (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  date DATE NOT NULL,
  description VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_holiday_user_date (user_id, date),
  CONSTRAINT fk_hol_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE salary_settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  monthly_salary INT NOT NULL,
  method VARCHAR(20) NOT NULL,
  effective_from DATE NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_ss_user_eff (user_id, effective_from),
  CONSTRAINT fk_ss_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE salary_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  month VARCHAR(7) NOT NULL,
  base_salary INT NOT NULL,
  method VARCHAR(20) NOT NULL,
  divisor INT NOT NULL,
  per_day DOUBLE NOT NULL,
  deduction_amount INT NOT NULL,
  adjustment INT NOT NULL DEFAULT 0,
  adjustment_reason VARCHAR(300) NULL,
  expected_net INT NOT NULL,
  breakdown JSON NOT NULL,
  finalized_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_sr_user_month (user_id, month),
  CONSTRAINT fk_sr_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE salary_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  month VARCHAR(7) NOT NULL,
  amount INT NOT NULL,
  paid_on DATE NOT NULL,
  note VARCHAR(300) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_sp_user_month (user_id, month),
  CONSTRAINT fk_sp_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE documents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  category VARCHAR(40) NOT NULL,
  title VARCHAR(150) NOT NULL,
  description VARCHAR(500) NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(100) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size INT NOT NULL,
  uploaded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  KEY idx_doc_user_cat (user_id, category),
  CONSTRAINT fk_doc_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE work_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  work_date DATE NOT NULL,
  title VARCHAR(150) NOT NULL,
  description TEXT NULL,
  start_time VARCHAR(5) NULL,
  end_time VARCHAR(5) NULL,
  status VARCHAR(15) NOT NULL DEFAULT 'PENDING',
  notes VARCHAR(500) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  KEY idx_wl_user_date (user_id, work_date),
  CONSTRAINT fk_wl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
