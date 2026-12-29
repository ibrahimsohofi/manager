// STUB router for the "Bon" (bill) document — replaced by the real implementation.
// Endpoints expected by the UI (see src/lib/bills.js):
//   GET    /api/bills        -> { success, bills: [...] }
//   GET    /api/bills/:id    -> { success, bill: { ...bill, items: [...] } }
//   POST   /api/bills        -> { success, bill: {...} }
//   PUT    /api/bills/:id    -> { success, bill: {...} }
//   DELETE /api/bills/:id    -> { success, deleted: true }
import express from "express";

const router = express.Router();

router.use((req, res) => {
  res.status(501).json({ success: false, error: "Bills API not implemented yet" });
});

export default router;
