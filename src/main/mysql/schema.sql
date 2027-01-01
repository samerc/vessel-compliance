CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(191) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL, -- 'admin' or 'user'
  theme_preference VARCHAR(10) DEFAULT 'dark', -- 'light' or 'dark'
  accent_color VARCHAR(7) DEFAULT NULL, -- '#RRGGBB', NULL = default blue
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fleets (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vessels (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  imo_number VARCHAR(20) NOT NULL,
  fleet_id VARCHAR(36),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (fleet_id) REFERENCES fleets(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_types (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  required BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vessel_documents (
  id VARCHAR(36) PRIMARY KEY,
  vessel_id VARCHAR(36) NOT NULL,
  document_type_id VARCHAR(36) NOT NULL,
  file_path TEXT,
  sent BOOLEAN DEFAULT FALSE,
  required BOOLEAN DEFAULT FALSE,
  expiry_date DATE,
  received_date DATE,
  uploaded_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  uploaded_by VARCHAR(255),
  FOREIGN KEY (vessel_id) REFERENCES vessels(id) ON DELETE CASCADE,
  FOREIGN KEY (document_type_id) REFERENCES document_types(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entities (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  type VARCHAR(50) NOT NULL, -- 'company' or 'person'
  identifier VARCHAR(255),
  email VARCHAR(255),
  phone VARCHAR(50),
  passport_file_path TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assured_roles (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vessel_assureds (
  id VARCHAR(36) PRIMARY KEY,
  vessel_id VARCHAR(36) NOT NULL,
  entity_id VARCHAR(36) NOT NULL,
  role VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vessel_id) REFERENCES vessels(id) ON DELETE CASCADE,
  FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_ubos (
  assured_entity_id VARCHAR(36) NOT NULL,
  ubo_entity_id VARCHAR(36) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (assured_entity_id, ubo_entity_id),
  FOREIGN KEY (assured_entity_id) REFERENCES entities(id) ON DELETE CASCADE,
  FOREIGN KEY (ubo_entity_id) REFERENCES entities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_groups (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  is_system BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS group_permissions (
  group_id VARCHAR(36) NOT NULL,
  permission_key VARCHAR(100) NOT NULL,
  PRIMARY KEY (group_id, permission_key),
  FOREIGN KEY (group_id) REFERENCES user_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_group_members (
  user_id VARCHAR(36) NOT NULL,
  group_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (user_id, group_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (group_id) REFERENCES user_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_permission_overrides (
  user_id VARCHAR(36) NOT NULL,
  permission_key VARCHAR(100) NOT NULL,
  granted BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (user_id, permission_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_addresses (
  id VARCHAR(36) PRIMARY KEY,
  entity_id VARCHAR(36) NOT NULL,
  label VARCHAR(255) NOT NULL,
  address_line1 VARCHAR(500) NOT NULL,
  address_line2 VARCHAR(500),
  city VARCHAR(255),
  country VARCHAR(255),
  postal_code VARCHAR(50),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_document_types (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  entity_scope VARCHAR(20) DEFAULT 'both',
  is_required BOOLEAN DEFAULT TRUE,
  order_index INT DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_documents (
  id VARCHAR(36) PRIMARY KEY,
  entity_id VARCHAR(36) NOT NULL,
  document_type_id VARCHAR(36) NOT NULL,
  file_path TEXT,
  expiry_date DATE,
  received_date DATE,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_entity_doc (entity_id, document_type_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(100) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  updated_by VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- P&I Quotation Settings Tables

CREATE TABLE IF NOT EXISTS pi_clauses (
  id VARCHAR(36) PRIMARY KEY,
  clause_number INT NOT NULL,
  name VARCHAR(255) NOT NULL,
  description TEXT,
  is_cargo_related BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_clause_sets (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_clause_set_items (
  id VARCHAR(36) PRIMARY KEY,
  set_id VARCHAR(36) NOT NULL,
  clause_id VARCHAR(36) NOT NULL,
  description_override TEXT DEFAULT NULL,
  FOREIGN KEY (set_id) REFERENCES pi_clause_sets(id) ON DELETE CASCADE,
  FOREIGN KEY (clause_id) REFERENCES pi_clauses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_warranty_tags (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_warranties (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  is_cargo_related BOOLEAN DEFAULT FALSE,
  default_selected BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_warranty_tag_assignments (
  warranty_id VARCHAR(36) NOT NULL,
  tag_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (warranty_id, tag_id),
  FOREIGN KEY (warranty_id) REFERENCES pi_warranties(id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id) REFERENCES pi_warranty_tags(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_warranty_sets (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  default_selected BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_warranty_set_items (
  id VARCHAR(36) PRIMARY KEY,
  set_id VARCHAR(36) NOT NULL,
  warranty_id VARCHAR(36) NOT NULL,
  FOREIGN KEY (set_id) REFERENCES pi_warranty_sets(id) ON DELETE CASCADE,
  FOREIGN KEY (warranty_id) REFERENCES pi_warranties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_deductibles (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(255) DEFAULT '',
  description TEXT NOT NULL,
  default_amount DECIMAL(12,2) DEFAULT 0,
  default_currency VARCHAR(10) DEFAULT 'USD',
  has_secondary BOOLEAN DEFAULT FALSE,
  secondary_description TEXT,
  secondary_default_amount DECIMAL(12,2),
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_deductible_sets (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_deductible_set_items (
  id VARCHAR(36) PRIMARY KEY,
  set_id VARCHAR(36) NOT NULL,
  deductible_id VARCHAR(36) NOT NULL,
  amount DECIMAL(12,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'USD',
  secondary_amount DECIMAL(12,2),
  FOREIGN KEY (set_id) REFERENCES pi_deductible_sets(id) ON DELETE CASCADE,
  FOREIGN KEY (deductible_id) REFERENCES pi_deductibles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_text_deductibles (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(255) DEFAULT '',
  text TEXT NOT NULL,
  default_included BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_exclusions (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  is_cargo_related BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_exclusion_vessel_type_map (
  exclusion_id VARCHAR(36) NOT NULL,
  vessel_type_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (exclusion_id, vessel_type_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_sub_limit_templates (
  id VARCHAR(36) PRIMARY KEY,
  text_template TEXT NOT NULL,
  default_amount DECIMAL(12,2) DEFAULT 0,
  default_currency VARCHAR(10) DEFAULT 'USD',
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_additional_clauses (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(255) NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  default_selected BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trading_excluded_countries (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  iso3_code VARCHAR(3) NOT NULL,
  list_type VARCHAR(20) NOT NULL DEFAULT 'excluded',
  exclude_types VARCHAR(50) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trading_warranty_templates (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Trading Custom Texts (replaces standard paragraphs)
CREATE TABLE IF NOT EXISTS trading_custom_texts (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Premium Text Templates (NCB / UPCC)
CREATE TABLE IF NOT EXISTS premium_text_templates (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  text TEXT NOT NULL,
  type VARCHAR(10) NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Analytics Presets
CREATE TABLE IF NOT EXISTS analytics_presets (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  filters JSON NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quotation Tables

CREATE TABLE IF NOT EXISTS quotation_types (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(10) NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotations (
  id VARCHAR(36) PRIMARY KEY,
  reference_number VARCHAR(100),
  quotation_type_id VARCHAR(36),
  quotation_date DATE,
  policy_type_id VARCHAR(36),
  vessel_id VARCHAR(36),
  is_renewal BOOLEAN DEFAULT FALSE,
  status VARCHAR(20) DEFAULT 'draft',
  period_text VARCHAR(255),
  limit_of_liability_amount DECIMAL(15,2),
  limit_of_liability_currency VARCHAR(10) DEFAULT 'USD',
  limit_of_liability_text TEXT,
  premium_amount DECIMAL(15,2),
  premium_currency VARCHAR(10) DEFAULT 'USD',
  num_instalments INT DEFAULT 1,
  trading_warranty_intro TEXT,
  sanctions_clause_version VARCHAR(50) DEFAULT 'standard',
  section_texts_override MEDIUMTEXT,
  sanctions_text_override TEXT,
  vdr_deductible_enabled BOOLEAN DEFAULT TRUE,
  deductible_aggregate_enabled BOOLEAN DEFAULT TRUE,
  deductible_aggregate_text TEXT,
  validity_days INT DEFAULT 14,
  premium_additional_text TEXT,
  ncb_enabled BOOLEAN DEFAULT FALSE,
  ncb_discount_type VARCHAR(20) DEFAULT 'percentage',
  ncb_discount_percent DECIMAL(5,2),
  ncb_discount_amount DECIMAL(15,2),
  ncb_text TEXT,
  cpc_enabled BOOLEAN DEFAULT FALSE,
  cpc_discount_type VARCHAR(20) DEFAULT 'percentage',
  cpc_discount_percent DECIMAL(5,2),
  cpc_discount_amount DECIMAL(15,2),
  cpc_text TEXT,
  discount_percent DECIMAL(5,2),
  discount_label VARCHAR(50),
  non_refundable_type VARCHAR(20) DEFAULT NULL,
  non_refundable_percent DECIMAL(5,2) DEFAULT NULL,
  agreed_value DECIMAL(15,2) DEFAULT NULL,
  agreed_value_currency VARCHAR(10) DEFAULT 'USD',
  iv_enabled BOOLEAN DEFAULT FALSE,
  iv_value DECIMAL(15,2) DEFAULT NULL,
  iv_currency VARCHAR(10) DEFAULT 'USD',
  iv_premium_amount DECIMAL(15,2) DEFAULT NULL,
  hull_clause_id VARCHAR(36) DEFAULT NULL,
  iv_clause_id VARCHAR(36) DEFAULT NULL,
  section_order TEXT DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  created_by VARCHAR(100),
  FOREIGN KEY (policy_type_id) REFERENCES policy_types(id) ON DELETE SET NULL,
  FOREIGN KEY (vessel_id) REFERENCES vessels(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_new_vessels (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  imo_number VARCHAR(20),
  built_year INT,
  gross_tonnage DECIMAL(12,2),
  flag VARCHAR(100),
  vessel_type VARCHAR(100),
  classification VARCHAR(100),
  call_sign VARCHAR(50),
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_assured_groups (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  INDEX idx_qag_quotation (quotation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_assureds (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  entity_id VARCHAR(36),
  name VARCHAR(255) NOT NULL,
  role VARCHAR(100),
  group_id VARCHAR(36) DEFAULT NULL,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (entity_id) REFERENCES entities(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_sub_limits (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  text TEXT NOT NULL,
  amount DECIMAL(15,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'USD',
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_clauses (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_clause_id VARCHAR(36) NOT NULL,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_clause_id) REFERENCES pi_clauses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_additional_clauses (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_additional_clause_id VARCHAR(36),
  custom_text TEXT,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_additional_clause_id) REFERENCES pi_additional_clauses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_warranties (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_warranty_id VARCHAR(36) NOT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  alternative_id VARCHAR(36) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_warranty_id) REFERENCES pi_warranties(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_custom_warranties (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  alternative_id VARCHAR(36) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_deductibles (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_deductible_id VARCHAR(36),
  title VARCHAR(255) DEFAULT '',
  description TEXT,
  amount DECIMAL(15,2) DEFAULT 0,
  currency VARCHAR(10) DEFAULT 'USD',
  secondary_amount DECIMAL(15,2),
  secondary_description TEXT,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_deductible_id) REFERENCES pi_deductibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_text_deductibles (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_text_deductible_id VARCHAR(36),
  title VARCHAR(255) DEFAULT '',
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_text_deductible_id) REFERENCES pi_text_deductibles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_exclusions (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_exclusion_id VARCHAR(36),
  custom_text TEXT,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE,
  FOREIGN KEY (pi_exclusion_id) REFERENCES pi_exclusions(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_custom_exclusions (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_custom_sections (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  title VARCHAR(255) NOT NULL,
  text TEXT,
  order_index INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_excluded_countries (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  list_type VARCHAR(20) NOT NULL DEFAULT 'excluded',
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_subjectivities (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_subjectivity_doc_types (
  id VARCHAR(36) PRIMARY KEY,
  subjectivity_id VARCHAR(36) NOT NULL,
  doc_type_id VARCHAR(36) NOT NULL,
  FOREIGN KEY (subjectivity_id) REFERENCES pi_subjectivities(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_subjectivities (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  pi_subjectivity_id VARCHAR(36),
  text TEXT NOT NULL,
  is_custom BOOLEAN DEFAULT FALSE,
  is_auto_populated BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_instalments (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  instalment_number INT NOT NULL,
  days_from_inception INT DEFAULT 0,
  description VARCHAR(255),
  non_refundable BOOLEAN DEFAULT FALSE,
  non_refundable_percent DECIMAL(5,2),
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS pi_sanctions_versions (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  key_name VARCHAR(50) NOT NULL UNIQUE,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_information (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_notes (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  title VARCHAR(255) NOT NULL,
  content TEXT,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==================== Hull Quotation Tables ====================

-- Hull agreed value template texts (admin-managed)
CREATE TABLE IF NOT EXISTS hull_agreed_value_texts (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  default_selected BOOLEAN DEFAULT FALSE,
  section VARCHAR(10) DEFAULT 'hm',
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation agreed value text items
CREATE TABLE IF NOT EXISTS quotation_agreed_value_items (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  hull_text_id VARCHAR(36) DEFAULT NULL,
  text TEXT NOT NULL,
  section VARCHAR(10) DEFAULT 'hm',
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hull main clauses (280, 280 FPA, 284, etc.)
CREATE TABLE IF NOT EXISTS hull_clauses (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(50) NOT NULL,
  description TEXT,
  condition_section VARCHAR(10) DEFAULT 'hm',
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conditions under each hull clause (Cl.8, Cl.12.1, Cl.23, etc.)
CREATE TABLE IF NOT EXISTS hull_clause_conditions (
  id VARCHAR(36) PRIMARY KEY,
  hull_clause_id VARCHAR(36) NOT NULL,
  condition_number VARCHAR(20) NOT NULL,
  text TEXT NOT NULL,
  default_selected BOOLEAN DEFAULT FALSE,
  condition_section VARCHAR(10) DEFAULT 'both',
  has_amount BOOLEAN DEFAULT FALSE,
  amount_placeholder VARCHAR(100) DEFAULT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (hull_clause_id) REFERENCES hull_clauses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Standalone additional conditions (exclusion paragraphs, terms refs, etc.)
CREATE TABLE IF NOT EXISTS hull_additional_conditions (
  id VARCHAR(36) PRIMARY KEY,
  title VARCHAR(255) NULL,
  text TEXT NOT NULL,
  default_selected BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Many-to-many: additional conditions linked to hull clauses
CREATE TABLE IF NOT EXISTS hull_additional_condition_clauses (
  additional_condition_id VARCHAR(36) NOT NULL,
  hull_clause_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (additional_condition_id, hull_clause_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Hull quotation alternatives (multiple ITC clause options)
CREATE TABLE IF NOT EXISTS quotation_hull_alternatives (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  hull_clause_id VARCHAR(36) DEFAULT NULL,
  label VARCHAR(100) DEFAULT NULL,
  premium_amount DECIMAL(15,2) DEFAULT NULL,
  agreed_value DECIMAL(15,2) DEFAULT NULL,
  agreed_value_currency VARCHAR(10) DEFAULT NULL,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation: selected hull clause conditions
CREATE TABLE IF NOT EXISTS quotation_hull_conditions (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  hull_condition_id VARCHAR(36) NOT NULL,
  text_override TEXT DEFAULT NULL,
  condition_section VARCHAR(10) DEFAULT 'both',
  amount DECIMAL(15,2) DEFAULT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  alternative_id VARCHAR(36) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation: selected additional conditions
CREATE TABLE IF NOT EXISTS quotation_hull_additional_conditions (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  hull_additional_condition_id VARCHAR(36) NOT NULL,
  text_override TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  alternative_id VARCHAR(36) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Agreed value options (multiple valuation choices per quotation)
CREATE TABLE IF NOT EXISTS quotation_agreed_value_options (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  label VARCHAR(100) DEFAULT NULL,
  amount DECIMAL(15,2) NOT NULL,
  currency VARCHAR(10) DEFAULT 'USD',
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- War Risk conditions (admin-managed)
CREATE TABLE IF NOT EXISTS war_conditions (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  default_selected BOOLEAN DEFAULT FALSE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation: selected war conditions
CREATE TABLE IF NOT EXISTS quotation_war_conditions (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  war_condition_id VARCHAR(36) NOT NULL,
  text_override TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Main Institute Cargo Clauses (ICC A/B/C)
CREATE TABLE IF NOT EXISTS cargo_institute_clauses (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  code VARCHAR(50) DEFAULT NULL,
  description TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cargo clause definitions (admin-managed)
CREATE TABLE IF NOT EXISTS cargo_clauses (
  id VARCHAR(36) PRIMARY KEY,
  section ENUM('conditions','special','law') NOT NULL,
  title VARCHAR(500) NOT NULL,
  text TEXT DEFAULT NULL,
  code VARCHAR(50) DEFAULT NULL,
  order_index INT DEFAULT 0,
  has_amount BOOLEAN DEFAULT FALSE,
  amount_placeholder VARCHAR(100) DEFAULT NULL,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation selected cargo clauses
CREATE TABLE IF NOT EXISTS quotation_cargo_clauses (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  cargo_clause_id VARCHAR(36) NOT NULL,
  text_override TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  section ENUM('conditions','special','law') NOT NULL,
  amount DECIMAL(15,2) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Per-quotation custom cargo clauses
CREATE TABLE IF NOT EXISTS quotation_cargo_custom_clauses (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  text TEXT NOT NULL,
  section ENUM('conditions','special','law') NOT NULL,
  order_index INT DEFAULT 0,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Email templates
CREATE TABLE IF NOT EXISTS email_templates (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  subject VARCHAR(500) NULL,
  body TEXT NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  is_system BOOLEAN DEFAULT FALSE,
  created_by VARCHAR(36) NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- System-wide activity log
CREATE TABLE IF NOT EXISTS activity_log (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  username VARCHAR(100) NOT NULL,
  action VARCHAR(50) NOT NULL,
  module VARCHAR(50) NOT NULL,
  entity_type VARCHAR(50) NULL,
  entity_id VARCHAR(36) NULL,
  entity_name VARCHAR(255) NULL,
  details TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_activity_created (created_at),
  INDEX idx_activity_module (module),
  INDEX idx_activity_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quotation workflow steps
CREATE TABLE IF NOT EXISTS quotation_workflow_steps (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT '#6b7280',
  order_index INT NOT NULL DEFAULT 0,
  can_edit BOOLEAN DEFAULT TRUE,
  can_export BOOLEAN DEFAULT FALSE,
  is_lock_point BOOLEAN DEFAULT FALSE,
  is_initial BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quotation workflow transitions
CREATE TABLE IF NOT EXISTS quotation_workflow_transitions (
  id VARCHAR(36) PRIMARY KEY,
  from_step_id VARCHAR(36) NOT NULL,
  to_step_id VARCHAR(36) NOT NULL,
  permission_key VARCHAR(100) NULL,
  auto_create_revision BOOLEAN DEFAULT FALSE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Quotation workflow audit log
CREATE TABLE IF NOT EXISTS quotation_workflow_log (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  from_step_id VARCHAR(36) NULL,
  to_step_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  username VARCHAR(100) NOT NULL,
  comment TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_qwl_quotation (quotation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Survey Warranty Templates (for quotations)
CREATE TABLE IF NOT EXISTS survey_warranty_templates (
  id VARCHAR(36) PRIMARY KEY,
  text TEXT NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS survey_warranty_template_sets (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  order_index INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS survey_warranty_template_set_items (
  set_id VARCHAR(36) NOT NULL,
  template_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (set_id, template_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_survey_warranties (
  id VARCHAR(36) PRIMARY KEY,
  quotation_id VARCHAR(36) NOT NULL,
  template_id VARCHAR(36) DEFAULT NULL,
  text TEXT NOT NULL,
  deadline_value VARCHAR(255) DEFAULT NULL,
  days_value VARCHAR(50) DEFAULT NULL,
  event_value VARCHAR(255) DEFAULT NULL,
  custom_text TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  vessel_scope TEXT DEFAULT NULL,
  alternative_id VARCHAR(36) DEFAULT NULL,
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_saved_filters (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  name VARCHAR(100) NOT NULL,
  filters TEXT NOT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_qsf_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quotation_favorites (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  quotation_id VARCHAR(36) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_user_quotation (user_id, quotation_id),
  INDEX idx_qf_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS flag_state_ports (
  id VARCHAR(36) PRIMARY KEY,
  flag_state_id VARCHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  is_default BOOLEAN DEFAULT FALSE,
  INDEX idx_fsp_flag (flag_state_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_groups (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT DEFAULT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_group_members (
  group_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  PRIMARY KEY (group_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_group_subscriptions (
  id VARCHAR(36) PRIMARY KEY,
  group_id VARCHAR(36) NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  INDEX idx_ngs_group (group_id),
  INDEX idx_ngs_event (event_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  type VARCHAR(50) NOT NULL,
  title VARCHAR(500) NOT NULL,
  message TEXT DEFAULT NULL,
  link_type VARCHAR(50) DEFAULT NULL,
  link_id VARCHAR(36) DEFAULT NULL,
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notif_user (user_id),
  INDEX idx_notif_user_read (user_id, is_read),
  INDEX idx_notif_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_templates (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT DEFAULT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'general',
  file_name VARCHAR(255) NOT NULL,
  file_data LONGBLOB NOT NULL,
  placeholders TEXT DEFAULT NULL,
  created_by VARCHAR(36) DEFAULT NULL,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS saved_reports (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT DEFAULT NULL,
  data_source VARCHAR(50) NOT NULL,
  config TEXT NOT NULL,
  created_by VARCHAR(36) DEFAULT NULL,
  is_shared BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The war declarations sent to the reinsurer (shared/warDeclaration.ts)
CREATE TABLE IF NOT EXISTS war_declarations (
  id VARCHAR(36) PRIMARY KEY,
  vessel_id VARCHAR(36) NOT NULL,
  quotation_id VARCHAR(36) NULL,
  quotation_group VARCHAR(36) NULL,
  content LONGTEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  replaced_by VARCHAR(36) NULL,
  file_path VARCHAR(1024) NULL,
  issued_by VARCHAR(255) NULL,
  issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  approved_on DATE NULL,
  approved_by VARCHAR(255) NULL,
  approval_note TEXT NULL,
  INDEX idx_war_declarations_vessel (vessel_id, status),
  INDEX idx_war_declarations_group (quotation_group)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What the reinsurer of a war policy still has to be told (mysql/reinsurerNotices.ts)
CREATE TABLE IF NOT EXISTS reinsurer_notices (
  id VARCHAR(36) PRIMARY KEY,
  vessel_id VARCHAR(36) NOT NULL,
  vessel_policy_id VARCHAR(36) NOT NULL,
  kind VARCHAR(20) NOT NULL,
  ref VARCHAR(20) NOT NULL DEFAULT '',
  what VARCHAR(500) NULL,
  effective_on DATE NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  told_on DATE NULL,
  told_by VARCHAR(255) NULL,
  UNIQUE KEY uq_reinsurer_notice (vessel_policy_id, kind, ref),
  INDEX idx_reinsurer_notice_vessel (vessel_id, told_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What a cancellation, a sale or the deletion of a policy changed, to put it back
-- (mysql/policyUndo.ts)
CREATE TABLE IF NOT EXISTS policy_undo (
  id VARCHAR(36) PRIMARY KEY,
  kind VARCHAR(20) NOT NULL,
  vessel_id VARCHAR(36) NOT NULL,
  label VARCHAR(255) NULL,
  made_by VARCHAR(36) NULL,
  made_by_name VARCHAR(255) NULL,
  made_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
  data LONGTEXT NOT NULL,
  undone_at DATETIME NULL,
  undone_by VARCHAR(255) NULL,
  undone_reason TEXT NULL,
  INDEX idx_policy_undo (vessel_id, kind, made_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The checks of the policies written by hand in Word (shared/wordPolicy.ts)
CREATE TABLE IF NOT EXISTS word_policy_checks (
  id VARCHAR(36) PRIMARY KEY,
  vessel_id VARCHAR(36) NOT NULL,
  policy_number VARCHAR(50) NOT NULL,
  quotation_id VARCHAR(36) NULL,
  quotation_ref VARCHAR(100) NULL,
  files LONGTEXT NOT NULL,
  result LONGTEXT NOT NULL,
  accepted LONGTEXT NOT NULL,
  checked_by VARCHAR(255) NULL,
  checked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_word_policy_checks (vessel_id, policy_number, checked_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- What the API (main/api) sent: nothing is saved as a record until a user approves it in the app
CREATE TABLE IF NOT EXISTS api_requests (
  id VARCHAR(36) PRIMARY KEY,
  idempotency_key VARCHAR(100) NOT NULL UNIQUE,
  kind VARCHAR(20) NOT NULL,
  payload LONGTEXT NOT NULL,
  payload_hash CHAR(64) NOT NULL,
  summary VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  decided_at DATETIME NULL,
  decided_by VARCHAR(255) NULL,
  decision_note TEXT NULL,
  INDEX idx_api_requests_status (status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Folders and files moved outside the app, found again by the ID Windows gives them
-- (main/movedFiles.ts). lost_at = found nowhere; ignored_at = the user says it is gone
CREATE TABLE IF NOT EXISTS file_ids (
  path_hash CHAR(40) PRIMARY KEY,
  path TEXT NOT NULL,
  file_id VARCHAR(50) NULL,
  lost_at DATETIME NULL,
  ignored_at DATETIME NULL,
  saved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The saved paths corrected after a move: what each record had before, to put it back
CREATE TABLE IF NOT EXISTS folder_moves (
  id VARCHAR(36) PRIMARY KEY,
  from_path TEXT NOT NULL,
  to_path TEXT NOT NULL,
  is_dir BOOLEAN DEFAULT TRUE,
  how VARCHAR(20) NULL,
  owners LONGTEXT NULL,
  changed INT DEFAULT 0,
  changes LONGTEXT NOT NULL,
  moved_by VARCHAR(255) NULL,
  moved_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  undone_at DATETIME NULL,
  undone_by VARCHAR(255) NULL,
  INDEX idx_folder_moves_at (moved_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS custom_validation_rules (
  id VARCHAR(36) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  description TEXT DEFAULT NULL,
  entity_type VARCHAR(50) NOT NULL,
  field_name VARCHAR(100) NOT NULL,
  operator VARCHAR(20) NOT NULL,
  value VARCHAR(255) DEFAULT NULL,
  severity VARCHAR(20) DEFAULT 'warning',
  is_enabled BOOLEAN DEFAULT TRUE,
  order_index INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
