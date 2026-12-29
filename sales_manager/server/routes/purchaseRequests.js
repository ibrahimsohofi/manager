import express from "express";
import {
  listPurchaseRequests,
  getPurchaseRequest,
  createPurchaseRequest,
  updatePurchaseRequest,
  setPurchaseRequestStatus,
  deletePurchaseRequest,
  downloadPurchaseRequestXlsx,
  importPurchaseRequestXlsx,
  purchaseRequestToLedger,
} from "../controllers/purchaseRequestController.js";

const router = express.Router();

// Supplier "Demande d'achat": list of products to buy with quantities -> Excel file the supplier
// fills with the prices -> imported back to recalculate the totals.
router.get("/", listPurchaseRequests);
router.get("/:id", getPurchaseRequest);
router.post("/", createPurchaseRequest);
router.put("/:id", updatePurchaseRequest);
router.delete("/:id", deletePurchaseRequest);
// draft -> sent (exported / handed to the supplier), priced (file imported), cancelled
router.post("/:id/status", setPurchaseRequestStatus);
// Excel workbook with the products and the empty "Prix unitaire" column
router.get("/:id/xlsx", downloadPurchaseRequestXlsx);
// The same workbook sent back by the supplier (base64 in JSON: an .xlsx easily exceeds 100 kB)
router.post("/:id/import", express.json({ limit: "10mb" }), importPurchaseRequestXlsx);
// Create the supplier ledger purchase (bricojamal.supplier_transactions) from the priced request
router.post("/:id/to-ledger", purchaseRequestToLedger);

export default router;
