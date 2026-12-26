import { Router } from "express";
import { authenticate } from "../../middleware/auth.middleware";
import { authorize } from "../../middleware/role.middleware";
import {
  approveRider,
  listAdminOrders,
  listAdminRiders
} from "../../controllers/admin/admin.controller";

const router = Router();

router.use(authenticate, authorize("ADMIN"));
router.get("/orders", listAdminOrders);
router.get("/riders", listAdminRiders);
router.post("/riders/:id/approve", approveRider);

export default router;
