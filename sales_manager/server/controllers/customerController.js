import Customer from '../models/Customer.js';
import { normalizeCustomerCode } from '../utils/customerLabel.js';
import { buildCustomerPatch, parseVipFlag } from '../utils/customerPatch.js';

// API responses carry is_vip as a boolean (MySQL TINYINT comes back as 0 / 1)
const withVip = (row) => (row ? { ...row, is_vip: Number(row.is_vip) === 1 } : row);

// 409 when a client number is already used by another active customer
const duplicateCodeResponse = (res, code, owner) =>
  res.status(409).json({
    error: `Client number "${code}" is already used by ${owner.name} (#${owner.id})`,
    field: 'code',
    owner: { id: owner.id, name: owner.name, code: owner.code },
  });

// Get all customers with optional filters
export const getAllCustomers = async (req, res) => {
  try {
    const filters = {
      search: req.query.search,
      customer_type: req.query.customer_type,
      city: req.query.city,
      // ?is_vip=1 / ?is_vip=0 (empty = no filter)
      is_vip: req.query.is_vip === undefined || req.query.is_vip === '' ? undefined : parseVipFlag(req.query.is_vip),
      limit: req.query.limit,
      offset: req.query.offset
    };

    // Remove undefined values
    Object.keys(filters).forEach(key => {
      if (filters[key] === undefined) {
        delete filters[key];
      }
    });

    const customers = await Customer.getAll(filters);
    res.json(customers.map(withVip));
  } catch (error) {
    console.error('Error getting customers:', error);
    res.status(500).json({ error: 'Failed to fetch customers' });
  }
};

// Get customer by ID
export const getCustomerById = async (req, res) => {
  try {
    const { id } = req.params;
    const customer = await Customer.getById(id);

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    res.json(withVip(customer));
  } catch (error) {
    console.error('Error getting customer:', error);
    res.status(500).json({ error: 'Failed to fetch customer' });
  }
};

// Create new customer
export const createCustomer = async (req, res) => {
  try {
    const {
      name, email, phone, address, city, postal_code,
      customer_type, credit_limit, notes
    } = req.body;
    const code = normalizeCustomerCode(req.body.code);

    // Validation
    if (!name || !String(name).trim()) {
      return res.status(400).json({
        error: 'Missing required field: name'
      });
    }

    // Check for duplicate email if provided
    if (email) {
      const existingCustomer = await Customer.getByEmail(email);
      if (existingCustomer) {
        return res.status(400).json({
          error: 'Customer with this email already exists'
        });
      }
    }

    // Client number must stay unique (it is how the till finds the customer)
    if (code) {
      const owner = await Customer.getByCode(code);
      if (owner) return duplicateCodeResponse(res, code, owner);
    }

    const customerData = {
      name: name.trim(),
      email: email?.trim(),
      phone: phone?.trim(),
      address: address?.trim(),
      city: city?.trim(),
      postal_code: postal_code?.trim(),
      customer_type: customer_type || 'retail',
      credit_limit: credit_limit ? parseFloat(credit_limit) : 0,
      notes: notes?.trim(),
      code: code || null,
      is_vip: parseVipFlag(req.body.is_vip) ?? 0
    };

    const newCustomer = await Customer.create(customerData);
    res.status(201).json(withVip(newCustomer));
  } catch (error) {
    console.error('Error creating customer:', error);
    res.status(500).json({ error: 'Failed to create customer' });
  }
};

