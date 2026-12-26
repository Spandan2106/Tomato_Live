import { Router } from "express";
import { getAvailableMenuItems } from "../repositories/menu.repository";

const router = Router();
router.get("/", async (_req, res) => {
  try {
    return res.json({ success: true, data: await getAvailableMenuItems() });
  } catch {
    return res.status(500).json({ success: false, message: "Unable to retrieve menu" });
  }
});
export default router;
