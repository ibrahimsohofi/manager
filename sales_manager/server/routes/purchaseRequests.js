// STUB router for the supplier "Demande d'achat" (purchase request) + Excel export / import —
// replaced by the real implementation. Endpoints expected by the UI (see src/lib/purchaseRequests.js):
//   GET    /api/purchase-requests                      -> { success, requests: [...] }
//   GET    /api/purchase-requests/:id                  -> { success, request: { ...request, items: [...] } }
//   POST   /api/purchase-requests                      -> { success, request: {...} }
//   PUT    /api/purchase-requests/:id                  -> { success, request: {...} }
//   DELETE /api/purchase-requests/:id                  -> { success, deleted: true }
//   GET    /api/purchase-requests/:id/xlsx             -> Excel workbook (attachment)
//   POST   /api/purchase-requests/:id/import           -> { success, request: {...} }  (body: raw xlsx or { fileBase64 })
import express from "express";

const router = express.Router();

router.use((req, res) => {
  res.status(501).json({ success: false, error: "Purchase requests API not implemented yet" });
});

export default router;