// Update customer
export const updateCustomer = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      name, email, phone, address, city, postal_code,
      customer_type, credit_limit, notes, is_active
    } = req.body;
    // undefined = not sent (keep current), null = cleared
    const code = normalizeCustomerCode(req.body.code);

    // Check if customer exists
    const existingCustomer = await Customer.getById(id);
    if (!existingCustomer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Validation
    if (!name || !String(name).trim()) {
      return res.status(400).json({
        error: 'Missing required field: name'
      });
    }

    if (code) {
      const owner = await Customer.getByCode(code, id);
      if (owner) return duplicateCodeResponse(res, code, owner);
    }

    // Check for duplicate email if changed
    if (email && email !== existingCustomer.email) {
      const duplicateCustomer = await Customer.getByEmail(email);
      if (duplicateCustomer) {
        return res.status(400).json({
          error: 'Customer with this email already exists'
        });
      }
    }

    const customerData = {
      name: name.trim(),
      email: email?.trim(),
      phone: phone?.trim(),
      address: address?.trim(),
      city: city?.trim(),
      postal_code: postal_code?.trim(),
      customer_type: customer_type || existingCustomer.customer_type || 'retail',
      credit_limit: credit_limit !== undefined ? parseFloat(credit_limit) || 0 : existingCustomer.credit_limit,
      notes: notes?.trim(),
      code,
      is_active: is_active !== undefined ? is_active : existingCustomer.is_active,
      // undefined = not sent -> Customer.update keeps the current flag
      is_vip: parseVipFlag(req.body.is_vip)
    };

    await Customer.update(id, customerData);
    // Send back the stored row so the client page shows exactly what was saved
    const updatedCustomer = await Customer.getById(id);
    res.json(withVip(updatedCustomer));
  } catch (error) {
    console.error('Error updating customer:', error);
    res.status(500).json({ error: 'Failed to update customer' });
  }
};

// Partial update (PATCH, ROADMAP_V2.md B-04 / F-09): only the fields sent are validated, and only the
// ones that differ from the stored row are written. PUT stays for older callers.
// 400 { error, errors: { field: code }, field } · 404 · 409 { error, field: 'code' | 'email', owner }
// 200 -> the stored row (unchanged when nothing differed)
export const patchCustomer = async (req, res) => {
  try {
    const { id } = req.params;
    const existingCustomer = await Customer.getById(id);
    if (!existingCustomer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const { changes, errors, received } = buildCustomerPatch(req.body, existingCustomer);
    if (received === 0) {
      return res.status(400).json({ error: 'No field to update', errors: {} });
    }
    const invalid = Object.keys(errors);
    if (invalid.length > 0) {
      return res.status(400).json({
        error: `Invalid field(s): ${invalid.map((field) => `${field} (${errors[field]})`).join(', ')}`,
        errors,
        field: invalid[0],
      });
    }

    if (changes.code) {
      const owner = await Customer.getByCode(changes.code, id);
      if (owner) return duplicateCodeResponse(res, changes.code, owner);
    }
    if (changes.email) {
      const owner = await Customer.getByEmail(changes.email);
      if (owner && Number(owner.id) !== Number(id)) {
        return res.status(409).json({
          error: `E-mail "${changes.email}" is already used by ${owner.name} (#${owner.id})`,
          field: 'email',
          owner: { id: owner.id, name: owner.name, code: owner.code },
        });
      }
    }

    if (Object.keys(changes).length > 0) {
      await Customer.patch(id, changes);
    }
    const updatedCustomer = Object.keys(changes).length > 0 ? await Customer.getById(id) : existingCustomer;
    res.json(withVip(updatedCustomer));
  } catch (error) {
    // customers.email is UNIQUE: another till saved the same e-mail in between
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'This value is already used by another customer', field: 'email' });
    }
    console.error('Error patching customer:', error);
    res.status(500).json({ error: 'Failed to update customer' });
  }
};

// Delete customer
export const deleteCustomer = async (req, res) => {
  try {
    const { id } = req.params;

    const deleted = await Customer.delete(id);

    if (!deleted) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    console.error('Error deleting customer:', error);
    res.status(500).json({ error: 'Failed to delete customer' });
  }
};

// Get customer statistics
export const getCustomerStats = async (req, res) => {
  try {
    const { id } = req.params;
    const stats = await Customer.getCustomerStats(id);
    res.json(stats);
  } catch (error) {
    console.error('Error getting customer stats:', error);
    res.status(500).json({ error: 'Failed to fetch customer statistics' });
  }
};

