import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import salesRoutes from './routes/sales.js';
import productRoutes from './routes/products.js';
import customerRoutes from './routes/customers.js';
import supplierRoutes from './routes/suppliers.js';
import integrationRoutes from './routes/integration.js';
import wishlistRoutes from './routes/wishlist.js';
import { errorHandler } from './middleware/errorHandler.js';
import outofstockRoutes from './routes/outofstock.js';
import carnetRoutes from './routes/carnet.js';
import remoteScannerRoutes from './routes/remoteScanner.js';
import invoiceRoutes from './routes/invoices.js';
import settingsRoutes from './routes/settings.js';
// "Bon" (bill) document: logo, date, optional client, lines, total, items / lines counters
import billRoutes from './routes/bills.js';
// Supplier "Demande d'achat": Excel export (supplier fills the prices) + import back
import purchaseRequestRoutes from './routes/purchaseRequests.js';
import { startScannerHttps } from './utils/lanHttps.js';
// Admin session shared with products_manager / finance_manager / launcher (see shared/auth/index.cjs)
import authModule from '../../shared/auth/index.cjs';
import { databaseReady, pool } from './config/database.js';

const { createAuth, mountAuth } = authModule;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware - Allow all origins for development
app.use(cors({
  origin: '*',
  // PATCH: partial client update (PATCH /api/customers/:id); the UI calls :3001 cross-origin
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: false
}));
app.use(express.json());

// Logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
});

// Routes
// Admin login: one cookie (`sohofi_session`) valid for every app of the suite.
const auth = createAuth({
  query: (sql, params = []) => pool.execute(sql, params),
  usersTable: `${(process.env.AUTH_DB_NAME || 'bricojamal').replace(/[^A-Za-z0-9_]/g, '')}.users`,
  secret: process.env.AUTH_SECRET,
  log: (message) => console.log(message),
});
mountAuth(app, { auth });
databaseReady
  .then(() => auth.ensureAdmin({ password: process.env.ADMIN_PASSWORD || undefined }))
  .catch(() => {});

app.use('/api/sales', salesRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/integration', integrationRoutes);
app.use('/api', wishlistRoutes);
app.use('/api/outofstock',outofstockRoutes)
// Personal ledger "Carnet" (people, money / goods / services given or received, notes)
app.use('/api/carnet', carnetRoutes);
// Phone as a wireless scanner (pairing, SSE streams, scans). See PHONE_SCANNER_PLAN.md
app.use('/api/remote-scanner', remoteScannerRoutes);
// VIP "Pro Bill": invoice retry / reprint + shop details printed on the invoice (VIP_INVOICE_PLAN.md)
app.use('/api/invoices', invoiceRoutes);
// "Bon" (bill) documents, saved in the sales database
app.use('/api/bills', billRoutes);
// Supplier purchase requests (Excel file the supplier fills with prices, then imported back)
app.use('/api/purchase-requests', purchaseRequestRoutes);
app.use('/api/settings', settingsRoutes);

// Phone scanner page, opened on the phone at https://<laptop-ip>:3443/phone/
// Always revalidated so phones pick up a new version without clearing their cache.
app.use('/phone', express.static(path.join(__dirname, 'phone'), {
  index: 'index.html',
  setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
}));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Error handling
app.use(errorHandler);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
  // Same `app` and same process: HTTP (laptop) and HTTPS (phones) share the scanner sessions.
  startScannerHttps(app);
});
