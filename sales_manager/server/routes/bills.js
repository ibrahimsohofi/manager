import express from "express";
import { listBills, getBill, createBill, updateBill, deleteBill } from "../controllers/billController.js";

const router = express.Router();

// "Bon" (bill): logo, date, optional client, product lines, prices, total + items / lines counters.
router.get("/", listBills);
router.get("/:id", getBill);
router.post("/", createBill);
router.put("/:id", updateBill);
router.delete("/:id", deleteBill);

export default router;