// Get customer purchase history
export const getCustomerPurchaseHistory = async (req, res) => {
  try {
    const { id } = req.params;
    const { limit = 10 } = req.query;

    const history = await Customer.getPurchaseHistory(id, parseInt(limit));
    res.json(history);
  } catch (error) {
    console.error('Error getting customer purchase history:', error);
    res.status(500).json({ error: 'Failed to fetch customer purchase history' });
  }
};

// Search customers
// Full customer profile: info + totals + purchase lines + top products
export const getCustomerOverview = async (req, res) => {
  try {
    const overview = await Customer.getOverview(req.params.id);
    if (!overview) {
      return res.status(404).json({ error: 'Customer not found' });
    }
    res.json({ ...overview, customer: withVip(overview.customer) });
  } catch (error) {
    console.error('Error getting customer overview:', error);
    res.status(500).json({ error: 'Failed to load customer overview' });
  }
};

// Live search used by the till: 1 character is enough (IDs / client numbers are short)
export const searchCustomers = async (req, res) => {
  try {
    const q = String(req.query.q ?? '').trim().slice(0, 120);
    if (!q) return res.json([]);

    const customers = await Customer.search(q);
    res.json(customers.map(withVip));
  } catch (error) {
    console.error('Error searching customers:', error);
    res.status(500).json({ error: 'Failed to search customers' });
  }
};

// Get customer types
export const getCustomerTypes = async (req, res) => {
  try {
    const types = await Customer.getCustomerTypes();
    res.json(types);
  } catch (error) {
    console.error('Error getting customer types:', error);
    res.status(500).json({ error: 'Failed to fetch customer types' });
  }
};

// Get top customers
export const getTopCustomers = async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const customers = await Customer.getTopCustomers(parseInt(limit));
    res.json(customers);
  } catch (error) {
    console.error('Error getting top customers:', error);
    res.status(500).json({ error: 'Failed to fetch top customers' });
  }
};

// Get inactive customers
export const getInactiveCustomers = async (req, res) => {
  try {
    const { days = 90 } = req.query;
    const customers = await Customer.getInactiveCustomers(parseInt(days));
    res.json(customers);
  } catch (error) {
    console.error('Error getting inactive customers:', error);
    res.status(500).json({ error: 'Failed to fetch inactive customers' });
  }
};

// ============================================
// CUSTOMER PAYMENT CONTROLLERS
// ============================================

// Add a payment for a customer
export const addCustomerPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { amount, payment_date, payment_method, reference_number, notes } = req.body;

    // Validation
    if (!amount || amount <= 0) {
      return res.status(400).json({
        error: 'Amount must be greater than 0'
      });
    }

    // Check if customer exists
    const customer = await Customer.getById(id);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const paymentData = {
      amount: parseFloat(amount),
      payment_date: payment_date || new Date().toISOString().split('T')[0],
      payment_method: payment_method || 'cash',
      reference_number: reference_number?.trim(),
      notes: notes?.trim()
    };

    const payment = await Customer.addPayment(id, paymentData);
    res.status(201).json(payment);
  } catch (error) {
    console.error('Error adding payment:', error);
    res.status(500).json({ error: 'Failed to add payment' });
  }
};

// Get all payments for a customer
export const getCustomerPayments = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if customer exists
    const customer = await Customer.getById(id);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const payments = await Customer.getPayments(id);
    res.json(payments);
  } catch (error) {
    console.error('Error getting payments:', error);
    res.status(500).json({ error: 'Failed to fetch payments' });
  }
};

// Get total paid by a customer
export const getCustomerTotalPaid = async (req, res) => {
  try {
    const { id } = req.params;

    const total = await Customer.getTotalPaid(id);
    res.json({ total });
  } catch (error) {
    console.error('Error getting total paid:', error);
    res.status(500).json({ error: 'Failed to fetch total paid' });
  }
};

