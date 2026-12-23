-- PM-JAY Digital Indent & Return-Reconciliation System
-- MySQL / MariaDB Schema for Hostinger Deployment

CREATE TABLE IF NOT EXISTS doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(120) NOT NULL,
  designation VARCHAR(80) NOT NULL DEFAULT 'Resident Doctor',
  reg_no VARCHAR(60) NOT NULL DEFAULT '',
  pin_hash VARCHAR(255) NOT NULL,
  signature_with_bg VARCHAR(255) NOT NULL,
  signature_no_bg VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS master_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  item_name VARCHAR(200) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'Surgical',
  unit VARCHAR(40) NOT NULL DEFAULT 'Pc',
  mrp DECIMAL(10,2) NULL,
  approx_rate DECIMAL(10,2) NULL,
  is_returnable TINYINT(1) NOT NULL DEFAULT 1,
  is_mou_covered TINYINT(1) NOT NULL DEFAULT 1,
  source VARCHAR(160) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS surgery_kits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kit_name VARCHAR(140) NOT NULL,
  procedure_type VARCHAR(100) NOT NULL DEFAULT 'General',
  description VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS kit_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kit_id INT NOT NULL,
  item_id INT NOT NULL,
  default_qty INT NOT NULL DEFAULT 1,
  FOREIGN KEY (kit_id) REFERENCES surgery_kits(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES master_items(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS patient_indents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  indent_code VARCHAR(40) NOT NULL UNIQUE,
  challan_no VARCHAR(40) NULL,
  uhid VARCHAR(60) NOT NULL,
  patient_type ENUM('PMJAY', 'NON_PMJAY') NOT NULL DEFAULT 'PMJAY',
  pmjay_id VARCHAR(60) NULL,
  patient_name VARCHAR(140) NOT NULL,
  patient_age VARCHAR(20) NULL,
  patient_sex VARCHAR(16) NULL,
  allergies VARCHAR(200) NULL,
  ward_ot VARCHAR(80) NOT NULL DEFAULT 'Ward',
  procedure_name VARCHAR(160) NULL,
  indent_month VARCHAR(7) NOT NULL,
  indent_date VARCHAR(10) NOT NULL,
  status ENUM('Pending', 'Issued', 'Return_Pending', 'Ready_To_Bill', 'Billed_Closed') NOT NULL DEFAULT 'Pending',
  supplier_note VARCHAR(255) NULL,
  created_by_doctor_id INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  issued_at TIMESTAMP NULL,
  returned_at TIMESTAMP NULL,
  return_challan_no VARCHAR(40) NULL,
  return_confirmed_at TIMESTAMP NULL,
  closed_at TIMESTAMP NULL,
  FOREIGN KEY (created_by_doctor_id) REFERENCES doctors(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS indent_line_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  indent_id INT NOT NULL,
  item_id INT NOT NULL,
  item_name_snapshot VARCHAR(200) NOT NULL,
  unit_snapshot VARCHAR(40) NOT NULL,
  rate_snapshot DECIMAL(10,2) NULL,
  patient_charge_rate DECIMAL(10,2) NULL,
  is_returnable TINYINT(1) NOT NULL DEFAULT 1,
  is_mou_covered TINYINT(1) NOT NULL DEFAULT 1,
  doctor_id INT NOT NULL,
  qty_requested INT NOT NULL DEFAULT 1,
  qty_issued INT NOT NULL DEFAULT 0,
  qty_returned INT NOT NULL DEFAULT 0,
  net_used INT NOT NULL DEFAULT 0,
  is_addon TINYINT(1) NOT NULL DEFAULT 0,
  needs_supplier_naming TINYINT(1) NOT NULL DEFAULT 0,
  supplier_remark VARCHAR(160) NULL,
  challan_no VARCHAR(40) NULL,
  added_to_bill TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (indent_id) REFERENCES patient_indents(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES master_items(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  indent_id INT NULL,
  actor_role VARCHAR(40) NOT NULL,
  actor_name VARCHAR(120) NOT NULL,
  action VARCHAR(120) NOT NULL,
  details TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
