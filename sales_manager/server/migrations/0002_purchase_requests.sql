-- Supplier purchase request ("Demande d'achat"): the products I want to buy and their quantities.
-- Exported as an Excel workbook the supplier fills with the unit prices, then imported back:
-- the line totals, the total and the items / lines counters are recalculated from the file.
CREATE TABLE IF NOT EXISTS purchase_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference VARCHAR(40) NOT NULL,
  request_date DATE NOT NULL,
  supplier_id INT NULL,
  supplier_name VARCHAR(255) NULL,
  notes TEXT NULL,
  status ENUM('draft', 'sent', 'priced', 'cancelled') NOT NULL DEFAULT 'draft',
  lines_count INT NOT NULL DEFAULT 0,
  items_count INT NOT NULL DEFAULT 0,
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  priced_at DATETIME NULL,
  ledger_entry_id INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_purchase_requests_reference (reference),
  INDEX idx_purchase_requests_date (request_date),
  INDEX idx_purchase_requests_supplier (supplier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS purchase_request_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  request_id INT NOT NULL,
  line_no INT NOT NULL DEFAULT 1,
  product_id INT NULL,
  sku VARCHAR(100) NULL,
  name VARCHAR(255) NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit VARCHAR(50) NULL,
  unit_price DECIMAL(10,2) NOT NULL DEFAULT 0,
  line_total DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_purchase_request_items_request FOREIGN KEY (request_id)
    REFERENCES purchase_requests (id) ON DELETE CASCADE,
  INDEX idx_purchase_request_items_request (request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