// Delete a payment
export const deleteCustomerPayment = async (req, res) => {
  try {
    const { id, paymentId } = req.params;

    const deleted = await Customer.deletePayment(paymentId, id);

    if (!deleted) {
      return res.status(404).json({ error: 'Payment not found' });
    }

    res.json({ message: 'Payment deleted successfully' });
  } catch (error) {
    console.error('Error deleting payment:', error);
    res.status(500).json({ error: error.message || 'Failed to delete payment' });
  }
};

// ============================================
// CUSTOMER PRODUCTS CONTROLLERS
// ============================================

// Add a product to customer's list
export const addCustomerProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const { product_id, product_name, quantity, unit_price, status, notes } = req.body;

    // Validation
    if (!product_name) {
      return res.status(400).json({
        error: 'Product name is required'
      });
    }

    if (!quantity || quantity <= 0) {
      return res.status(400).json({
        error: 'Quantity must be greater than 0'
      });
    }

    if (!unit_price || unit_price < 0) {
      return res.status(400).json({
        error: 'Unit price must be 0 or greater'
      });
    }

    // Check if customer exists
    const customer = await Customer.getById(id);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const productData = {
      product_id: product_id || null,
      product_name: product_name.trim(),
      quantity: parseInt(quantity),
      unit_price: parseFloat(unit_price),
      status: status || 'pending',
      notes: notes?.trim()
    };

    const product = await Customer.addProduct(id, productData);
    res.status(201).json(product);
  } catch (error) {
    console.error('Error adding product:', error);
    res.status(500).json({ error: 'Failed to add product' });
  }
};

// Get all products for a customer
export const getCustomerProducts = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if customer exists
    const customer = await Customer.getById(id);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const products = await Customer.getProducts(id);
    res.json(products);
  } catch (error) {
    console.error('Error getting products:', error);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
};

// Get total price of products for a customer
export const getCustomerProductsTotal = async (req, res) => {
  try {
    const { id } = req.params;

    const total = await Customer.getProductsTotal(id);
    res.json({ total });
  } catch (error) {
    console.error('Error getting products total:', error);
    res.status(500).json({ error: 'Failed to fetch products total' });
  }
};

// Update a customer product
export const updateCustomerProduct = async (req, res) => {
  try {
    const { id, productId } = req.params;
    const { quantity, unit_price, status, notes } = req.body;

    // Validation (partial body: only the fields sent are checked and updated)
    const parsedQuantity = quantity !== undefined ? Number.parseInt(quantity, 10) : undefined;
    const parsedPrice = unit_price !== undefined ? Number.parseFloat(unit_price) : undefined;

    if (parsedQuantity !== undefined && !(parsedQuantity > 0)) {
      return res.status(400).json({
        error: 'Quantity must be greater than 0'
      });
    }

    if (parsedPrice !== undefined && !(parsedPrice >= 0)) {
      return res.status(400).json({
        error: 'Unit price must be 0 or greater'
      });
    }

    const productData = {
      quantity: parsedQuantity,
      unit_price: parsedPrice,
      status: status,
      notes: typeof notes === 'string' ? notes.trim() : notes
    };

    // Remove undefined values
    Object.keys(productData).forEach(key => {
      if (productData[key] === undefined) {
        delete productData[key];
      }
    });

    const product = await Customer.updateProduct(productId, id, productData);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json(product);
  } catch (error) {
    console.error('Error updating product:', error);
    res.status(500).json({ error: 'Failed to update product' });
  }
};

// Delete a customer product
export const deleteCustomerProduct = async (req, res) => {
  try {
    const { id, productId } = req.params;

    const deleted = await Customer.deleteProduct(productId, id);

    if (!deleted) {
      return res.status(404).json({ error: 'Product not found' });
    }

    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Error deleting product:', error);
    res.status(500).json({ error: 'Failed to delete product' });
  }
};
